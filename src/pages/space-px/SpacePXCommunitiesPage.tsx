import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/context/auth-context";
import { ConnectionIndicator } from "@/components/ConnectionIndicator";
import { toast } from "@/hooks/use-toast";
import {
  COMMUNITY_REQUEST_NAME_MAX,
  COMMUNITY_REQUEST_TEXT_MAX,
  communityRequestStatusLabel,
  createCommunityRequestId,
  fetchCommunities,
  fetchCommunityFollowerCounts,
  fetchMyCommunityRequests,
  fetchMyFollowedCommunityIds,
  filterCommunities,
  followCommunity,
  requestCommunity,
  unfollowCommunity,
  validateCommunityRequest,
} from "@/lib/space-px/communities";
import type {
  SpacePxCommunity,
  SpacePxCommunityRequest,
} from "@/lib/space-px/types";
import { useSpacePXTabBar } from "./space-px-tab-bar";
import {
  FontAwesomeIcon,
  iconArrowLeft,
  iconCheck,
  iconInfo,
  iconPlus,
  iconSearch,
  iconUsers,
} from "@/lib/icons";

/**
 * Aba Comunidades do Space PX — Fase 3 (issue #273, cap. 16.4).
 *
 * Lista as comunidades ativas (`space_px_communities`) com as que a
 * pessoa segue primeiro, abre o detalhe de cada uma, segue/deixa de
 * seguir (`space_px_follows`, target_type 'comunidade') e pede nova
 * comunidade com aprovação (`space_px_community_requests`, nasce
 * 'pendente'), mostrando os pedidos da própria pessoa.
 *
 * Substitui a tela antiga de canais (`px_channels`/`px_messages`): a
 * conversa dentro da comunidade (posts) chega na próxima fase, então o
 * detalhe mostra nome, descrição, seguidores e o botão de seguir — sem
 * conteúdo simulado. Erros técnicos nunca aparecem: só texto simples.
 */
/**
 * Botão principal no padrão Fintech: limão sólido com texto escuro
 * sólido, igual nos dois temas. O par antigo (`gradient-profit` +
 * `text-primary-foreground`, branco no tema claro) ficava abaixo de
 * 4,5:1 sobre o verde do gradiente; limão-400 com preto dá ~13,9:1.
 */
const primaryButtonClass = "bg-lime-400 text-black";

const SpacePXCommunitiesPage = () => {
  const { user } = useAuth();
  const { setTabBarVisible } = useSpacePXTabBar();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [communities, setCommunities] = useState<SpacePxCommunity[]>([]);
  // "Seguindo" e erro de pedidos guardam de quem são: na troca de conta,
  // o render seguinte já filtra pelo userId atual, sem esperar o efeito
  // limpar o estado da conta anterior (que apareceria por um render).
  const [followed, setFollowed] = useState<{
    userId: string | null;
    ids: Set<string>;
  }>({ userId: null, ids: new Set() });
  // `null` = contagem indisponível daquela comunidade (degrada só ela,
  // sem derrubar a lista nem bloquear seguir).
  const [counts, setCounts] = useState<Map<string, number | null>>(new Map());
  const [myRequests, setMyRequests] = useState<SpacePxCommunityRequest[]>([]);
  const [requestsErrorFor, setRequestsErrorFor] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [followBusyId, setFollowBusyId] = useState<string | null>(null);
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [requestName, setRequestName] = useState("");
  const [requestDescription, setRequestDescription] = useState("");
  const [requestReason, setRequestReason] = useState("");
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);
  // Trava síncrona contra envio repetido: o estado só desativa o botão
  // depois do próximo render, mas Enter + clique podem disparar juntos
  // em rede lenta e criariam dois pedidos iguais.
  const submittingRequestRef = useRef(false);
  const followBusyRef = useRef<string | null>(null);
  // Id do pedido desta tentativa de formulário, gerado no cliente: se a
  // resposta se perde e a pessoa tenta de novo sem mudar o texto, o
  // mesmo id vai de novo e o banco devolve o pedido já criado, sem
  // duplicar. Texto mudou = tentativa nova, id novo. Sucesso ou troca
  // de conta apaga.
  const pendingRequestRef = useRef<{
    id: string;
    userId: string;
    fingerprint: string;
  } | null>(null);

  const userId = user?.id ?? null;
  // Conta ativa no momento da resposta, não a de quando a busca saiu:
  // se a conta troca com a página montada, a resposta atrasada da conta
  // anterior é descartada e os pedidos dela saem da tela na hora.
  const activeUserRef = useRef(userId);
  useEffect(() => {
    activeUserRef.current = userId;
    setMyRequests((current) =>
      current.filter((request) => request.requester_id === userId),
    );
    // O formulário também é da conta anterior: texto digitado por ela
    // não fica aberto para a conta atual enviar como se fosse dela.
    setShowRequestForm(false);
    setRequestName("");
    setRequestDescription("");
    setRequestReason("");
    setRequestsErrorFor(null);
    pendingRequestRef.current = null;
  }, [userId]);
  const selected =
    communities.find((community) => community.id === selectedId) ?? null;
  // Filtro durante o render, não só no efeito: pedidos, "seguindo" e
  // erro da conta anterior nunca aparecem para a conta atual, nem por
  // um render entre a troca e o efeito de limpeza.
  const visibleMyRequests = useMemo(
    () => myRequests.filter((request) => request.requester_id === userId),
    [myRequests, userId],
  );
  const requestsError = requestsErrorFor !== null && requestsErrorFor === userId;
  const followedIds = useMemo(
    () => (followed.userId === userId ? followed.ids : new Set<string>()),
    [followed, userId],
  );

  // No detalhe de uma comunidade, a barra interna de abas do Space PX
  // fica oculta para o conteúdo não ficar apertado entre duas barras
  // fixas; voltar à lista reexibe as abas. Fora do layout, não faz nada.
  useEffect(() => {
    setTabBarVisible(selected === null);
    return () => setTabBarVisible(true);
  }, [selected, setTabBarVisible]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    setRequestsErrorFor(null);
    try {
      // Comunidades e "seguindo" (só os follows do próprio usuário) em
      // paralelo; a contagem de seguidores é um count head por
      // comunidade, sem baixar follow de ninguém.
      const [loadedCommunities, loadedFollowedIds] = await Promise.all([
        fetchCommunities(),
        userId
          ? fetchMyFollowedCommunityIds(userId)
          : Promise.resolve(new Set<string>()),
      ]);
      const loadedCounts = await fetchCommunityFollowerCounts(
        loadedCommunities.map((community) => community.id),
      );
      setCommunities(loadedCommunities);
      setCounts(loadedCounts);
      // Resposta atrasada de outra conta não marca "seguindo" dela.
      if (activeUserRef.current === userId) {
        setFollowed({ userId, ids: loadedFollowedIds });
      }
      // Convite (PXInvitePage): se o id guardado é o de uma comunidade
      // ativa, abre direto no detalhe. Links antigos de canal
      // (px_channels, canais de rota) não têm comunidade correspondente
      // — as comunidades novas são temáticas — então o convite é
      // consumido e a pessoa cai na lista, sem erro.
      const inviteId = sessionStorage.getItem("px_invite_channel");
      if (inviteId) {
        sessionStorage.removeItem("px_invite_channel");
        if (loadedCommunities.some((community) => community.id === inviteId)) {
          setSelectedId(inviteId);
        }
      }
    } catch {
      // Falha atrasada da conta anterior não marca erro na conta atual.
      if (activeUserRef.current === userId) setLoadError(true);
    } finally {
      if (activeUserRef.current === userId) setLoading(false);
    }
    if (userId) {
      try {
        const loadedRequests = await fetchMyCommunityRequests(userId);
        if (activeUserRef.current !== userId) return;
        // O formulário já está disponível enquanto esta busca roda
        // (loading desligou acima): um pedido enviado nesse intervalo
        // não pode sumir quando a resposta — anterior ao envio — chega.
        // Mescla mantendo os pedidos locais que a busca ainda não viu.
        setMyRequests((current) => {
          const loadedIds = new Set(loadedRequests.map((request) => request.id));
          return [
            // Só pedidos do usuário atual: se a conta trocou com a
            // página montada, pedido da conta anterior não fica exposto.
            ...current.filter(
              (request) =>
                request.requester_id === userId && !loadedIds.has(request.id),
            ),
            ...loadedRequests,
          ];
        });
      } catch {
        if (activeUserRef.current === userId) setRequestsErrorFor(userId);
      }
    } else if (activeUserRef.current === userId) {
      setMyRequests([]);
    }
  }, [userId]);

  useEffect(() => {
    // Disparo intencional sem await dentro do efeito (Sonar S9383):
    // o carregamento resolve sozinho e atualiza o estado.
    void load();
  }, [load]);

  const toggleFollow = async (community: SpacePxCommunity) => {
    if (!userId) {
      toast({
        title: "Faça login novamente para seguir uma comunidade.",
        variant: "destructive",
      });
      return;
    }
    if (followBusyRef.current) return;
    const isFollowing = followedIds.has(community.id);
    followBusyRef.current = community.id;
    setFollowBusyId(community.id);
    try {
      if (isFollowing) {
        // `removed` falso = nada foi apagado (outra aba já deixou de
        // seguir): o estado muda, mas a contagem não desconta de novo.
        const removed = await unfollowCommunity(userId, community.id);
        if (activeUserRef.current !== userId) return;
        setFollowed((prev) => {
          if (prev.userId !== userId) return prev;
          const ids = new Set(prev.ids);
          ids.delete(community.id);
          return { userId, ids };
        });
        if (removed) {
          setCounts((prev) => {
            const current = prev.get(community.id);
            // Contagem indisponível continua indisponível: não inventa
            // número a partir de um total que não conhecemos.
            if (typeof current !== "number") return prev;
            const next = new Map(prev);
            next.set(community.id, Math.max(0, current - 1));
            return next;
          });
        }
        toast({ title: `Você deixou de seguir ${community.name}.` });
      } else {
        // `created` falso = já seguia (outra aba): a contagem já inclui
        // este follow e não sobe de novo.
        const created = await followCommunity(userId, community.id);
        if (activeUserRef.current !== userId) return;
        setFollowed((prev) => {
          const ids = new Set(prev.userId === userId ? prev.ids : []);
          ids.add(community.id);
          return { userId, ids };
        });
        if (created) {
          setCounts((prev) => {
            const current = prev.get(community.id);
            if (typeof current !== "number") return prev;
            const next = new Map(prev);
            next.set(community.id, current + 1);
            return next;
          });
        }
        toast({ title: `Agora você segue ${community.name}.` });
      }
    } catch {
      toast({
        title: isFollowing
          ? "Não deu para deixar de seguir"
          : "Não deu para seguir a comunidade",
        description: "Verifique sua conexão e tente novamente.",
        variant: "destructive",
      });
    } finally {
      followBusyRef.current = null;
      setFollowBusyId(null);
    }
  };

  const submitRequest = async () => {
    if (submittingRequestRef.current) return;
    const input = {
      name: requestName,
      description: requestDescription,
      reason: requestReason,
    };
    const validationError = validateCommunityRequest(input);
    if (validationError) {
      toast({ title: validationError, variant: "destructive" });
      return;
    }
    if (!userId) {
      toast({
        title: "Faça login novamente para pedir uma comunidade.",
        variant: "destructive",
      });
      return;
    }
    submittingRequestRef.current = true;
    setIsSubmittingRequest(true);
    // Mesmo texto + mesma conta = mesma tentativa: reutiliza o id para
    // o retry após resposta perdida não duplicar o pedido.
    const fingerprint = JSON.stringify([
      input.name.trim(),
      input.description.trim(),
      input.reason.trim(),
    ]);
    if (
      pendingRequestRef.current?.userId !== userId ||
      pendingRequestRef.current?.fingerprint !== fingerprint
    ) {
      pendingRequestRef.current = {
        id: createCommunityRequestId(),
        userId,
        fingerprint,
      };
    }
    try {
      const created = await requestCommunity(
        userId,
        input,
        pendingRequestRef.current.id,
      );
      pendingRequestRef.current = null;
      // Conta trocou durante o envio: o pedido foi gravado para a conta
      // anterior, mas não aparece na tela da conta atual.
      if (activeUserRef.current !== userId) return;
      // Sem duplicar: a busca inicial pode já ter trazido este pedido
      // antes de a resposta do envio chegar.
      setMyRequests((prev) => [
        created,
        ...prev.filter((request) => request.id !== created.id),
      ]);
      setRequestsErrorFor(null);
      setRequestName("");
      setRequestDescription("");
      setRequestReason("");
      setShowRequestForm(false);
      toast({
        title: "Pedido enviado. O Bino vai analisar.",
        description: "A comunidade não é criada na hora: ela entra depois da aprovação.",
      });
    } catch {
      if (activeUserRef.current !== userId) return;
      // Mantém o que a pessoa digitou para ela tentar de novo.
      toast({
        title: "Não deu para enviar o pedido",
        description: "Verifique sua conexão e tente novamente.",
        variant: "destructive",
      });
    } finally {
      submittingRequestRef.current = false;
      setIsSubmittingRequest(false);
    }
  };

  const followerText = (communityId: string) => {
    const count = counts.get(communityId);
    if (typeof count !== "number") return "Seguidores indisponíveis agora";
    if (count === 0) return "Ninguém segue ainda";
    if (count === 1) return "1 pessoa segue";
    return `${count} pessoas seguem`;
  };

  const followButton = (community: SpacePxCommunity, className = "") => {
    const isFollowing = followedIds.has(community.id);
    const busy = followBusyId === community.id;
    return (
      <button
        type="button"
        aria-pressed={isFollowing}
        aria-label={
          isFollowing
            ? `Deixar de seguir ${community.name}`
            : `Seguir ${community.name}`
        }
        disabled={followBusyId !== null}
        onClick={() => void toggleFollow(community)}
        className={`min-h-[48px] px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 flex-shrink-0 disabled:opacity-50 ${
          isFollowing
            ? "bg-secondary text-foreground border border-border"
            : primaryButtonClass
        } ${className}`}
      >
        {isFollowing && <FontAwesomeIcon icon={iconCheck} className="w-4 h-4" />}
        {busy ? "Aguarde..." : isFollowing ? "Seguindo" : "Seguir"}
      </button>
    );
  };

  const communityCard = (community: SpacePxCommunity) => (
    <div
      key={community.id}
      className="bg-card rounded-xl p-3 flex items-center gap-2 border border-border/50"
    >
      <button
        type="button"
        onClick={() => setSelectedId(community.id)}
        aria-label={`Abrir comunidade ${community.name}`}
        className="flex-1 min-w-0 min-h-[56px] flex items-center gap-3 text-left rounded-lg"
      >
        <span className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
          <FontAwesomeIcon icon={iconUsers} className="w-5 h-5 text-primary-text" />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-sm truncate">
            {community.name}
          </span>
          {community.description && (
            <span className="block text-xs text-muted-foreground truncate">
              {community.description}
            </span>
          )}
          <span className="block text-xs text-muted-foreground">
            {followerText(community.id)}
          </span>
        </span>
      </button>
      {followButton(community)}
    </div>
  );

  // ── Detalhe da comunidade ──────────────────────────────────────────────
  if (selected) {
    const isFollowing = followedIds.has(selected.id);
    return (
      <div className="min-h-screen bg-background pb-44">
        <header className="px-4 pt-6 pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              aria-label="Voltar para a lista de comunidades"
              className="w-12 h-12 rounded-xl bg-secondary flex items-center justify-center flex-shrink-0"
            >
              <FontAwesomeIcon icon={iconArrowLeft} className="w-5 h-5" />
            </button>
            <div className="flex-1 min-w-0">
              <h1 className="font-bold text-lg truncate">{selected.name}</h1>
              <p className="text-xs text-muted-foreground">
                {followerText(selected.id)}
              </p>
            </div>
            <ConnectionIndicator />
          </div>
        </header>

        <div className="px-4 space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
            <FontAwesomeIcon icon={iconUsers} className="w-8 h-8 text-primary-text" />
          </div>

          {selected.description && (
            <p className="text-sm text-center text-muted-foreground">
              {selected.description}
            </p>
          )}

          {isFollowing && (
            <p className="text-sm text-center font-medium">
              Você segue esta comunidade.
            </p>
          )}

          {followButton(selected, "w-full")}

          <div className="bg-card rounded-xl p-4 border border-border/50 flex items-start gap-3">
            <FontAwesomeIcon
              icon={iconInfo}
              className="w-5 h-5 text-muted-foreground flex-shrink-0 mt-0.5"
            />
            <p className="text-sm text-muted-foreground">
              Os posts desta comunidade chegam na próxima fase. Seguindo
              agora, você já entra na lista de quem acompanha o assunto.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ── Lista de comunidades ───────────────────────────────────────────────
  const visible = filterCommunities(communities, search);
  const followedVisible = visible.filter((community) =>
    followedIds.has(community.id),
  );
  const otherVisible = visible.filter(
    (community) => !followedIds.has(community.id),
  );
  const searching = search.trim().length > 0;

  return (
    <div className="min-h-screen bg-background pb-44">
      <header className="px-4 pt-6 pb-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">Space PX</h1>
            <p className="text-xs text-muted-foreground">Comunidades do trecho</p>
          </div>
          <ConnectionIndicator />
        </div>
      </header>

      <div className="px-4 space-y-5">
        <div className="relative">
          <FontAwesomeIcon
            icon={iconSearch}
            className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar comunidade..."
            aria-label="Buscar comunidade"
            className="input-field w-full !pl-10 min-h-[48px] text-sm"
          />
        </div>

        {loading ? (
          <div className="text-center py-12 text-muted-foreground" role="status">
            <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-sm">Carregando comunidades...</p>
          </div>
        ) : loadError ? (
          <div className="text-center py-12 text-muted-foreground">
            <FontAwesomeIcon
              icon={iconUsers}
              className="w-10 h-10 mx-auto mb-3 opacity-30"
            />
            <p className="text-sm font-medium text-foreground">
              Não deu para carregar as comunidades
            </p>
            <p className="text-xs mt-1">
              Verifique sua conexão e tente novamente.
            </p>
            <button
              type="button"
              onClick={() => void load()}
              className={`mt-4 min-h-[48px] px-5 rounded-xl ${primaryButtonClass} text-sm font-semibold`}
            >
              Tentar de novo
            </button>
          </div>
        ) : communities.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            <FontAwesomeIcon
              icon={iconUsers}
              className="w-10 h-10 mx-auto mb-3 opacity-30"
            />
            <p className="text-sm">Nenhuma comunidade disponível ainda</p>
            <p className="text-xs mt-1">
              Peça uma comunidade nova no botão abaixo.
            </p>
          </div>
        ) : visible.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            <p className="text-sm">
              Nenhuma comunidade encontrada para “{search.trim()}”.
            </p>
            <p className="text-xs mt-1">
              Tente outra palavra ou peça essa comunidade abaixo.
            </p>
          </div>
        ) : (
          <>
            {followedVisible.length > 0 && (
              <section aria-label="Comunidades que você segue">
                <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-3">
                  Comunidades que você segue
                </h2>
                <div className="space-y-2">
                  {followedVisible.map(communityCard)}
                </div>
              </section>
            )}
            {otherVisible.length > 0 && (
              <section
                aria-label={
                  searching ? "Comunidades encontradas" : "Todas as comunidades"
                }
              >
                <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-3">
                  {followedVisible.length > 0
                    ? "Outras comunidades"
                    : "Todas as comunidades"}
                </h2>
                <div className="space-y-2">{otherVisible.map(communityCard)}</div>
              </section>
            )}
          </>
        )}

        {!loading && !loadError && (
          <section aria-label="Pedir nova comunidade">
            <button
              type="button"
              onClick={() => setShowRequestForm((value) => !value)}
              aria-expanded={showRequestForm}
              className="w-full min-h-[52px] rounded-xl bg-secondary text-foreground text-sm font-semibold flex items-center justify-center gap-2 border border-border"
            >
              <FontAwesomeIcon icon={iconPlus} className="w-4 h-4" />
              Pedir nova comunidade
            </button>

            {showRequestForm && (
              <div className="bg-card rounded-xl p-4 border border-border/50 mt-3 space-y-3">
                <p className="text-sm text-muted-foreground">
                  A comunidade não é criada na hora. O pedido passa por
                  aprovação do Bino ou de Daniel.
                </p>
                <div>
                  <label
                    htmlFor="space-px-request-name"
                    className="block text-sm font-semibold mb-1"
                  >
                    Nome da comunidade
                  </label>
                  <input
                    id="space-px-request-name"
                    value={requestName}
                    onChange={(event) => setRequestName(event.target.value)}
                    onKeyDown={(event) =>
                      event.key === "Enter" && void submitRequest()
                    }
                    placeholder="Ex.: Comida e descanso"
                    maxLength={COMMUNITY_REQUEST_NAME_MAX}
                    className="input-field w-full min-h-[48px] text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="space-px-request-description"
                    className="block text-sm font-semibold mb-1"
                  >
                    Para que serve? (opcional)
                  </label>
                  <textarea
                    id="space-px-request-description"
                    value={requestDescription}
                    onChange={(event) =>
                      setRequestDescription(event.target.value)
                    }
                    placeholder="Ex.: dicas de restaurante e lugar bom para parar"
                    maxLength={COMMUNITY_REQUEST_TEXT_MAX}
                    rows={2}
                    className="input-field w-full text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="space-px-request-reason"
                    className="block text-sm font-semibold mb-1"
                  >
                    Por que ela ainda não existe? (opcional)
                  </label>
                  <textarea
                    id="space-px-request-reason"
                    value={requestReason}
                    onChange={(event) => setRequestReason(event.target.value)}
                    placeholder="Ex.: nenhuma comunidade fala disso hoje"
                    maxLength={COMMUNITY_REQUEST_TEXT_MAX}
                    rows={2}
                    className="input-field w-full text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void submitRequest()}
                  disabled={isSubmittingRequest}
                  className={`w-full min-h-[52px] rounded-xl ${primaryButtonClass} text-sm font-semibold disabled:opacity-50`}
                >
                  {isSubmittingRequest ? "Enviando..." : "Enviar pedido"}
                </button>
              </div>
            )}
          </section>
        )}

        {!loading && !loadError && (visibleMyRequests.length > 0 || requestsError) && (
          <section aria-label="Meus pedidos de comunidade">
            <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-3">
              Meus pedidos
            </h2>
            {requestsError && visibleMyRequests.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Não deu para carregar seus pedidos agora. Tente de novo mais
                tarde.
              </p>
            ) : (
              <div className="space-y-2">
                {visibleMyRequests.map((request) => (
                  <div
                    key={request.id}
                    className="bg-card rounded-xl p-4 border border-border/50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm truncate">
                        {request.name}
                      </span>
                      <span className="text-[11px] font-medium px-2 py-1 rounded-full bg-muted text-foreground flex-shrink-0">
                        {communityRequestStatusLabel(request.status)}
                      </span>
                    </div>
                    {request.description && (
                      <p className="text-xs text-muted-foreground mt-1">
                        {request.description}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground mt-1">
                      Pedido em{" "}
                      {new Date(request.created_at).toLocaleDateString("pt-BR")}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};

export default SpacePXCommunitiesPage;

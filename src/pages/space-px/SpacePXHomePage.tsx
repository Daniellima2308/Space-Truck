import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { appPath } from "@/lib/routes";
import {
  alertTypeLabel,
  fetchActiveAlerts,
  urgentAlerts,
  type RoadAlert,
} from "@/lib/space-px/alerts-data";
import { SpacePXLoading } from "./SpacePXLoading";
import { useAuth } from "@/context/auth-context";
import { ConnectionIndicator } from "@/components/ConnectionIndicator";
import { toast } from "@/hooks/use-toast";
import {
  createCommunityRequestId,
  fetchCommunities,
  fetchMyFollowedCommunityIds,
} from "@/lib/space-px/communities";
import {
  addComment,
  createPost,
  deleteOwnPost,
  fetchComments,
  fetchFeedPosts,
  reactionLabel,
  timeAgoLabel,
  toggleReaction,
  toggleSave,
  validateCommentBody,
  validatePostBody,
  type FeedComment,
  type FeedPost,
} from "@/lib/space-px/posts";
import type { SpacePxCommunity, SpacePxPostKind } from "@/lib/space-px/types";
import {
  FontAwesomeIcon,
  iconBookmark,
  iconComment,
  iconHeart,
  iconHome,
  iconLightbulb,
  iconTrash,
} from "@/lib/icons";
import SpacePXEmptyState from "./SpacePXEmptyState";

/**
 * Aba Início do Space PX — Fase 4, feed e posts (issue #273, cap. 16.1).
 *
 * Feed cronológico dos posts das comunidades, com filtro "Tudo" ou só
 * as comunidades seguidas, criar post de texto ou dica, botão
 * inteligente de reação (Curtir/Útil, cap. 7), comentários e salvar.
 * Foto/vídeo/áudio entram quando existir bucket de mídia no Supabase.
 * Aviso urgente (polícia/assalto) fica fixo no topo — Fase 5.
 */
const primaryButtonClass = "bg-lime-400 text-black";

type FeedFilter = "tudo" | "seguidas";

const SpacePXHomePage = () => {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [communities, setCommunities] = useState<SpacePxCommunity[]>([]);
  const [followedIds, setFollowedIds] = useState<Set<string>>(new Set());
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [urgent, setUrgent] = useState<RoadAlert[]>([]);
  const [filter, setFilter] = useState<FeedFilter>("tudo");

  const [composerCommunityId, setComposerCommunityId] = useState("");
  const [composerKind, setComposerKind] = useState<SpacePxPostKind>("post");
  const [composerBody, setComposerBody] = useState("");
  const [posting, setPosting] = useState(false);
  const postingRef = useRef(false);
  const pendingPostRef = useRef<{ id: string; fingerprint: string } | null>(null);

  const [busyPostIds, setBusyPostIds] = useState<Set<string>>(new Set());
  const [feedLimit, setFeedLimit] = useState(30);
  const loadSeqRef = useRef(0);
  const commentsSeqRef = useRef(0);
  const openCommentsRef = useRef<string | null>(null);
  const pendingCommentRef = useRef<{ id: string; fingerprint: string } | null>(null);
  const [openCommentsId, setOpenCommentsId] = useState<string | null>(null);
  const [comments, setComments] = useState<FeedComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentBody, setCommentBody] = useState("");
  const [commentSending, setCommentSending] = useState(false);

  const activeUserRef = useRef(userId);
  useEffect(() => {
    activeUserRef.current = userId;
    setPosts([]);
    setUrgent([]);
    setOpenCommentsId(null);
    openCommentsRef.current = null;
    setComposerBody("");
    pendingPostRef.current = null;
  }, [userId]);

  const load = useCallback(async () => {
    if (!userId) return;
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setLoadError(false);
    try {
      const [allCommunities, followed] = await Promise.all([
        fetchCommunities(),
        fetchMyFollowedCommunityIds(userId),
      ]);
      if (activeUserRef.current !== userId || loadSeqRef.current !== seq) return;
      setCommunities(allCommunities);
      setFollowedIds(followed);
      setComposerCommunityId((current) =>
        allCommunities.some((community) => community.id === current)
          ? current
          : (allCommunities.find((community) => followed.has(community.id))?.id ??
            allCommunities[0]?.id ??
            ""),
      );
      const names = new Map(allCommunities.map((c) => [c.id, c.name]));
      const feed = await fetchFeedPosts(
        userId,
        filter === "seguidas" ? [...followed] : null,
        names,
        undefined,
        feedLimit,
      );
      if (activeUserRef.current !== userId || loadSeqRef.current !== seq) return;
      setPosts(feed);
      // Faixa urgente é complemento: buscar em paralelo sem segurar
      // o feed já carregado atrás do estado de carregamento.
      void (async () => {
        try {
          const alerts = await fetchActiveAlerts(userId);
          if (activeUserRef.current === userId && loadSeqRef.current === seq) {
            setUrgent(urgentAlerts(alerts));
          }
        } catch {
          // Sem a faixa urgente, o feed segue normal.
        }
      })();
    } catch {
      if (activeUserRef.current === userId && loadSeqRef.current === seq) setLoadError(true);
    } finally {
      if (activeUserRef.current === userId && loadSeqRef.current === seq) setLoading(false);
    }
  }, [userId, filter, feedLimit]);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePost = async () => {
    if (!userId || postingRef.current) return;
    const invalid = validatePostBody(composerBody);
    if (invalid) {
      toast({ title: invalid });
      return;
    }
    if (!composerCommunityId) {
      toast({ title: "Escolhe uma comunidade para postar." });
      return;
    }
    postingRef.current = true;
    setPosting(true);
    const fingerprint = `${composerCommunityId}|${composerKind}|${composerBody.trim()}`;
    if (pendingPostRef.current?.fingerprint !== fingerprint) {
      pendingPostRef.current = { id: createCommunityRequestId(), fingerprint };
    }
    try {
      await createPost(
        userId,
        { communityId: composerCommunityId, kind: composerKind, body: composerBody },
        pendingPostRef.current.id,
      );
      pendingPostRef.current = null;
      setComposerBody("");
      toast({ title: "Post publicado." });
      await load();
    } catch {
      toast({
        title: "Não consegui publicar agora.",
        description: "Confere o sinal e tenta de novo — teu texto continua aqui.",
      });
    } finally {
      postingRef.current = false;
      setPosting(false);
    }
  };

  const patchPost = (postId: string, patch: Partial<FeedPost>) =>
    setPosts((current) =>
      current.map((post) => (post.id === postId ? { ...post, ...patch } : post)),
    );

  const handleReaction = async (post: FeedPost) => {
    if (!userId || busyPostIds.has(post.id)) return;
    setBusyPostIds((cur) => new Set(cur).add(post.id));
    try {
      const reacted = await toggleReaction(userId, post, post.reactedByMe);
      patchPost(post.id, {
        reactedByMe: reacted,
        reactionCount: Math.max(
          0,
          post.reactionCount + (reacted === post.reactedByMe ? 0 : reacted ? 1 : -1),
        ),
      });
    } catch {
      toast({ title: "Não consegui registrar tua reação. Tenta de novo." });
    } finally {
      setBusyPostIds((cur) => { const next = new Set(cur); next.delete(post.id); return next; });
    }
  };

  const handleSave = async (post: FeedPost) => {
    if (!userId || busyPostIds.has(post.id)) return;
    setBusyPostIds((cur) => new Set(cur).add(post.id));
    try {
      const saved = await toggleSave(userId, post.id, post.savedByMe);
      patchPost(post.id, { savedByMe: saved });
      toast({ title: saved ? "Salvo." : "Tirado dos salvos." });
    } catch {
      toast({ title: "Não consegui salvar agora. Tenta de novo." });
    } finally {
      setBusyPostIds((cur) => { const next = new Set(cur); next.delete(post.id); return next; });
    }
  };

  const handleDelete = async (post: FeedPost) => {
    if (!userId || busyPostIds.has(post.id)) return;
    setBusyPostIds((cur) => new Set(cur).add(post.id));
    try {
      await deleteOwnPost(userId, post.id);
      setPosts((current) => current.filter((item) => item.id !== post.id));
      toast({ title: "Post apagado." });
    } catch {
      toast({ title: "Não consegui apagar agora. Tenta de novo." });
    } finally {
      setBusyPostIds((cur) => { const next = new Set(cur); next.delete(post.id); return next; });
    }
  };

  const handleToggleComments = async (post: FeedPost) => {
    if (openCommentsId === post.id) {
      commentsSeqRef.current += 1;
      openCommentsRef.current = null;
      setOpenCommentsId(null);
      return;
    }
    const seq = ++commentsSeqRef.current;
    openCommentsRef.current = post.id;
    setOpenCommentsId(post.id);
    setComments([]);
    setCommentBody("");
    setCommentsLoading(true);
    try {
      const loaded = await fetchComments(post.id);
      if (commentsSeqRef.current !== seq) return;
      setComments(loaded);
    } catch {
      if (commentsSeqRef.current !== seq) return;
      toast({ title: "Não consegui carregar os comentários. Tenta de novo." });
      openCommentsRef.current = null;
      setOpenCommentsId(null);
    } finally {
      if (commentsSeqRef.current === seq) setCommentsLoading(false);
    }
  };

  const handleComment = async (post: FeedPost) => {
    if (!userId || commentSending) return;
    const invalid = validateCommentBody(commentBody);
    if (invalid) {
      toast({ title: invalid });
      return;
    }
    setCommentSending(true);
    const fingerprint = `${post.id}|${commentBody.trim()}`;
    if (pendingCommentRef.current?.fingerprint !== fingerprint) {
      pendingCommentRef.current = { id: createCommunityRequestId(), fingerprint };
    }
    try {
      const created = await addComment(userId, post.id, commentBody, pendingCommentRef.current.id);
      pendingCommentRef.current = null;
      if (openCommentsRef.current === post.id) setComments((current) => [
        ...current,
        { ...created, authorName: "Você" },
      ]);
      patchPost(post.id, { commentCount: post.commentCount + 1 });
      setCommentBody("");
    } catch {
      toast({ title: "Não consegui comentar agora. Tenta de novo." });
    } finally {
      setCommentSending(false);
    }
  };

  return (
    <div className="min-h-screen bg-background pb-44">
      <header className="px-4 pt-6 pb-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">Space PX</h1>
            <p className="text-xs text-muted-foreground">Feed da galera</p>
          </div>
          <ConnectionIndicator />
        </div>
      </header>

      {urgent.length > 0 && (
        <Link
          to={appPath("/px/avisos")}
          className="mx-4 mb-4 block rounded-2xl border border-destructive/50 bg-destructive/10 p-4"
        >
          <p className="text-sm font-bold">Aviso urgente na estrada</p>
          {urgent.slice(0, 3).map((alert) => (
            <p key={alert.id} className="mt-1 text-sm">
              {alertTypeLabel(alert.type)} — {[alert.route, alert.city, alert.location_label].filter(Boolean).join(" · ")}
              {" · "}{timeAgoLabel(alert.created_at)}
            </p>
          ))}
          <p className="mt-2 text-xs font-bold">Ver e confirmar nos Avisos →</p>
        </Link>
      )}

      <section aria-label="Criar post" className="mx-4 rounded-2xl border border-border bg-card p-4">
        <div className="flex gap-2">
          <label className="sr-only" htmlFor="space-px-post-community">
            Comunidade do post
          </label>
          <select
            id="space-px-post-community"
            value={composerCommunityId}
            onChange={(event) => setComposerCommunityId(event.target.value)}
            className="min-h-11 flex-1 rounded-xl border border-border bg-background px-3 text-sm"
          >
            {communities.map((community) => (
              <option key={community.id} value={community.id}>
                {community.name}
              </option>
            ))}
          </select>
          <div className="flex overflow-hidden rounded-xl border border-border" role="group" aria-label="Tipo do post">
            {(["post", "dica"] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={composerKind === kind}
                onClick={() => setComposerKind(kind)}
                className={`min-h-11 px-3 text-sm font-medium ${
                  composerKind === kind ? primaryButtonClass : "bg-background text-muted-foreground"
                }`}
              >
                {kind === "post" ? "Post" : "Dica"}
              </button>
            ))}
          </div>
        </div>
        <label className="sr-only" htmlFor="space-px-post-body">
          Texto do post
        </label>
        <textarea
          id="space-px-post-body"
          value={composerBody}
          onChange={(event) => setComposerBody(event.target.value)}
          placeholder={
            composerKind === "dica"
              ? "Compartilha uma dica que ajuda na estrada…"
              : "O que tá pegando na estrada?"
          }
          rows={3}
          className="mt-3 w-full rounded-xl border border-border bg-background p-3 text-base"
        />
        <button
          type="button"
          onClick={() => void handlePost()}
          disabled={posting}
          className={`mt-3 min-h-12 w-full rounded-xl text-base font-bold disabled:opacity-60 ${primaryButtonClass}`}
        >
          {posting ? "Publicando…" : "Postar"}
        </button>
      </section>

      <div className="mx-4 mt-4 flex gap-2" role="group" aria-label="Filtro do feed">
        {(
          [
            ["tudo", "Tudo"],
            ["seguidas", "Comunidades que sigo"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={`min-h-11 rounded-full border px-4 text-sm font-medium ${
              filter === value
                ? `${primaryButtonClass} border-transparent`
                : "border-border bg-background text-muted-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <SpacePXLoading list="feed" />
      ) : loadError ? (
        <div className="px-4 py-10 text-center">
          <p className="text-sm text-muted-foreground">
            Não consegui carregar o feed agora. Confere o sinal e tenta de novo.
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className={`mt-4 min-h-11 rounded-xl px-5 font-bold ${primaryButtonClass}`}
          >
            Tentar de novo
          </button>
        </div>
      ) : posts.length === 0 ? (
        <SpacePXEmptyState
          icon={iconHome}
          title={
            filter === "seguidas" && followedIds.size === 0
              ? "Você ainda não segue nenhuma comunidade"
              : "Nenhum post por aqui ainda"
          }
          description={
            filter === "seguidas" && followedIds.size === 0
              ? "Segue uma comunidade na aba Comunidades para ver os posts dela aqui, ou volta para Tudo."
              : "Seja o primeiro a postar: conta como tá a estrada, uma dica ou uma resenha."
          }
          next="Os posts aparecem do mais novo para o mais velho."
        />
      ) : (
        <ul className="mx-4 mt-4 space-y-3 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
          {posts.map((post) => (
            <li key={post.id} className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-bold">{post.authorName}</p>
                  <p className="text-xs text-muted-foreground">
                    {post.communityName} · {timeAgoLabel(post.created_at)}
                    {post.kind === "dica" ? " · Dica" : ""}
                  </p>
                </div>
                {post.author_id === userId && (
                  <button
                    type="button"
                    aria-label="Apagar meu post"
                    disabled={busyPostIds.has(post.id)}
                    onClick={() => void handleDelete(post)}
                    className="min-h-11 min-w-11 rounded-xl text-muted-foreground"
                  >
                    <FontAwesomeIcon icon={iconTrash} className="h-4 w-4" />
                  </button>
                )}
              </div>
              <p className="mt-3 whitespace-pre-wrap text-base">{post.body}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={post.reactedByMe}
                  disabled={busyPostIds.has(post.id)}
                  onClick={() => void handleReaction(post)}
                  className={`flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-bold ${
                    post.reactedByMe
                      ? `${primaryButtonClass} border-transparent`
                      : "border-border bg-background"
                  }`}
                >
                  <FontAwesomeIcon
                    icon={post.kind === "dica" ? iconLightbulb : iconHeart}
                    className="h-4 w-4"
                  />
                  {reactionLabel(post.kind)} · {post.reactionCount}
                </button>
                <button
                  type="button"
                  aria-expanded={openCommentsId === post.id}
                  onClick={() => void handleToggleComments(post)}
                  className="flex min-h-11 items-center gap-2 rounded-full border border-border bg-background px-4 text-sm font-bold"
                >
                  <FontAwesomeIcon icon={iconComment} className="h-4 w-4" />
                  Comentários · {post.commentCount}
                </button>
                <button
                  type="button"
                  aria-pressed={post.savedByMe}
                  disabled={busyPostIds.has(post.id)}
                  onClick={() => void handleSave(post)}
                  className={`flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-bold ${
                    post.savedByMe
                      ? `${primaryButtonClass} border-transparent`
                      : "border-border bg-background"
                  }`}
                >
                  <FontAwesomeIcon icon={iconBookmark} className="h-4 w-4" />
                  {post.savedByMe ? "Salvo" : "Salvar"}
                </button>
              </div>

              {openCommentsId === post.id && (
                <div className="mt-4 border-t border-border pt-3">
                  {commentsLoading ? (
                    <SpacePXLoading list="comments" />
                  ) : comments.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Nenhum comentário ainda. Puxa a conversa.
                    </p>
                  ) : (
                    <ul className="space-y-3 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
                      {comments.map((comment) => (
                        <li key={comment.id}>
                          <p className="text-sm font-bold">
                            {comment.authorName}{" "}
                            <span className="font-normal text-muted-foreground">
                              · {timeAgoLabel(comment.created_at)}
                            </span>
                          </p>
                          <p className="whitespace-pre-wrap text-sm">{comment.body}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  <label className="sr-only" htmlFor={`space-px-comment-${post.id}`}>
                    Escrever comentário
                  </label>
                  <textarea
                    id={`space-px-comment-${post.id}`}
                    value={commentBody}
                    onChange={(event) => setCommentBody(event.target.value)}
                    placeholder="Escreve teu comentário…"
                    rows={2}
                    className="mt-3 w-full rounded-xl border border-border bg-background p-3 text-base"
                  />
                  <button
                    type="button"
                    disabled={commentSending}
                    onClick={() => void handleComment(post)}
                    className={`mt-2 min-h-11 w-full rounded-xl font-bold disabled:opacity-60 ${primaryButtonClass}`}
                  >
                    {commentSending ? "Enviando…" : "Comentar"}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {!loading && !loadError && posts.length >= feedLimit && (
        <button
          type="button"
          onClick={() => setFeedLimit((current) => current + 30)}
          className="mx-4 mt-4 min-h-11 w-[calc(100%-2rem)] rounded-xl border border-border bg-background font-bold"
        >
          Carregar posts mais antigos
        </button>
      )}
    </div>
  );
};

export default SpacePXHomePage;

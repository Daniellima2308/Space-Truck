// Bino — botão flutuante e chat de verdade dentro do app.
//
// O Bino aparece em todas as telas protegidas: um botão grande no canto,
// que abre o chat numa janela de baixo para cima, pensada para usar com uma
// mão só. O chat é como o do Gemini/Muse/GPT, sem todas as funções deles:
// várias conversas, lista de recentes, pesquisa, memória e configurações.
// O Bino lembra da conversa: as últimas mensagens vão junto em cada
// pergunta, e ele nunca encerra a conversa por conta própria.
// Sem login, não chama a função. Sem sinal, a pergunta fica guardada no
// celular e é enviada sozinha quando o sinal volta — nada do que foi
// digitado se perde. Erro aqui nunca mostra texto técnico.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/context/auth-context";
import {
  FontAwesomeIcon,
  iconArrowLeft,
  iconHistory,
  iconMessageCircle,
  iconPencil,
  iconPlus,
  iconSearch,
  iconSend,
  iconSettings,
  iconTrash2,
  iconX,
} from "@/lib/icons";
import {
  BINO_PENDING_NOTICE,
  callBinoChat,
  clearAllBinoConversations,
  clearPendingBinoMessagesForChat,
  countPendingBinoMessages,
  createBinoConversation,
  deleteBinoConversation,
  filterBinoConversations,
  getBinoGreeting,
  hasUsedBinoBefore,
  historyForBino,
  listBinoConversations,
  listPendingBinoMessages,
  mapBinoChatError,
  markBinoAsUsed,
  queueBinoMessageForChat,
  readPendingBinoMessagesForChat,
  renameBinoConversation,
  saveBinoConversations,
  titleFromMessage,
  type BinoChatMessage,
  type BinoConversation,
} from "@/lib/binoChat";

type BinoView = "list" | "chat" | "settings";

function newMessage(role: BinoChatMessage["role"], text: string, pending = false): BinoChatMessage {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    role,
    text,
    pending,
    createdAt: new Date().toISOString(),
  };
}

const OFFLINE_OPTIONS = [
  { name: "Leve", model: "Gemma 3 1B", size: "0,62 GB", hint: "Celular mais fraco" },
  { name: "Equilibrada", model: "Qwen3.5-2B", size: "1,27 GB", hint: "Recomendada para a maioria" },
  { name: "Forte", model: "Qwen3.5-4B", size: "2,71 GB", hint: "Só para celular forte" },
];

export function BinoChat() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<BinoView>("list");
  const [conversations, setConversations] = useState<BinoConversation[]>(() =>
    listBinoConversations(userId),
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [pendingCount, setPendingCount] = useState(() =>
    countPendingBinoMessages(userId),
  );
  const [flushing, setFlushing] = useState(false);
  // Conta de onde as conversas carregadas vieram: quando ela muda,
  // recarrega as conversas daquela conta (ajuste de estado durante a
  // renderização, padrão do React para "prop mudou" — sem useEffect).
  const [prevUserId, setPrevUserId] = useState(userId);
  if (prevUserId !== userId) {
    setPrevUserId(userId);
    setConversations(listBinoConversations(userId));
    setPendingCount(countPendingBinoMessages(userId));
    setActiveId(null);
    setView("list");
    setSearch("");
  }
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const flushingRef = useRef(false);

  const active = useMemo(
    () => conversations.find((chat) => chat.id === activeId) ?? null,
    [conversations, activeId],
  );
  const messages = active?.messages ?? [];
  const visibleConversations = useMemo(
    () => filterBinoConversations(conversations, search),
    [conversations, search],
  );

  // As conversas já nascem carregadas (inicializador do useState) e são
  // guardadas no celular sempre que mudam. Nenhum setState aqui dentro:
  // só sincroniza com o armazenamento, fora do React.
  useEffect(() => {
    saveBinoConversations(userId, conversations);
  }, [conversations, userId]);

  const messageCount = messages.length;

  useEffect(() => {
    const anchor = messagesEndRef.current;
    // jsdom (testes) não implementa scrollIntoView: protege a chamada.
    if (anchor && typeof anchor.scrollIntoView === "function") {
      anchor.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messageCount, sending, open, view]);

  useEffect(() => {
    if (!open || view !== "chat") return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open, view]);

  const updateConversation = useCallback(
    (conversationId: string, updater: (chat: BinoConversation) => BinoConversation) => {
      setConversations((current) =>
        current.map((chat) =>
          chat.id === conversationId
            ? { ...updater(chat), updatedAt: new Date().toISOString() }
            : chat,
        ),
      );
    },
    [],
  );

  const appendReply = useCallback(
    (conversationId: string, text: string) => {
      updateConversation(conversationId, (chat) => ({
        ...chat,
        messages: [...chat.messages, newMessage("bino", text)],
      }));
    },
    [updateConversation],
  );

  const flushPending = useCallback(async () => {
    if (flushingRef.current || !userId) return;
    const pending = listPendingBinoMessages(userId);
    if (pending.length === 0) return;
    flushingRef.current = true;
    setFlushing(true);
    setError(null);
    try {
      for (const item of pending) {
        const chat = listBinoConversations(userId).find(
          (entry) => entry.id === item.conversationId,
        );
        if (!chat) {
          clearPendingBinoMessagesForChat(userId, item.conversationId);
          continue;
        }
        try {
          const reply = await callBinoChat(
            item.text,
            historyForBino(chat.messages),
          );
          appendReply(item.conversationId, reply);
          const remaining = readPendingBinoMessagesForChat(userId, item.conversationId)
            .filter((text) => text !== item.text);
          clearPendingBinoMessagesForChat(userId, item.conversationId);
          remaining.forEach((text) =>
            queueBinoMessageForChat(userId, item.conversationId, text),
          );
        } catch (caught) {
          setError(
            caught instanceof Error ? mapBinoChatError(undefined, caught.message) : mapBinoChatError(),
          );
          return;
        }
      }
      setPendingCount(countPendingBinoMessages(userId));
      setConversations((current) =>
        current.map((chat) => ({
          ...chat,
          messages: chat.messages.map((message) =>
            message.pending ? { ...message, pending: false } : message,
          ),
        })),
      );
    } finally {
      flushingRef.current = false;
      setFlushing(false);
    }
  }, [userId, appendReply]);

  // O sinal voltou: envia as perguntas guardadas. O envio acontece
  // dentro do callback do evento (o efeito só assina o evento), que é
  // o padrão do React para sincronizar com sistemas externos.
  useEffect(() => {
    const handleOnline = () => {
      setOnline(true);
      void flushPending();
    };
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [flushPending]);

  const startNewChat = () => {
    const greeting = getBinoGreeting({
      online: typeof navigator === "undefined" ? true : navigator.onLine,
      hasChattedBefore: hasUsedBinoBefore(userId),
    });
    const chat = createBinoConversation(newMessage("bino", greeting));
    setConversations((current) => [chat, ...current]);
    setActiveId(chat.id);
    setView("chat");
    setError(null);
    markBinoAsUsed(userId);
  };

  const openChat = () => {
    setError(null);
    setOpen(true);
    // Com sinal, tenta enviar na hora as perguntas guardadas.
    if (online) void flushPending();
    // Sem conversa nenhuma, abre direto um chat novo com a saudação.
    // Com conversas, mostra a lista de recentes primeiro.
    if (conversations.length === 0) {
      startNewChat();
    } else {
      setView("list");
    }
  };

  const closeChat = () => setOpen(false);

  const openConversation = (conversationId: string) => {
    setActiveId(conversationId);
    setView("chat");
    setError(null);
  };

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending || !active || !userId) return;

    setError(null);
    setInput("");
    const priorMessages = active.messages;
    const userMessage = newMessage("user", text, !online);
    updateConversation(active.id, (chat) => ({
      ...chat,
      title: chat.messages.some((message) => message.role === "user")
        ? chat.title
        : titleFromMessage(text),
      messages: [...chat.messages, userMessage],
    }));

    if (!online) {
      queueBinoMessageForChat(userId, active.id, text);
      setPendingCount(countPendingBinoMessages(userId));
      return;
    }

    setSending(true);
    try {
      // O Bino lembra da conversa: o histórico vai junto.
      const reply = await callBinoChat(text, historyForBino(priorMessages));
      appendReply(active.id, reply);
    } catch (caught) {
      const friendly =
        caught instanceof Error ? mapBinoChatError(undefined, caught.message) : mapBinoChatError();
      if (friendly === BINO_PENDING_NOTICE) {
        queueBinoMessageForChat(userId, active.id, text);
        setPendingCount(countPendingBinoMessages(userId));
        updateConversation(active.id, (chat) => ({
          ...chat,
          messages: chat.messages.map((message) =>
            message.id === userMessage.id ? { ...message, pending: true } : message,
          ),
        }));
      } else {
        setError(friendly);
      }
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (event?: React.FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    void sendMessage(input);
  };

  const handleDelete = (conversationId: string) => {
    deleteBinoConversation(userId, conversationId);
    setConversations((current) => current.filter((chat) => chat.id !== conversationId));
    setConfirmDeleteId(null);
    if (activeId === conversationId) {
      setActiveId(null);
      setView("list");
    }
  };

  const handleClearAll = () => {
    clearAllBinoConversations(userId);
    setConversations([]);
    setActiveId(null);
    setPendingCount(0);
    setConfirmClearAll(false);
    setView("list");
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          data-testid="bino-chat-button"
          onClick={openChat}
          aria-label="Abrir o chat do Bino"
          className="fixed bottom-[84px] right-4 z-40 flex h-14 items-center gap-2 rounded-full bg-primary px-4 text-base font-black text-primary-foreground shadow-lg transition active:scale-[0.97]"
        >
          <FontAwesomeIcon icon={iconMessageCircle} className="h-6 w-6" />
          <span>Bino</span>
        </button>
      )}

      {open && (
        <div
          className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label="Chat do Bino"
          onKeyDown={(event) => {
            if (event.key === "Escape") closeChat();
          }}
        >
          <div className="absolute inset-x-2 bottom-2 flex max-h-[92vh] flex-col overflow-hidden rounded-[2rem] border border-primary/20 bg-background shadow-2xl">
            <div className="border-b border-border bg-background/95 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-black uppercase tracking-[0.2em] text-primary">
                    Space Truck
                  </p>
                  <h2 className="text-2xl font-black leading-tight text-foreground">Bino</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Teu copiloto — frete, rota, tuas contas e o caminhão
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeChat}
                  aria-label="Fechar o chat do Bino"
                  className="flex h-12 min-w-12 items-center justify-center rounded-2xl border border-border bg-card px-4 text-sm font-black text-foreground shadow-sm"
                >
                  <FontAwesomeIcon icon={iconX} className="h-5 w-5" />
                </button>
              </div>
            </div>

            {view === "list" && (
              <div className="flex min-h-0 flex-1 flex-col p-4">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <label htmlFor="bino-chat-search" className="sr-only">
                      Pesquisar nas conversas com o Bino
                    </label>
                    <input
                      id="bino-chat-search"
                      data-testid="bino-chat-search"
                      type="search"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Pesquisar nas conversas…"
                      className="h-14 w-full rounded-2xl border border-border bg-background px-4 py-3 text-base text-foreground outline-none placeholder:text-muted-foreground/70 focus:border-primary"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setView("settings")}
                    aria-label="Configurações do Bino"
                    className="flex h-14 min-w-14 items-center justify-center rounded-2xl border border-border bg-card text-foreground shadow-sm"
                  >
                    <FontAwesomeIcon icon={iconSettings} className="h-5 w-5" />
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="bino-chat-new"
                  onClick={startNewChat}
                  className="mt-3 flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary px-4 text-base font-black text-primary-foreground shadow-sm transition active:scale-[0.98]"
                >
                  <FontAwesomeIcon icon={iconPlus} className="h-5 w-5" />
                  <span>Nova conversa</span>
                </button>

                <div
                  data-testid="bino-chat-list"
                  className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto"
                >
                  {visibleConversations.length === 0 && (
                    <div className="rounded-2xl border border-border bg-card p-4 text-center">
                      <p className="text-sm font-bold text-foreground">
                        {search ? "Nenhuma conversa com esse texto." : "Nenhuma conversa ainda."}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {search
                          ? "Tenta outra palavra."
                          : "Toca em Nova conversa para falar com o Bino."}
                      </p>
                    </div>
                  )}

                  {visibleConversations.map((chat) => (
                    <div
                      key={chat.id}
                      className="flex items-center gap-2 rounded-2xl border border-border bg-card p-3"
                    >
                      <button
                        type="button"
                        onClick={() => openConversation(chat.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <span className="flex items-center gap-2 text-sm font-black text-foreground">
                          <FontAwesomeIcon icon={iconHistory} className="h-4 w-4 shrink-0 text-muted-foreground" />
                          <span className="truncate">{chat.title}</span>
                        </span>
                        <span className="mt-1 block truncate text-xs text-muted-foreground">
                          {chat.messages[chat.messages.length - 1]?.text ?? "Conversa vazia"}
                        </span>
                      </button>
                      {renamingId === chat.id ? (
                        <span className="flex items-center gap-1">
                          <input
                            data-testid="bino-chat-rename-input"
                            value={renameValue}
                            onChange={(event) => setRenameValue(event.target.value)}
                            aria-label="Novo nome da conversa"
                            className="h-11 w-28 rounded-xl border border-border bg-background px-2 text-sm text-foreground outline-none focus:border-primary"
                          />
                          <button
                            type="button"
                            aria-label="Salvar novo nome"
                            onClick={() => {
                              renameBinoConversation(userId, chat.id, renameValue);
                              setConversations(listBinoConversations(userId));
                              setRenamingId(null);
                            }}
                            className="flex h-11 min-w-11 items-center justify-center rounded-xl bg-primary px-2 text-sm font-black text-primary-foreground"
                          >
                            OK
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Renomear conversa ${chat.title}`}
                          onClick={() => {
                            setRenamingId(chat.id);
                            setRenameValue(chat.title);
                          }}
                          className="flex h-11 min-w-11 items-center justify-center rounded-xl border border-border bg-background text-foreground"
                        >
                          <FontAwesomeIcon icon={iconPencil} className="h-4 w-4" />
                        </button>
                      )}
                      {confirmDeleteId === chat.id ? (
                        <span className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label="Confirmar exclusão da conversa"
                            onClick={() => handleDelete(chat.id)}
                            className="flex h-11 min-w-11 items-center justify-center rounded-xl bg-destructive px-2 text-sm font-black text-destructive-foreground"
                          >
                            Excluir
                          </button>
                          <button
                            type="button"
                            aria-label="Cancelar exclusão"
                            onClick={() => setConfirmDeleteId(null)}
                            className="flex h-11 min-w-11 items-center justify-center rounded-xl border border-border bg-background text-foreground"
                          >
                            <FontAwesomeIcon icon={iconX} className="h-4 w-4" />
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Excluir conversa ${chat.title}`}
                          onClick={() => setConfirmDeleteId(chat.id)}
                          className="flex h-11 min-w-11 items-center justify-center rounded-xl border border-border bg-background text-foreground"
                        >
                          <FontAwesomeIcon icon={iconTrash2} className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {view === "settings" && (
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
                <button
                  type="button"
                  onClick={() => setView("list")}
                  className="flex h-12 items-center gap-2 rounded-2xl border border-border bg-card px-4 text-sm font-black text-foreground"
                >
                  <FontAwesomeIcon icon={iconArrowLeft} className="h-4 w-4" />
                  Voltar para as conversas
                </button>

                <section className="rounded-2xl border border-border bg-card p-4">
                  <h3 className="text-base font-black text-foreground">IA offline</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    A IA offline ainda não chegou. Quando chegar, tu escolhe uma vez se quer
                    baixar ou continuar só com a versão online. As opções vão ser:
                  </p>
                  <ul className="mt-3 space-y-2">
                    {OFFLINE_OPTIONS.map((option) => (
                      <li
                        key={option.name}
                        className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background p-3"
                      >
                        <span className="text-sm font-bold text-foreground">
                          {option.name} — {option.model}
                          <span className="block text-xs font-normal text-muted-foreground">
                            {option.hint}
                          </span>
                        </span>
                        <span className="shrink-0 rounded-full bg-muted px-2 py-1 text-xs font-black text-muted-foreground">
                          {option.size}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Baixar gasta espaço e internet — o ideal é baixar no Wi-Fi. Celular fraco
                    pode ficar lento com a versão forte.
                  </p>
                </section>

                <section className="rounded-2xl border border-border bg-card p-4">
                  <h3 className="text-base font-black text-foreground">Apagar conversas</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Apaga todas as tuas conversas com o Bino neste celular. Não dá para
                    desfazer.
                  </p>
                  {confirmClearAll ? (
                    <span className="mt-3 flex gap-2">
                      <button
                        type="button"
                        data-testid="bino-chat-clear-confirm"
                        onClick={handleClearAll}
                        className="flex h-12 flex-1 items-center justify-center rounded-2xl bg-destructive px-4 text-sm font-black text-destructive-foreground"
                      >
                        Apagar tudo
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        className="flex h-12 flex-1 items-center justify-center rounded-2xl border border-border bg-background px-4 text-sm font-black text-foreground"
                      >
                        Cancelar
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      data-testid="bino-chat-clear"
                      onClick={() => setConfirmClearAll(true)}
                      className="mt-3 flex h-12 w-full items-center justify-center rounded-2xl border border-destructive/40 bg-destructive/10 px-4 text-sm font-black text-foreground"
                    >
                      Apagar todas as conversas
                    </button>
                  )}
                </section>
              </div>
            )}

            {view === "chat" && (
              <>
                <div className="flex items-center gap-2 px-4 pt-3">
                  <button
                    type="button"
                    onClick={() => setView("list")}
                    aria-label="Voltar para as conversas"
                    className="flex h-11 min-w-11 items-center justify-center rounded-xl border border-border bg-card text-foreground"
                  >
                    <FontAwesomeIcon icon={iconArrowLeft} className="h-4 w-4" />
                  </button>
                  <p className="min-w-0 flex-1 truncate text-sm font-black text-foreground">
                    {active?.title ?? "Conversa com o Bino"}
                  </p>
                  <button
                    type="button"
                    onClick={() => setView("settings")}
                    aria-label="Configurações do Bino"
                    className="flex h-11 min-w-11 items-center justify-center rounded-xl border border-border bg-card text-foreground"
                  >
                    <FontAwesomeIcon icon={iconSettings} className="h-4 w-4" />
                  </button>
                </div>

                <div
                  data-testid="bino-chat-messages"
                  className="max-h-[55vh] flex-1 space-y-3 overflow-y-auto p-4"
                >
                  {!userId && (
                    <div role="alert" className="rounded-2xl border border-warning/30 bg-warning/10 p-4 text-sm font-semibold text-foreground">
                      Faça login para usar o Bino.
                    </div>
                  )}

                  {messages.map((message) => (
                    <div
                      key={message.id}
                      className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-3xl p-4 text-sm leading-relaxed ${
                          message.role === "user"
                            ? "bg-primary text-primary-foreground"
                            : "border border-border bg-card text-foreground"
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">{message.text}</p>
                        {message.pending && (
                          <p className="mt-2 text-[11px] font-bold opacity-80">
                            Aguardando envio
                          </p>
                        )}
                      </div>
                    </div>
                  ))}

                  {sending && (
                    <div className="flex justify-start">
                      <div className="rounded-3xl border border-border bg-card p-4 text-sm text-muted-foreground">
                        O Bino está digitando…
                      </div>
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {error && (
                  <div
                    role="alert"
                    data-testid="bino-chat-error"
                    className="mx-4 mb-2 rounded-2xl border border-warning/30 bg-warning/10 p-3 text-sm font-semibold text-foreground"
                  >
                    {error}
                  </div>
                )}

                {pendingCount > 0 && (
                  <div
                    data-testid="bino-chat-pending-notice"
                    className="mx-4 mb-2 rounded-2xl border border-border bg-muted/20 p-3 text-xs font-semibold text-muted-foreground"
                  >
                    {flushing
                      ? "Enviando tuas perguntas guardadas…"
                      : `${BINO_PENDING_NOTICE} (${pendingCount} guardada${pendingCount === 1 ? "" : "s"})`}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="border-t border-border bg-background p-4">
                  <label htmlFor="bino-chat-input" className="sr-only">
                    Escreva tua pergunta para o Bino
                  </label>
                  <div className="flex items-end gap-2">
                    <textarea
                      ref={inputRef}
                      id="bino-chat-input"
                      data-testid="bino-chat-input"
                      value={input}
                      onChange={(event) => setInput(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault();
                          void sendMessage(input);
                        }
                      }}
                      placeholder="Pergunta pro Bino…"
                      rows={2}
                      disabled={sending || !userId}
                      className="min-h-14 flex-1 resize-none rounded-2xl border border-border bg-background px-4 py-3 text-base text-foreground outline-none placeholder:text-muted-foreground/70 focus:border-primary"
                    />
                    <button
                      type="submit"
                      data-testid="bino-chat-send"
                      disabled={sending || !userId || input.trim().length === 0}
                      aria-label="Enviar pergunta para o Bino"
                      className="flex h-14 min-w-14 items-center justify-center rounded-2xl bg-primary px-4 text-primary-foreground shadow-sm transition active:scale-[0.98] disabled:opacity-50"
                    >
                      <FontAwesomeIcon icon={iconSend} className="h-5 w-5" />
                    </button>
                  </div>
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    O Bino lembra desta conversa. Sem sinal, tua pergunta fica guardada e é enviada sozinha quando o sinal voltar.
                  </p>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

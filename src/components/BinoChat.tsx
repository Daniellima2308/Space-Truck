// Bino — botão flutuante e chat dentro do app.
//
// O Bino aparece em todas as telas protegidas: um botão grande no canto,
// que abre o chat numa janela de baixo para cima, pensada para usar com uma
// mão só. O chat fala com a Edge Function `bino` (papel "chat") com o login
// do usuário; sem login, não chama a função. Sem sinal, a pergunta fica
// guardada no celular e é enviada sozinha quando o sinal volta — nada do
// que foi digitado se perde. Erro aqui nunca mostra texto técnico.

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/auth-context";
import { FontAwesomeIcon, iconMessageCircle, iconSend, iconX } from "@/lib/icons";
import {
  BINO_PENDING_NOTICE,
  callBinoChat,
  clearPendingBinoMessages,
  getBinoGreeting,
  hasUsedBinoBefore,
  mapBinoChatError,
  markBinoAsUsed,
  queueBinoMessage,
  readBinoHistory,
  readPendingBinoMessages,
  saveBinoHistory,
  type BinoChatMessage,
} from "@/lib/binoChat";

function newMessage(role: BinoChatMessage["role"], text: string, pending = false): BinoChatMessage {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    role,
    text,
    pending,
    createdAt: new Date().toISOString(),
  };
}

export function BinoChat() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<BinoChatMessage[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [flushing, setFlushing] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const flushingRef = useRef(false);

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    if (historyLoaded) return;
    setMessages(readBinoHistory(userId));
    setPendingCount(readPendingBinoMessages(userId).length);
    setHistoryLoaded(true);
  }, [userId, historyLoaded]);

  useEffect(() => {
    if (!historyLoaded) return;
    saveBinoHistory(userId, messages);
  }, [messages, userId, historyLoaded]);

  useEffect(() => {
    const anchor = messagesEndRef.current;
    // jsdom (testes) não implementa scrollIntoView: protege a chamada.
    if (anchor && typeof anchor.scrollIntoView === "function") {
      anchor.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, sending, open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open ]);

  const appendReply = useCallback((text: string) => {
    setMessages((current) => [...current, newMessage("bino", text)]);
  }, []);

  const flushPending = useCallback(async () => {
    if (flushingRef.current || !userId) return;
    const pending = readPendingBinoMessages(userId);
    if (pending.length === 0) return;
    flushingRef.current = true;
    setFlushing(true);
    setError(null);
    try {
      for (let index = 0; index < pending.length; index += 1) {
        try {
          const reply = await callBinoChat(pending[index]);
          appendReply(reply);
        } catch (caught) {
          // Guarda o resto para a próxima vez que o sinal voltar.
          clearPendingBinoMessages(userId);
          pending.slice(index).forEach((text) => queueBinoMessage(userId, text));
          setPendingCount(pending.length - index);
          setError(
            caught instanceof Error ? mapBinoChatError(undefined, caught.message) : mapBinoChatError(),
          );
          return;
        }
      }
      clearPendingBinoMessages(userId);
      setPendingCount(0);
      setMessages((current) =>
        current.map((message) => (message.pending ? { ...message, pending: false } : message)),
      );
    } finally {
      flushingRef.current = false;
      setFlushing(false);
    }
  }, [userId, appendReply]);

  useEffect(() => {
    if (!online || !open || !userId) return;
    void flushPending();
  }, [online, open, userId, flushPending]);

  const openChat = () => {
    setError(null);
    setOpen(true);
    if (messages.length === 0) {
      const greeting = getBinoGreeting({
        online: typeof navigator === "undefined" ? true : navigator.onLine,
        hasChattedBefore: hasUsedBinoBefore(userId),
      });
      setMessages([newMessage("bino", greeting)]);
      markBinoAsUsed(userId);
    }
  };

  const closeChat = () => setOpen(false);

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending) return;
    if (!userId) {
      setError("Faça login para usar o Bino.");
      return;
    }

    setError(null);
    setInput("");
    const userMessage = newMessage("user", text, !online);
    setMessages((current) => [...current, userMessage]);

    if (!online) {
      queueBinoMessage(userId, text);
      setPendingCount(readPendingBinoMessages(userId).length);
      return;
    }

    setSending(true);
    try {
      const reply = await callBinoChat(text);
      appendReply(reply);
    } catch (caught) {
      const friendly =
        caught instanceof Error ? mapBinoChatError(undefined, caught.message) : mapBinoChatError();
      if (friendly === BINO_PENDING_NOTICE) {
        queueBinoMessage(userId, text);
        setPendingCount(readPendingBinoMessages(userId).length);
        setMessages((current) =>
          current.map((message) =>
            message.id === userMessage.id ? { ...message, pending: true } : message,
          ),
        );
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
                O Bino responde com a IA do Space-Truck. Sem sinal, tua pergunta fica guardada e é enviada sozinha quando o sinal voltar.
              </p>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

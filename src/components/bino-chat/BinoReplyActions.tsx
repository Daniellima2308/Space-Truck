// Ações da resposta do Bino (extraídas de BinoChat.tsx).
import { useBinoReplyVoice } from "./useBinoReplyVoice";
import { BinoChatMessage } from "@/lib/binoChat";
import { aquecerVozBino } from "@/lib/binoVozEspera";
import {
  FontAwesomeIcon,
  iconCheck,
  iconChevronUp,
  iconCopyOutline,
  iconRefreshCw,
  iconThumbsDown,
  iconThumbsDownOutline,
  iconThumbsUp,
  iconThumbsUpOutline,
  iconVolume2,
} from "@/lib/icons";
import { useState } from "react";

/**
 * Ações da resposta, no padrão dos chats de IA de verdade (Gemini):
 * fileira discreta de ícones logo abaixo da bolha, sem caixa nem
 * pílula de texto. O ícone é pequeno (18px), mas a área de toque é
 * de 44px, pro dedão na estrada. Copiar vira um "check" verde por
 * alguns segundos; gostei/não gostei preenchem quando ativos;
 * refazer abre um menuzinho (refazer / mais curta), igual ao Gemini.
 */
export function BinoReplyActions({
  message,
  copied,
  redoDisabled,
  onCopy,
  onRate,
  onRegenerate,
  onSpeakingChange,
}: {
  message: BinoChatMessage;
  copied: boolean;
  redoDisabled: boolean;
  onCopy: () => void;
  onRate: (feedback: "gostei" | "nao-gostei") => void;
  onRegenerate: (mode: "refazer" | "mais-curta") => void;
  onSpeakingChange?: (speaking: boolean) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { speaking, voiceLoading, voiceNotice, toggleSpeak } =
    useBinoReplyVoice(message, onSpeakingChange);
  const base =
    "flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground transition-all duration-150 hover:bg-foreground/[0.06] hover:text-foreground active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-35";
  return (
    <div className="-ml-2.5 mt-0.5 flex items-center" role="group" aria-label="Ações da resposta">
      <button
        type="button"
        data-testid="bino-action-copy"
        aria-label={copied ? "Copiado" : "Copiar resposta"}
        title={copied ? "Copiado" : "Copiar"}
        onClick={onCopy}
        className={`${base} ${copied ? "text-primary-text hover:text-primary-text" : ""}`}
      >
        <FontAwesomeIcon icon={copied ? iconCheck : iconCopyOutline} className="h-[18px] w-[18px]" />
      </button>
      <span className="sr-only" aria-live="polite">{copied ? "Resposta copiada" : ""}</span>
      <button
        type="button"
        data-testid="bino-action-like"
        aria-label="Gostei da resposta"
        aria-pressed={message.feedback === "gostei"}
        title="Gostei"
        onClick={() => onRate("gostei")}
        className={`${base} ${message.feedback === "gostei" ? "text-primary-text hover:text-primary-text" : ""}`}
      >
        <FontAwesomeIcon
          icon={message.feedback === "gostei" ? iconThumbsUp : iconThumbsUpOutline}
          className="h-[18px] w-[18px]"
        />
      </button>
      <button
        type="button"
        data-testid="bino-action-dislike"
        aria-label="Não gostei da resposta"
        aria-pressed={message.feedback === "nao-gostei"}
        title="Não gostei"
        onClick={() => onRate("nao-gostei")}
        className={`${base} ${message.feedback === "nao-gostei" ? "text-foreground" : ""}`}
      >
        <FontAwesomeIcon
          icon={message.feedback === "nao-gostei" ? iconThumbsDown : iconThumbsDownOutline}
          className="h-[18px] w-[18px]"
        />
      </button>
      {(
        <button
          type="button"
          data-testid="bino-action-listen"
          aria-label={
            voiceLoading
              ? "Gerando minha voz"
              : speaking
                ? "Parar de ouvir"
                : "Ouvir resposta"
          }
          aria-pressed={speaking || voiceLoading}
          title={speaking || voiceLoading ? "Parar" : "Ouvir"}
          onPointerDown={aquecerVozBino}
          onFocus={aquecerVozBino}
          onClick={() => void toggleSpeak()}
          className={`${base} ${speaking ? "text-primary-text hover:text-primary-text" : ""}`}
        >
          {voiceLoading ? (
            <span
              aria-hidden="true"
              className="block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
            />
          ) : speaking ? (
            <span aria-hidden="true" className="block h-3.5 w-3.5 rounded-[3px] bg-current" />
          ) : (
            <FontAwesomeIcon icon={iconVolume2} className="h-[18px] w-[18px]" />
          )}
        </button>
      )}
      {voiceLoading && (
        <output className="max-w-44 text-[11px] leading-tight text-muted-foreground">
          Tô carregando minha voz…
        </output>
      )}
      {voiceNotice && (
        <span role="status" className="max-w-44 text-[11px] leading-tight text-muted-foreground">
          {voiceNotice}
        </span>
      )}
      <span className="relative">
        <button
          type="button"
          data-testid="bino-action-redo-menu"
          aria-label="Refazer resposta"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="Refazer"
          disabled={redoDisabled}
          onClick={() => setMenuOpen((open) => !open)}
          className={base}
        >
          <FontAwesomeIcon icon={iconRefreshCw} className="h-[18px] w-[18px]" />
        </button>
        {menuOpen && (
          <>
            <button
              type="button"
              aria-hidden="true"
              tabIndex={-1}
              className="fixed inset-0 z-10 cursor-default"
              onClick={() => setMenuOpen(false)}
            />
            <span
              role="menu"
              onKeyDown={(event) => { if (event.key === "Escape") setMenuOpen(false); }}
              className="absolute bottom-full left-0 z-20 mb-1 block w-44 overflow-hidden rounded-2xl border border-border bg-card py-1.5 shadow-xl"
            >
              <button
                type="button"
                role="menuitem"
                data-testid="bino-action-redo"
                disabled={redoDisabled}
                onClick={() => { setMenuOpen(false); onRegenerate("refazer"); }}
                className="flex min-h-11 w-full items-center gap-3 px-4 text-left text-sm font-semibold text-foreground transition-colors hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:bg-foreground/[0.06] disabled:pointer-events-none disabled:opacity-35"
              >
                <FontAwesomeIcon icon={iconRefreshCw} className="h-4 w-4 text-muted-foreground" />
                Refazer
              </button>
              <button
                type="button"
                role="menuitem"
                data-testid="bino-action-shorter"
                disabled={redoDisabled}
                onClick={() => { setMenuOpen(false); onRegenerate("mais-curta"); }}
                className="flex min-h-11 w-full items-center gap-3 px-4 text-left text-sm font-semibold text-foreground transition-colors hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:bg-foreground/[0.06] disabled:pointer-events-none disabled:opacity-35"
              >
                <FontAwesomeIcon icon={iconChevronUp} className="h-4 w-4 text-muted-foreground" />
                Mais curta
              </button>
            </span>
          </>
        )}
      </span>
    </div>
  );
}

// Barra de gravação do Bino (extraída de BinoChat.tsx).
import {
  MAX_AUDIO_SECONDS,
  formatAudioTime,
} from "./binoAudioShared";
import { BinoAvatar } from "@/components/BinoAvatar";
import {
  FontAwesomeIcon,
  iconChevronLeft,
  iconChevronUp,
  iconLock,
  iconSend,
  iconX,
} from "@/lib/icons";
import {
  useEffect,
  useRef,
} from "react";

/**
 * Barra de gravação (Daniel, 2026-12-19): padrão dos apps de
 * conversa, bater o olho e saber — ponto vermelho, tempo, onda
 * real, cancelar e enviar redondos, dica do deslizar dentro da
 * barra. Mesmo desenho no claro e no escuro, no chat cheio e na
 * miniatura; só muda a largura e os tokens de cor do tema.
 */
export function BinoRecordingBar({
  seconds,
  levels,
  silent,
  onSend,
  onCancel,
  compact = false,
  showAvatar = false,
  holdToSend = false,
  slideDx = 0,
  slideDy = 0,
  slideCancelArmed = false,
  slideLockArmed = false,
  locked = false,
  pending = false,
}: {
  seconds: number;
  /** Níveis reais do microfone (0..1), um por barrinha. */
  levels?: number[];
  /** Microfone aberto mas nada captado: avisa na hora. */
  silent?: boolean;
  onSend: () => void;
  onCancel: () => void;
  compact?: boolean;
  // Um Bino só por tela: na conversa aberta quem expressa é o
  // cabeçalho (ouvindo); a barra só mostra avatar quando ela é a
  // única superfície (caixinha compacta sem miniatura).
  showAvatar?: boolean;
  /** Segurando o botão de gravar: soltar envia (Daniel, 2026-12-18). */
  holdToSend?: boolean;
  /** Quanto o dedo deslizou pra esquerda segurando (px): a barra
   * segue o dedo 1:1, com elástico depois do ponto de cancelar. */
  slideDx?: number;
  /** Quanto o dedo subiu segurando (px): rumo à trava. */
  slideDy?: number;
  /** Passou do ponto: soltar cancela em vez de enviar. */
  slideCancelArmed?: boolean;
  /** Subiu até a trava: soltar mantém gravando sem segurar. */
  slideLockArmed?: boolean;
  /** Gravação travada (deslizou pra cima e soltou). */
  locked?: boolean;
  /** Microfone ainda abrindo (permissão/aparelho): a barra já
   * aparece no apertar, pra nunca parecer que não gravou
   * (Daniel, 2026-12-19: "só aparece em alguns momentos"). */
  pending?: boolean;
}) {
  const progress = Math.min(100, (seconds / MAX_AUDIO_SECONDS) * 100);
  // Fluidez estilo WhatsApp (Daniel, 2026-12-19): a barra segue o
  // dedo 1:1 pra esquerda e sobe junto rumo à trava; depois do
  // ponto de armar, elástico (anda cada vez menos). Soltou sem
  // cancelar/enviar (trava ou toque), ela volta com mola.
  const rubber = (value: number, point: number) =>
    value <= point ? value : point + (value - point) * 0.32;
  const followX = rubber(slideDx, 72);
  const followY = rubber(slideDy, 64) * 0.45;
  const lockProgress = Math.min(1, slideDy / 64);
  const cancelProgress = Math.min(1, slideDx / 72);
  const sendRef = useRef<HTMLButtonElement | null>(null);
  // Foco não se perde na troca campo↔barra (gitar, PR #307): entra
  // no botão de enviar e volta pro microfone ao sair da gravação.
  useEffect(() => {
    if (!pending) sendRef.current?.focus({ preventScroll: true });
  }, [pending]);
  useEffect(() => {
    return () => {
      window.requestAnimationFrame(() => {
        document
          .querySelector<HTMLElement>('[data-testid="bino-mini-mic"], [data-testid="bino-chat-mic"]')
          ?.focus({ preventScroll: true });
      });
    };
  }, []);
  return (
    <div
      data-testid="bino-chat-recording"
      className="relative will-change-transform"
      style={{
        transform: `translate3d(${-followX.toFixed(1)}px, ${-followY.toFixed(1)}px, 0)`,
        transition: holdToSend
          ? "none"
          : "transform 320ms cubic-bezier(0.34, 1.45, 0.64, 1)",
      }}
    >
      {holdToSend && slideDy > 4 && !slideCancelArmed && (
        <span
          aria-hidden="true"
          data-testid="bino-rec-lock"
          data-armed={slideLockArmed || undefined}
          className={`absolute -top-14 right-2 flex h-11 w-11 flex-col items-center justify-center rounded-full border shadow-xl transition-colors duration-150 ${slideLockArmed ? "border-lime-400 bg-lime-400 text-black" : "border-border/60 bg-card text-muted-foreground"}`}
          style={{
            opacity: 0.25 + lockProgress * 0.75,
            transform: `translateY(${((1 - lockProgress) * 14).toFixed(1)}px) scale(${(0.72 + lockProgress * 0.38).toFixed(3)})`,
          }}
        >
          <FontAwesomeIcon icon={iconChevronUp} className="-mb-1 h-3 w-3" />
          <FontAwesomeIcon icon={iconLock} className="h-4 w-4" />
        </span>
      )}
      <span role="status" aria-live="polite" className="sr-only">
        {slideCancelArmed
          ? "Solta pra cancelar a gravação."
          : slideLockArmed
            ? "Solta pra travar a gravação e falar sem segurar."
            : locked
              ? "Gravação travada. Toca em enviar pra mandar, ou no X pra cancelar."
              : pending
                ? "Preparando o microfone."
                : holdToSend
                  ? "Gravando áudio. Solta pra enviar, desliza pra esquerda pra cancelar, ou pra cima pra travar."
                  : "Gravando áudio. Ao atingir 1 minuto, envia sozinho."}
      </span>
      {silent && (
        <span role="status" aria-live="polite" className="sr-only">
          Não tô ouvindo nada — chega mais perto do microfone.
        </span>
      )}
      {/* Padrão único claro/escuro (Daniel, 2026-12-19): a mesma
          pílula dos apps de conversa — ponto vermelho e tempo à
          esquerda, onda no meio, cancelar e enviar redondos à
          direita, dica do deslizar dentro da barra. Só os tokens
          de cor trocam com o tema; desenho e tamanhos não. */}
      <div
        className={`bino-rec-in relative overflow-hidden rounded-[1.75rem] border bg-card shadow-xl transition-colors duration-150 ${slideCancelArmed ? "border-red-500/60 bg-red-500/[0.04]" : "border-border/60"}`}
      >
        <div className="flex items-center gap-2 px-2.5 py-2">
          {showAvatar ? (
            <span className="relative flex h-9 w-9 shrink-0 items-center justify-center">
              <BinoAvatar size="sm" situation="ouvindo" animated={false} />
              <span aria-hidden="true" className="bino-rec-dot absolute right-0 top-0 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-card" />
            </span>
          ) : (
            <span aria-hidden="true" className="flex h-9 w-6 shrink-0 items-center justify-center">
              <span className="bino-rec-dot h-2.5 w-2.5 rounded-full bg-red-500" />
            </span>
          )}
          <span className="flex shrink-0 items-baseline gap-1 whitespace-nowrap">
            <span className="text-[17px] font-extrabold tabular-nums leading-none text-foreground">
              {formatAudioTime(seconds)}
            </span>
            <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">
              /{formatAudioTime(MAX_AUDIO_SECONDS)}
            </span>
          </span>
          <div aria-hidden="true" className="mx-1 flex h-6 min-w-0 flex-1 items-center justify-between overflow-hidden">
            {(levels && levels.length > 0
              ? levels
              : [0.5, 0.9, 0.35, 1, 0.65, 0.85, 0.4, 0.95, 0.55, 0.75, 0.3, 0.9, 0.6, 1, 0.45, 0.8]
            ).map((height, index) => (
              <span
                key={index}
                data-testid="bino-rec-level"
                className={`bino-rec-level w-[3px] shrink-0 rounded-full ${silent ? "bg-amber-500" : "bg-lime-500"}`}
                style={{ height: "100%", transform: `scaleY(${Math.max(0.14, Math.min(1, height))})`, opacity: 0.55 + Math.min(0.45, height * 0.45) }}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancelar gravação"
            data-armed={slideCancelArmed || undefined}
            style={holdToSend && !slideCancelArmed ? { transform: `scale(${(1 + cancelProgress * 0.14).toFixed(3)})` } : undefined}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition duration-150 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${slideCancelArmed ? "scale-125 bg-red-500 text-white" : "bg-muted text-muted-foreground hover:text-foreground"}`}
          >
            <FontAwesomeIcon icon={iconX} className="h-4 w-4" />
          </button>
          <button
            ref={sendRef}
            type="button"
            onClick={onSend}
            disabled={pending}
            aria-label="Parar e enviar o áudio"
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lime-400 text-black transition duration-150 hover:bg-lime-300 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40 ${slideCancelArmed ? "opacity-35 saturate-50" : ""}`}
          >
            <FontAwesomeIcon icon={iconSend} className="h-4 w-4" />
            <span className="sr-only">{compact ? "Enviar" : "Parar e enviar"}</span>
          </button>
        </div>
        {(holdToSend || silent || pending || locked) && (
          <p
            data-testid={pending ? "bino-rec-pending" : holdToSend || locked ? "bino-hold-record-hint" : undefined}
            role={silent && !holdToSend ? "status" : undefined}
            aria-hidden={holdToSend || locked || undefined}
            className={`flex items-center justify-center gap-1 border-t border-border/50 px-3 py-1.5 text-[11px] font-semibold transition-colors duration-150 ${slideCancelArmed ? "text-red-500" : slideLockArmed || locked ? "text-lime-600" : silent ? "text-amber-600" : "text-muted-foreground"}`}
          >
            {silent && !slideCancelArmed && !slideLockArmed ? (
              "Não tô ouvindo nada — chega mais perto do microfone."
            ) : locked ? (
              <>
                <FontAwesomeIcon icon={iconLock} className="h-3 w-3" />
                Gravando travado · toca em enviar
              </>
            ) : pending && !slideCancelArmed && !slideLockArmed ? (
              "Preparando o microfone…"
            ) : slideLockArmed ? (
              <>
                <FontAwesomeIcon icon={iconLock} className="h-3 w-3" />
                Solta pra travar
              </>
            ) : (
              <>
                <FontAwesomeIcon icon={iconChevronLeft} className={`h-3 w-3 ${slideCancelArmed ? "" : "bino-slide-cancel-nudge"}`} />
                {slideCancelArmed ? "Solta pra cancelar" : "Desliza pra cancelar · sobe pra travar · solta envia"}
              </>
            )}
          </p>
        )}
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[2px] bg-foreground/10">
          <div
            className="h-full bg-lime-500 transition-[width] duration-1000 ease-linear"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
      <p className="mt-1.5 px-2 text-center text-[10px] font-normal leading-snug text-muted-foreground">
        Evite falar dados pessoais, o seu áudio vai pro Google transcrever.
      </p>
    </div>
  );
}

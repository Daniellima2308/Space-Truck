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
//
// Identidade: verde-limão vivo sobre preto, a cor do Bino. O cabeçalho
// mostra quem está falando (avatar, nome e sinal), as bolhas separam
// quem é o Bino e quem é o usuário, e a pesquisa é visivelmente uma
// pesquisa — lupa, pequena e cinza — e nunca se confunde com o campo
// de pergunta, que é grande e verde.

import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/context/auth-context";
import { AppContext } from "@/context/app-context";
import { reprocessFuelingsForTrip } from "@/context/mutations/helpers";
import { appPath } from "@/lib/routes";
import { LEGAL_MICRO } from "@/lib/legalConfig";
import { useInRouterContext, useLocation, useNavigate } from "react-router-dom";
import {
  FontAwesomeIcon,
  iconArrowLeft,
  iconChevronDown,
  iconChevronLeft,
  iconChevronRight,
  iconAlertTriangle,
  iconCamera,
  iconCheck,
  iconChevronUp,
  iconCircleCheck,
  iconCopyOutline,
  iconFuel,
  iconImage,
  iconLoader2,
  iconLock,
  iconMic,
  iconPause,
  iconPlay,
  iconMoreVertical,
  iconPencil,
  iconPlus,
  iconReceipt,
  iconRefreshCw,
  iconRoute,
  iconSearch,
  iconSend,
  iconSettings,
  iconThumbsDown,
  iconThumbsDownOutline,
  iconThumbsUp,
  iconThumbsUpOutline,
  iconTrash2,
  iconTruck,
  iconVolume2,
  iconWallet,
  iconX,
} from "@/lib/icons";
import {
  BINO_BATCH_OFFLINE_NOTICE,
  BINO_CLOSE_SKILL_OFFLINE_NOTICE,
  BINO_CLOSE_SKILL_UNKNOWN_NOTICE,
  BINO_BATCH_UNKNOWN_NOTICE,
  BINO_PENDING_NOTICE,
  BINO_PROPOSAL_OFFLINE_NOTICE,
  BINO_PROPOSAL_UNKNOWN_NOTICE,
  BINO_SKILL_OFFLINE_NOTICE,
  BINO_SKILL_UNKNOWN_NOTICE,
  BinoChatError,
  binoImagePayloadFromDataUrl,
  callBinoAudio,
  callBinoVoice,
  callBinoChatWithProposal,
  callBinoImage,
  compressBinoImage,
  cancelBinoProposal,
  confirmBinoBatch,
  confirmBinoProposal,
  confirmBinoSkill,
  clearAllBinoConversations,
  createBinoConversation,
  deleteBinoConversation,
  displayBinoTitle,
  drawBinoSuggestions,
  filterBinoConversations,
  formatBinoListDate,
  isBinoEmptyGreetingChat,
  getBinoGreeting,
  hasUsedBinoBefore,
  historyForBino,
  isDefinitiveBinoProposalError,
  isUncertainBinoProposalError,
  listBinoConversations,
  listPendingBinoMessages,
  mapBinoChatError,
  markBinoAsUsed,
  markPendingBinoMessageManualOnly,
  calculateBinoBatchTotals,
  parseBinoBatchValueText,
  editBinoBatchItem,
  primeBinoPxBeep,
  queueBinoMessageForChat,
  removePendingBinoMessage,
  renameBinoConversation,
  saveBinoConversations,
  titleFromMessage,
  undoBinoBatch,
  undoBinoRecord,
  undoBinoSkill,
  type BinoAudioPayload,
  type BinoBatchProposal,
  type BinoChatMessage,
  type BinoProposal,
  type BinoCompressedImage,
  type BinoImagePayload,
  type BinoConversation,
  type BinoBatchItemDraft,
  type BinoSkillProposal,
  type BinoSuggestion,
  type BinoTripSummary,
} from "@/lib/binoChat";
import type { BinoSituation } from "@/lib/binoAnimations";
import { BinoAvatar } from "@/components/BinoAvatar";
import { BinoImageViewer } from "@/components/BinoImageViewer";
import { useReducedMotion } from "@/lib/useReducedMotion";
import { stripBinoMarkdown } from "@/lib/binoMarkdown";
import { copyText } from "@/lib/nativeBridge";
import { formatCurrency, formatNumber } from "@/lib/calculations";
import {
  binoScreenContext,
  classifyGesture,
  shouldEnterDragMode,
  swipeDirection,
  HOLD_TO_DRAG_MS,
} from "@/lib/binoGestures";
import { BinoMessage } from "@/components/BinoMessage";
import { aquecerVozBino, nextBinoVozEspera } from "@/lib/binoVozEspera";
import {
  reduceBinoSurface,
  swipeFollow,
  type BinoSurfaceEvent,
  type BinoSurfaceMode,
} from "@/lib/binoInteraction";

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

// Erro que já veio traduzido da biblioteca (BinoChatError) não é
// traduzido de novo: traduzir a frase pronta apagava o motivo real
// (ex. "Não ouvi fala nesse áudio" virava o erro genérico).
const QUEUE_FULL_NOTICE =
  "Sem espaço neste celular para guardar essa pergunta. Tenta de novo quando tiver sinal.";

// Aviso quando minha voz não veio na resposta a áudio: limite de
// uso tem texto próprio, sem culpar o sinal nem mandar tocar de
// novo à toa. Vale na conversa cheia e na miniatura.
function voiceFallbackNotice(message: BinoChatMessage): string {
  return message.voiceFallbackReasonCode === "voz_limite"
    ? "Minha voz bateu no limite de uso agora — lê aqui no texto. Quando liberar, eu volto a falar."
    : "Minha voz não carregou com esse sinal — lê aqui no texto e toca em Ouvir que eu tento de novo.";
}

function friendlyBinoError(error_: unknown): string {
  if (error_ instanceof BinoChatError) return error_.message;
  return error_ instanceof Error
    ? mapBinoChatError(undefined, error_.message)
    : mapBinoChatError();
}

// Erro terminal do áudio: reenviar os mesmos bytes não resolve
// (configuração, sem fala, inválido, longo ou formato). Não oferece
// "Tentar de novo" do mesmo arquivo e, na fila offline, o item sai
// para não travar as perguntas seguintes a cada reconexão.
const TERMINAL_AUDIO_CODES = new Set([
  "audio_configuracao",
  "audio_sem_fala",
  "audio_invalido",
  "audio_muito_longo",
  "audio_formato_nao_suportado",
  "audio_so_no_chat",
]);

function isDailyLimitError(error_: unknown): boolean {
  return (
    error_ instanceof BinoChatError && error_.reasonCode === "limite_diario"
  );
}

function isTerminalAudioError(error_: unknown): boolean {
  return (
    error_ instanceof BinoChatError &&
    TERMINAL_AUDIO_CODES.has(error_.reasonCode ?? "")
  );
}

// Idem para foto: reenviar a mesma foto não resolve formato
// inválido/grande demais/configuração. Indisponível e limite
// diário NÃO são terminais: ganham "Tentar de novo" com a foto.
const TERMINAL_IMAGE_CODES = new Set([
  "imagem_configuracao",
  "imagem_invalida",
  "imagem_muito_grande",
  "imagem_formato_nao_suportado",
  "imagem_so_no_chat",
]);

function isTerminalImageError(error_: unknown): boolean {
  return (
    error_ instanceof BinoChatError &&
    TERMINAL_IMAGE_CODES.has(error_.reasonCode ?? "")
  );
}

function isTerminalAttachmentError(error_: unknown): boolean {
  return isTerminalAudioError(error_) || isTerminalImageError(error_);
}

const OFFLINE_OPTIONS = [
  { name: "Leve", model: "Gemma 3 1B", size: "0,62 GB", hint: "Celular mais fraco" },
  { name: "Equilibrada", model: "Qwen3.5-2B", size: "1,27 GB", hint: "Recomendada para a maioria" },
  { name: "Forte", model: "Qwen3.5-4B", size: "2,71 GB", hint: "Só para celular forte" },
];

// Áudio gravado: no máximo 60 segundos por vez, e só vira data: (que
// sobrevive ao fechar o app) se for bem curto — 100 KB de áudio viram
// ~133 KB em base64, e todas as conversas ficam numa única chave do
// celular (limite ~5 MB): com o limite antigo de 800 KB, uns 4 áudios
// já estouravam a cota e o histórico parava de salvar sem avisar.
// Áudio maior que isso fica só nesta sessão, e se o celular não tiver
// espaço o save descarta o áudio e avisa (ver saveBinoConversations).
const MAX_AUDIO_SECONDS = 60;
const MAX_AUDIO_DATA_URL_BYTES = 100_000;

function formatMemoryDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatAudioTime(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/**
 * Player de áudio da bolha, nosso: tocar/pausar, progresso e
 * duração. O <audio controls> nativo trazia menu genérico de
 * player (Baixar, Velocidade…) que não tem nada a ver com o app.
 */
// Uma voz por vez: começar a ouvir outra resposta (ou o player)
// interrompe a que tá tocando, igual rádio: um de cada vez.
let stopActiveBinoVoice: (() => void) | null = null;
function claimBinoVoice(stop: () => void) {
  if (stopActiveBinoVoice && stopActiveBinoVoice !== stop) {
    stopActiveBinoVoice();
  }
  stopActiveBinoVoice = stop;
}
function releaseBinoVoice(stop: () => void) {
  if (stopActiveBinoVoice === stop) stopActiveBinoVoice = null;
}

export function BinoAudioBubble({
  src,
  durationSeconds,
  transcript,
  voiceLabel,
  onPlayingChange,
}: {
  src: string;
  durationSeconds: number;
  transcript: string;
  /** "Minha voz" na resposta falada; sem rótulo no áudio do usuário. */
  voiceLabel?: string;
  onPlayingChange?: (playing: boolean) => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [realDuration, setRealDuration] = useState(durationSeconds);
  const shownDuration =
    Number.isFinite(realDuration) && realDuration > 0
      ? Math.round(realDuration)
      : durationSeconds;
  const playingRef = useRef(false);
  const stopSelfRef = useRef(() => audioRef.current?.pause());
  useEffect(
    () => () => {
      // Desmontou tocando: avisa pra o contador do cabeçalho não travar.
      releaseBinoVoice(stopSelfRef.current);
      if (playingRef.current) onPlayingChange?.(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  return (
    <span className="block min-w-[220px]">
      <audio
        ref={audioRef}
        preload="metadata"
        src={src}
        data-testid="bino-chat-audio"
        onLoadedMetadata={(event) => {
          const d = event.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setRealDuration(d);
        }}
        onTimeUpdate={(event) => {
          const el = event.currentTarget;
          if (el.duration > 0) setProgress(el.currentTime / el.duration);
        }}
        onPlay={() => {
          setPlaying(true);
          playingRef.current = true;
          onPlayingChange?.(true);
        }}
        onPause={() => {
          setPlaying(false);
          if (playingRef.current) {
            playingRef.current = false;
            onPlayingChange?.(false);
          }
        }}
        onEnded={() => {
          setPlaying(false);
          if (playingRef.current) {
            playingRef.current = false;
            onPlayingChange?.(false);
          }
          setProgress(0);
        }}
      />
      <span className="flex items-center gap-2.5">
        <button
          type="button"
          aria-label={playing ? "Pausar o áudio" : "Ouvir o áudio"}
          onClick={() => {
            const el = audioRef.current;
            if (!el) return;
            if (el.paused) {
              claimBinoVoice(stopSelfRef.current);
              void el.play().catch(() => undefined);
            } else el.pause();
          }}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lime-400 text-black transition hover:bg-lime-300 active:scale-95"
        >
          <FontAwesomeIcon icon={playing ? iconPause : iconPlay} className="h-4 w-4" />
        </button>
        <span className="min-w-0 flex-1">
          <span
            role="progressbar"
            aria-label="Progresso do áudio"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            className="block h-1.5 overflow-hidden rounded-full bg-foreground/15"
          >
            <span
              className="block h-full rounded-full bg-lime-500 transition-[width] duration-150 dark:bg-lime-400"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </span>
          <span className="mt-1 block text-[11px] font-semibold tabular-nums text-muted-foreground">
            {voiceLabel ? `${voiceLabel} • ` : "Áudio • "}
            {formatAudioTime(shownDuration)}
          </span>
        </span>
      </span>
      <span
        aria-live="polite"
        className={
          transcript && transcript !== "[Áudio]"
            ? "mt-1.5 block whitespace-pre-wrap break-words"
            : "sr-only"
        }
      >
        {transcript && transcript !== "[Áudio]" ? transcript : ""}
      </span>
    </span>
  );
}

/**
 * Barra de gravação (Daniel, 2026-12-19): padrão dos apps de
 * conversa, bater o olho e saber — ponto vermelho, tempo, onda
 * real, cancelar e enviar redondos, dica do deslizar dentro da
 * barra. Mesmo desenho no claro e no escuro, no chat cheio e na
 * miniatura; só muda a largura e os tokens de cor do tema.
 */
function BinoRecordingBar({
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


/** Diâmetro do medalhão (px): um número só pros clamps de viewport
 * e pro posicionamento, pra nunca dessincronizar do botão. */
const MEDALLION_SIZE = 70;

/** Situação do palco único (cabeçalho): prioridade do momento. */
function headerSituation(state: {
  recording: boolean;
  speaking?: boolean;
  sending: boolean;
  thinkingLong: boolean;
  typing?: boolean;
  error?: boolean;
  reaction?: BinoSituation | null;
  online: boolean;
}): BinoSituation {
  if (state.recording) return "ouvindo";
  if (state.speaking) return "falando";
  if (state.sending) return state.thinkingLong ? "confuso" : "pensando";
  if (state.typing) return "digitando";
  if (state.error) return "erro";
  if (state.reaction) return state.reaction;
  return state.online ? "repouso" : "sem-sinal";
}

/**
 * Indicador do Bino respondendo, com duas fases bem diferentes:
 * - "Pensando…": a pergunta foi, a resposta ainda não voltou. O avatar
 *   pulsa devagar e os pontinhos balançam devagar. Se demorar mais de
 *   6 segundos, o texto muda e avisa que está tentando por outro caminho
 *   (é a troca de provedor do fallback).
 * - "Digitando…": a resposta já chegou e está aparecendo letra por letra
 *   na bolha. O avatar balança e os pontinhos são rápidos.
 * O indicador nunca bloqueia nada: fica fora da lista de mensagens e o
 * campo de pergunta continua livre para digitar.
 */
function BinoStatusIndicator({
  phase,
}: {
  phase: "thinking" | "thinking-long" | "typing";
}) {
  const isTyping = phase === "typing";
  const label =
    phase === "typing"
      ? "Digitando…"
      : phase === "thinking-long"
        ? "Pensando… tá demorando — tentando por outro caminho"
        : "Pensando…";
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex items-center gap-2 py-2">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        <span className="flex items-center gap-1" aria-hidden="true">
          {[0, 1, 2].map((dot) => (
            <span
              key={dot}
              className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary"
              style={{ animationDelay: `${dot * (isTyping ? 0.12 : 0.25)}s` }}
            />
          ))}
        </span>
      </span>
    </div>
  );
}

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
  const [speaking, setSpeakingState] = useState(false);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const voiceAbortRef = useRef<AbortController | null>(null);
  // Áudio de espera ("peraí, tô na escuta") na minha voz, tocando
  // enquanto a voz de verdade carrega no sinal fraco.
  const waitingAudioRef = useRef<HTMLAudioElement | null>(null);
  const waitingTimerRef = useRef<number | null>(null);
  const speakingRef = useRef(false);
  const setSpeaking = (value: boolean) => {
    if (speakingRef.current === value) return;
    speakingRef.current = value;
    setSpeakingState(value);
    onSpeakingChange?.(value);
  };
  const stopSpeaking = () => {
    voiceAbortRef.current?.abort();
    voiceAbortRef.current = null;
    if (waitingTimerRef.current !== null) {
      window.clearTimeout(waitingTimerRef.current);
      waitingTimerRef.current = null;
    }
    if (waitingAudioRef.current) {
      waitingAudioRef.current.pause();
      waitingAudioRef.current = null;
    }
    if (voiceAudioRef.current) {
      voiceAudioRef.current.pause();
      voiceAudioRef.current = null;
    }
    setVoiceLoading(false);
    setSpeaking(false);
  };
  const stopSelfRef = useRef(() => {});
  stopSelfRef.current = stopSpeaking;
  // Identidade estável: claim/release comparam a função registrada;
  // se ela mudasse a cada render, o release do desmontar nunca
  // casaria e outra voz chamaria o parar de um componente que saiu.
  const stopSelf = useCallback(() => stopSelfRef.current(), []);
  useEffect(
    () => () => {
      voiceAbortRef.current?.abort();
      if (waitingTimerRef.current !== null) {
        window.clearTimeout(waitingTimerRef.current);
      }
      waitingAudioRef.current?.pause();
      waitingAudioRef.current = null;
      // Limpa a referência antes de pausar: a rejeição do play()
      // pendente vira cancelamento, não fallback depois de sair.
      const audio = voiceAudioRef.current;
      voiceAudioRef.current = null;
      audio?.pause();
      releaseBinoVoice(stopSelf);
      if (speakingRef.current) onSpeakingChange?.(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  // Minha voz não carregou: aviso honesto e o texto continua na
  // tela. Voz genérica do celular NUNCA fala no meu lugar — com
  // sinal fraco ela entrava e quebrava a experiência (Daniel,
  // 2026-12-16). Tocar de novo tenta outra vez, com cache e retry.
  const voiceFailed = (error_?: unknown) => {
    setSpeaking(false);
    // Limite da voz não é sinal: avisa o motivo real e não manda
    // tocar de novo à toa (o servidor já tentou o modelo reserva).
    if (
      error_ instanceof BinoChatError &&
      error_.reasonCode === "voz_limite"
    ) {
      setVoiceNotice(
        "Minha voz bateu no limite de uso agora. Lê aqui no texto — quando liberar, eu volto a falar.",
      );
      return;
    }
    if (
      error_ instanceof BinoChatError &&
      error_.reasonCode === "limite_voz"
    ) {
      setVoiceNotice("Já falei bastante hoje. Amanhã eu volto a falar.");
      return;
    }
    setVoiceNotice(
      "Minha voz não carregou com esse sinal. Lê aqui no texto e toca de novo que eu tento outra vez.",
    );
  };
  // Fila de reprodução com dono único: um áudio por vez, nunca
  // sobreposição. O texto de espera aparece na hora do clique; a
  // frase falada de espera só entra se a voz demorar ~1s — voz
  // rápida não precisa de "peraí" falado. Quando a voz de verdade
  // chega, ela corta a espera na hora e toca: esperar a frase
  // inteira (ou fade) atrasaria a resposta que ele pediu.
  const WAITING_VOICE_DELAY_MS = 1000;
  const playWaitingVoice = () => {
    primeBinoPxBeep();
    waitingTimerRef.current = window.setTimeout(() => {
      waitingTimerRef.current = null;
      try {
        const waiting = new Audio(nextBinoVozEspera());
        waitingAudioRef.current = waiting;
        void waiting.play().catch(() => undefined);
      } catch {
        // Espera é enfeite: se não tocar, o carregamento segue igual.
      }
    }, WAITING_VOICE_DELAY_MS);
  };
  const stopWaitingVoice = (): void => {
    if (waitingTimerRef.current !== null) {
      window.clearTimeout(waitingTimerRef.current);
      waitingTimerRef.current = null;
    }
    const waiting = waitingAudioRef.current;
    waitingAudioRef.current = null;
    waiting?.pause();
  };
  // Ouvir: minha voz de verdade (Gemini). Já tenho o áudio guardado
  // nesta sessão? Toca ele. Carregando: espera na minha voz. Sem
  // sinal ou voz falhou: aviso honesto, nunca voz estranha.
  const toggleSpeak = async () => {
    if (speaking || voiceLoading) {
      stopSpeaking();
      return;
    }
    setVoiceNotice(null);
    claimBinoVoice(stopSelf);
    if (message.voiceAudioUrl) {
      const audio = new Audio(message.voiceAudioUrl);
      voiceAudioRef.current = audio;
      audio.onended = () => setSpeaking(false);
      audio.onerror = () => {
        if (voiceAudioRef.current !== audio) return;
        setSpeaking(false);
        voiceFailed();
      };
      setSpeaking(true);
      try {
        await audio.play();
      } catch {
        // Parar/desmontar rejeita o play(): cancelamento não é falha,
        // não avisa erro depois que ele mandou parar.
        if (voiceAudioRef.current !== audio) return;
        setSpeaking(false);
        voiceFailed();
      }
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      voiceFailed();
      return;
    }
    const controller = new AbortController();
    voiceAbortRef.current = controller;
    setVoiceLoading(true);
    playWaitingVoice();
    let audio: HTMLAudioElement | null = null;
    try {
      const voice = await callBinoVoice(
        stripBinoMarkdown(message.text),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      stopWaitingVoice();
      if (controller.signal.aborted) return;
      audio = new Audio(voice.dataUrl);
      voiceAudioRef.current = audio;
      audio.onended = () => setSpeaking(false);
      audio.onerror = () => {
        if (voiceAudioRef.current !== audio) return;
        setSpeaking(false);
        voiceFailed();
      };
      setSpeaking(true);
      setVoiceLoading(false);
      await audio.play();
    } catch (error_) {
      // Parar/desmontar durante o play() rejeita a promessa e limpa a
      // referência: cancelamento não é falha, não avisa erro depois
      // que ele mandou parar (mesma guarda do áudio já guardado).
      if (audio && voiceAudioRef.current !== audio) return;
      if (!controller.signal.aborted) {
        stopWaitingVoice();
        voiceFailed(error_);
      }
    } finally {
      // Só limpa se ainda é esta geração: parar e ouvir de novo rápido
      // não pode apagar o "gerando" da geração nova.
      if (voiceAbortRef.current === controller) {
        voiceAbortRef.current = null;
        setVoiceLoading(false);
      }
    }
  };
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


// Botões dos cartões do chat: confirmar em limão (ação principal),
// cancelar discreto. Mesmo padrão no lançamento e na habilidade.
const BINO_CARD_PRIMARY_BUTTON =
  "flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-black text-primary-foreground shadow-sm transition-all duration-150 hover:brightness-105 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:pointer-events-none disabled:opacity-60";
const BINO_CARD_GHOST_BUTTON =
  "flex min-h-12 items-center justify-center rounded-full border border-border px-5 text-sm font-bold text-foreground transition-all duration-150 hover:bg-foreground/[0.06] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:pointer-events-none disabled:opacity-50";
const BINO_CARD_UNDO_BUTTON =
  "flex min-h-11 shrink-0 items-center gap-2 rounded-full px-3 text-sm font-bold text-muted-foreground transition-all duration-150 hover:bg-foreground/[0.06] hover:text-foreground active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-50";

const BINO_PROPOSAL_COPY = {
  despesa: { title: "Lançar despesa", icon: iconReceipt, sign: "−" },
  abastecimento: { title: "Lançar abastecimento", icon: iconFuel, sign: "−" },
  frete: { title: "Lançar frete", icon: iconRoute, sign: "+" },
} as const;

function formatProposalDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Cartão de confirmação do lançamento que eu montei a partir da
 * conversa. Nada entra no app sem o toque em "Confirmar": o cartão
 * mostra o valor grande e tabular, os detalhes em linhas com
 * divisória fina (sem caixinha dentro de caixinha) e os dois
 * caminhos — confirmar em limão, cancelar discreto. Depois de
 * lançado, vira um recibo quieto com "Desfazer"; cancelado e
 * desfeito esmaecem sem sumir, para a conversa continuar contando
 * a história certa. O mesmo cartão serve o chat cheio e a
 * miniatura, sem quebrar gesto nem ações da resposta.
 */
export function BinoProposalCard({
  message,
  undoing = false,
  onConfirm,
  onCancel,
  onUndo,
}: {
  message: BinoChatMessage;
  /** Desfazer em andamento (o estado "salvo" continua na tela). */
  undoing?: boolean;
  onConfirm: (fullTank?: boolean, kmCurrent?: number) => void;
  onCancel: () => void;
  onUndo: () => void;
}) {
  const proposal = message.proposal;
  // Tanque cheio/parcial: vem marcado quando ele já disse (coleta,
  // legenda ou notinha) e dá pra trocar no cartão; sem marcação
  // (cartão antigo), só confirma depois de escolher — a média só
  // fecha entre tanques cheios, então nunca assumo um lado.
  const [fullTankChoice, setFullTankChoice] = useState<boolean | undefined>(
    proposal?.fullTank,
  );
  useEffect(() => {
    setFullTankChoice(proposal?.fullTank);
    // Só troca de cartão reseta a escolha; trocar no cartão não.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposal?.idempotencyKey]);
  const [kmText, setKmText] = useState(
    proposal?.kmCurrent ? String(proposal.kmCurrent) : "",
  );
  useEffect(() => {
    setKmText(proposal?.kmCurrent ? String(proposal.kmCurrent) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposal?.idempotencyKey]);
  if (!proposal) return null;
  const status = message.proposalStatus ?? "pendente";
  const copy = BINO_PROPOSAL_COPY[proposal.kind];
  const valueLabel = `${copy.sign} ${formatCurrency(proposal.value)}`;
  const faded =
    status === "cancelado" || status === "desfeito" || status === "recusado";
  // Confirmação enviada sem resposta: pode ter lançado. Sem
  // Cancelar (cancelar afirmaria "não lancei nada"); só tentar de
  // novo, que a idempotência torna seguro.
  const uncertain = status === "erro" && message.proposalUncertain === true;
  const needsTankChoice =
    proposal?.kind === "abastecimento" && fullTankChoice === undefined;
  const kmValue = Number(kmText.replace(/\D/g, ""));
  const needsKm =
    proposal?.kind === "abastecimento" &&
    !(kmValue > 0 && kmValue <= 9_999_999);

  const details: Array<{ label: string; value: string }> = [];
  if (proposal.kind === "frete") {
    if (proposal.origin || proposal.destination) {
      details.push({
        label: "Rota",
        value: [proposal.origin, proposal.destination]
          .filter(Boolean)
          .join(" → "),
      });
    }
  }
  if (proposal.kind === "abastecimento") {
    if (proposal.station) {
      details.push({ label: "Posto", value: proposal.station });
    }
    if (proposal.liters !== undefined) {
      details.push({
        label: "Litros",
        value: `${formatNumber(proposal.liters)} L · ${formatCurrency(proposal.value / proposal.liters)}/L`,
      });
    }
    if (proposal.kmCurrent !== undefined && status !== "pendente" && status !== "erro") {
      details.push({
        label: "Km do painel",
        value: proposal.kmCurrent.toLocaleString("pt-BR"),
      });
    }
    if (
      proposal.fullTank !== undefined &&
      status !== "pendente" &&
      status !== "erro"
    ) {
      details.push({
        label: "Tanque",
        value: proposal.fullTank ? "Cheio" : "Parcial",
      });
    }
  }
  if (proposal.kind === "despesa" && proposal.categoryLabel) {
    details.push({ label: "Categoria", value: proposal.categoryLabel });
  }
  if (proposal.description) {
    details.push({ label: "Descrição", value: proposal.description });
  }
  details.push({ label: "Data", value: formatProposalDate(proposal.date) });
  details.push({ label: "Viagem", value: proposal.tripLabel });

  const primaryButton = BINO_CARD_PRIMARY_BUTTON;
  const ghostButton = BINO_CARD_GHOST_BUTTON;

  return (
    <div
      data-testid="bino-proposal-card"
      role="group"
      aria-label={`${copy.title} de ${formatCurrency(proposal.value)} na viagem ${proposal.tripLabel}`}
      className={`mt-2 w-full min-w-0 rounded-[20px] border border-border bg-card p-4 shadow-sm transition-opacity duration-200 ${faded ? "opacity-60" : ""}`}
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary-text"
        >
          <FontAwesomeIcon icon={copy.icon} className="h-[18px] w-[18px]" />
        </span>
        <p className="min-w-0 flex-1 text-sm font-black leading-tight text-foreground">
          {copy.title}
          <span className="block truncate text-xs font-semibold text-muted-foreground">
            {status === "salvo"
              ? "Já entrou na viagem"
              : status === "cancelado"
                ? "Não lancei nada"
                : status === "desfeito"
                  ? "Tirei da viagem"
                  : status === "recusado"
                    ? "Não lancei nada"
                    : uncertain
                      ? "Não sei se lançou"
                      : "Confere antes de eu lançar"}
          </span>
        </p>
      </div>

      <p
        data-testid="bino-proposal-value"
        className={`mt-3 text-[28px] font-black leading-none tabular-nums tracking-tight ${
          proposal.kind === "frete" ? "text-primary-text" : "text-foreground"
        }`}
      >
        {valueLabel}
      </p>

      <dl className="mt-3">
        {details.map((detail) => (
          <div
            key={detail.label}
            className="flex items-baseline justify-between gap-4 border-t border-border/60 py-2 first:border-t-0 first:pt-0"
          >
            <dt className="min-w-0 flex-1 text-xs font-semibold text-muted-foreground">
              {detail.label}
            </dt>
            <dd className="min-w-0 break-words text-right text-sm font-bold tabular-nums text-foreground">
              {detail.value}
            </dd>
          </div>
        ))}
      </dl>

      {proposal.kind === "abastecimento" &&
        (status === "pendente" || status === "erro" || status === "salvando") && (
          <div className="mt-3 border-t border-border/60 pt-3">
            <p className="text-sm font-bold text-foreground">
              Foi tanque cheio?
            </p>
            <p className="text-xs font-semibold text-muted-foreground">
              Isso decide se a média fecha.
            </p>
            <div
              className="mt-2 grid grid-cols-2 gap-2"
              role="group"
              aria-label="Foi tanque cheio ou parcial?"
            >
              {(
                [
                  { value: true, label: "Tanque cheio" },
                  { value: false, label: "Parcial" },
                ] as const
              ).map((option) => {
                const selected = fullTankChoice === option.value;
                return (
                  <button
                    key={option.label}
                    type="button"
                    data-testid={
                      option.value
                        ? "bino-proposal-tank-full"
                        : "bino-proposal-tank-partial"
                    }
                    aria-pressed={selected}
                    disabled={status === "salvando" || uncertain}
                    onClick={() => setFullTankChoice(option.value)}
                    className={`flex min-h-11 items-center justify-center rounded-full border px-3 text-sm font-bold transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-50 ${
                      selected
                        ? "border-primary bg-primary/15 text-foreground"
                        : "border-border text-muted-foreground hover:bg-foreground/[0.06]"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            <label className="mt-3 block text-sm font-bold text-foreground">
              Km do painel
              <input
                data-testid="bino-proposal-km"
                inputMode="numeric"
                value={kmText}
                disabled={status === "salvando" || uncertain}
                onChange={(event) =>
                  setKmText(event.target.value.replace(/\D/g, "").slice(0, 7))
                }
                placeholder="Ex.: 123456"
                className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-bold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
              />
            </label>
          </div>
        )}

      {(status === "erro" || status === "salvo" || status === "recusado") && message.proposalError && (
        <p
          role="alert"
          data-testid="bino-proposal-error"
          className="mt-3 flex items-start gap-2 text-sm font-semibold leading-snug text-foreground"
        >
          <FontAwesomeIcon
            icon={iconAlertTriangle}
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-500"
            aria-hidden="true"
          />
          <span>{message.proposalError}</span>
        </p>
      )}
      {(status === "pendente" || status === "salvando" || status === "erro") && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            data-testid="bino-proposal-confirm"
            aria-label={
              status === "erro"
                ? `Tentar de novo lançar ${formatCurrency(proposal.value)}`
                : `Confirmar lançamento de ${formatCurrency(proposal.value)}`
            }
            disabled={status === "salvando" || needsTankChoice || needsKm}
            onClick={() => onConfirm(fullTankChoice, kmValue)}
            className={primaryButton}
          >
            {status === "salvando" ? (
              <>
                <FontAwesomeIcon
                  icon={iconLoader2}
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
                Lançando…
              </>
            ) : status === "erro" ? (
              "Tentar de novo"
            ) : (
              <>
                <FontAwesomeIcon icon={iconCheck} className="h-4 w-4" aria-hidden="true" />
                Confirmar
              </>
            )}
          </button>
          {!uncertain && (
            <button
              type="button"
              data-testid="bino-proposal-cancel"
              aria-label="Cancelar lançamento"
              disabled={status === "salvando"}
              onClick={onCancel}
              className={ghostButton}
            >
              Cancelar
            </button>
          )}
        </div>
      )}

      {status === "salvo" && (
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
          <p
            role="status"
            className="mr-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-bold text-primary-text"
          >
            <FontAwesomeIcon icon={iconCircleCheck} className="h-4 w-4 shrink-0" aria-hidden="true" />
            Tá lançado
          </p>
          <button
            type="button"
            data-testid="bino-proposal-undo"
            aria-label="Desfazer lançamento"
            disabled={undoing || !message.savedRecord}
            onClick={onUndo}
            className={BINO_CARD_UNDO_BUTTON}
          >
            {undoing ? (
              <>
                <FontAwesomeIcon
                  icon={iconLoader2}
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
                Desfazendo…
              </>
            ) : (
              "Desfazer"
            )}
          </button>
        </div>
      )}

      {status === "cancelado" && (
        <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
          <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
          Cancelado
        </p>
      )}
      {status === "desfeito" && (
        <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
          <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
          Desfeito
        </p>
      )}
      {status === "recusado" && (
        <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
          <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
          Não lançado
        </p>
      )}
    </div>
  );
}

const BINO_BATCH_KIND_LABEL = {
  despesa: "Despesa",
  abastecimento: "Abastecimento",
  frete: "Frete",
} as const;

function formatBatchValueText(value: number): string {
  return value.toFixed(2).replace(".", ",");
}

function batchDraftsFrom(batch: BinoBatchProposal): BinoBatchItemDraft[] {
  return batch.items.map((item) => ({
    valueText: formatBatchValueText(item.value),
    fullTank: item.fullTank,
    kmText: item.kmCurrent ? String(item.kmCurrent) : "",
  }));
}

/**
 * Cartão de confirmação do lote que eu montei a partir da
 * conversa: 2 a 5 lançamentos da mesma viagem, numerados, com
 * total de saídas, total de fretes e líquido bem claros. Antes de
 * confirmar dá para corrigir o valor de cada item (e, no
 * abastecimento, tanque cheio/parcial e km do painel) sem mexer
 * nos demais — o que confirma é exatamente o estado exibido, com
 * a `version` uma acima quando algo mudou. Mesmo ciclo do cartão
 * único: nada entra sem o toque em "Confirmar", resultado
 * desconhecido não oferece Cancelar, e depois de lançado vira
 * recibo quieto com "Desfazer" do lote inteiro. Serve o chat
 * cheio e a miniatura.
 */
export function BinoBatchProposalCard({
  message,
  undoing = false,
  onConfirm,
  onCancel,
  onUndo,
  onDraftsChange,
}: {
  message: BinoChatMessage;
  /** Desfazer em andamento (o estado "salvo" continua na tela). */
  undoing?: boolean;
  onConfirm: (batchProposal: BinoBatchProposal) => void;
  onCancel: () => void;
  onUndo: () => void;
  onDraftsChange?: (drafts: BinoBatchItemDraft[]) => void;
}) {
  const batch = message.batchProposal;
  const usableDrafts = batch &&
      (message.batchDraftsKey === undefined ||
        message.batchDraftsKey === batch.idempotencyKey) &&
      message.batchDrafts?.length === batch.items.length
    ? message.batchDrafts
    : undefined;
  const [drafts, setDrafts] = useState<BinoBatchItemDraft[]>(() =>
    usableDrafts ?? (batch ? batchDraftsFrom(batch) : [])
  );
  useEffect(() => {
    if (batch) {
      setDrafts(usableDrafts ?? batchDraftsFrom(batch));
    }
    // Só troca de lote reseta a edição; confirmar o lote editado
    // (version nova, mesma chave) não apaga o que está na tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch?.idempotencyKey]);
  if (!batch) return null;
  const status = message.proposalStatus ?? "pendente";
  const faded =
    status === "cancelado" || status === "desfeito" || status === "recusado";
  // Confirmação enviada sem resposta: pode ter lançado tudo. Sem
  // Cancelar e sem editar (o lote que chegou pode ser este); só
  // tentar de novo com o mesmo lote, que a idempotência protege.
  const uncertain = status === "erro" && message.proposalUncertain === true;
  const editable =
    (status === "pendente" || status === "erro" || status === "salvando") &&
    !uncertain;
  const inputsDisabled = status === "salvando" || uncertain;

  const itemStates = batch.items.map((item, index) => {
    const draft = drafts[index] ?? {
      valueText: formatBatchValueText(item.value),
      fullTank: item.fullTank,
      kmText: item.kmCurrent ? String(item.kmCurrent) : "",
    };
    const parsedValue = parseBinoBatchValueText(draft.valueText);
    const kmValue = Number(draft.kmText.replace(/\D/g, ""));
    const kmValid = kmValue > 0 && kmValue <= 9_999_999;
    const invalid =
      editable &&
      (parsedValue === undefined ||
        (item.kind === "abastecimento" &&
          (draft.fullTank === undefined || !kmValid)));
    return { item, draft, parsedValue, kmValue, kmValid, invalid };
  });
  const hasInvalid = itemStates.some((state) => state.invalid);

  // Totais do estado exibido: editando, somam os valores
  // digitados; valor torto no meio da edição mostra "—" em vez
  // de um total errado com cara de certo.
  const totalsValid = itemStates.every(
    (state) => !editable || state.parsedValue !== undefined,
  );
  const { expensesTotal, freightsTotal, netTotal } =
    calculateBinoBatchTotals(
      itemStates.map((state) => ({
        kind: state.item.kind,
        value: editable ? state.parsedValue : state.item.value,
      })),
    );
  const patchDraft = (index: number, patch: Partial<BinoBatchItemDraft>) => {
    const next = drafts.map((draft, i) =>
      i === index ? { ...draft, ...patch } : draft,
    );
    setDrafts(next);
    onDraftsChange?.(next);
  };

  const confirmEditedBatch = () => {
    if (hasInvalid) return;
    let edited = batch;
    let changed = false;
    for (const state of itemStates) {
      const { item, draft, parsedValue, kmValue } = state;
      if (parsedValue === undefined) return;
      const patch: {
        value?: number;
        fullTank?: boolean;
        kmCurrent?: number;
      } = {};
      if (Math.round(parsedValue * 100) !== Math.round(item.value * 100)) {
        patch.value = parsedValue;
      }
      if (item.kind === "abastecimento") {
        if (draft.fullTank !== item.fullTank) patch.fullTank = draft.fullTank;
        if (kmValue !== item.kmCurrent) patch.kmCurrent = kmValue;
      }
      if (Object.keys(patch).length === 0) continue;
      const next = editBinoBatchItem(edited, item.idempotencyKey, patch);
      if (!next) return;
      edited = next;
      changed = true;
    }
    // A version sobe uma vez só, mesmo editando vários itens: o
    // lote confirmado é o exibido, nem um centavo a mais.
    onConfirm(changed ? { ...edited, version: batch.version + 1 } : batch);
  };

  return (
    <div
      data-testid="bino-batch-card"
      role="group"
      aria-label={`Lançar ${batch.items.length} itens em lote na viagem ${batch.tripLabel}`}
      className={`mt-2 w-full min-w-0 rounded-[20px] border border-border bg-card p-4 shadow-sm transition-opacity duration-200 ${faded ? "opacity-60" : ""}`}
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary-text"
        >
          <FontAwesomeIcon icon={iconReceipt} className="h-[18px] w-[18px]" />
        </span>
        <p className="min-w-0 flex-1 text-sm font-black leading-tight text-foreground">
          Lançar em lote ({batch.items.length} itens)
          <span className="block truncate text-xs font-semibold text-muted-foreground">
            {status === "salvo"
              ? "Já entraram na viagem"
              : status === "cancelado" || status === "recusado"
                ? "Não lancei nada"
                : status === "desfeito"
                  ? "Tirei da viagem"
                  : uncertain
                    ? "Não sei se lançou"
                    : "Confere antes de eu lançar"}
          </span>
        </p>
      </div>

      <p
        data-testid="bino-batch-trip"
        className="mt-3 break-words text-sm font-bold text-foreground"
      >
        <span className="text-xs font-semibold text-muted-foreground">
          Viagem{" "}
        </span>
        {batch.tripLabel}
      </p>

      <ol className="mt-1">
        {itemStates.map(({ item, draft, parsedValue, kmValid, invalid }, index) => {
          const number = index + 1;
          const copy = BINO_PROPOSAL_COPY[item.kind];
          const detailParts: string[] = [];
          if (item.kind === "despesa" && item.categoryLabel) {
            detailParts.push(item.categoryLabel);
          }
          if (item.kind === "abastecimento") {
            if (item.station) detailParts.push(item.station);
            if (item.liters !== undefined) {
              const displayedValue = editable ? parsedValue : item.value;
              detailParts.push(
                displayedValue !== undefined
                  ? `${formatNumber(item.liters)} L · ${formatCurrency(displayedValue / item.liters)}/L`
                  : `${formatNumber(item.liters)} L`,
              );
            }
            if (!editable && item.fullTank !== undefined) {
              detailParts.push(item.fullTank ? "Tanque cheio" : "Parcial");
            }
            if (!editable && item.kmCurrent !== undefined) {
              detailParts.push(`Km ${item.kmCurrent.toLocaleString("pt-BR")}`);
            }
          }
          if (item.kind === "frete" && (item.origin || item.destination)) {
            detailParts.push(
              [item.origin, item.destination].filter(Boolean).join(" → "),
            );
          }
          if (item.description) detailParts.push(item.description);
          detailParts.push(formatProposalDate(item.date));
          return (
            <li
              key={item.idempotencyKey}
              data-testid={`bino-batch-item-${number}`}
              className="border-t border-border/60 py-3 first:border-t-0"
            >
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-black tabular-nums text-primary-text"
                >
                  {number}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-sm font-black text-foreground">
                    <FontAwesomeIcon
                      icon={copy.icon}
                      className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    {BINO_BATCH_KIND_LABEL[item.kind]}
                  </p>
                  <p className="mt-0.5 break-words text-xs font-semibold text-muted-foreground">
                    {detailParts.join(" · ")}
                  </p>
                  {editable ? (
                    <div className="mt-2">
                      <label className="flex items-center gap-2 text-sm font-bold text-foreground">
                        <span aria-hidden="true">{copy.sign} R$</span>
                        <span className="sr-only">
                          Valor do item {number} ({BINO_BATCH_KIND_LABEL[item.kind]}) em reais
                        </span>
                        <input
                          data-testid={`bino-batch-value-${number}`}
                          inputMode="decimal"
                          value={draft.valueText}
                          disabled={inputsDisabled}
                          aria-invalid={parsedValue === undefined}
                          onChange={(event) =>
                            patchDraft(index, { valueText: event.target.value })
                          }
                          placeholder="Ex.: 85,00"
                          className="min-h-11 w-32 min-w-0 rounded-xl border border-border bg-background px-3 text-base font-bold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
                        />
                      </label>
                      {parsedValue === undefined && (
                        <p className="mt-1 text-xs font-bold text-foreground">
                          Confere esse valor pra eu lançar.
                        </p>
                      )}
                      {item.kind === "abastecimento" && (
                        <div className="mt-2">
                          <p className="text-sm font-bold text-foreground">
                            Foi tanque cheio?
                          </p>
                          <div
                            className="mt-1.5 grid grid-cols-2 gap-2"
                            role="group"
                            aria-label={`Item ${number}: foi tanque cheio ou parcial?`}
                          >
                            {(
                              [
                                { value: true, label: "Tanque cheio" },
                                { value: false, label: "Parcial" },
                              ] as const
                            ).map((option) => {
                              const selected = draft.fullTank === option.value;
                              return (
                                <button
                                  key={option.label}
                                  type="button"
                                  data-testid={
                                    option.value
                                      ? `bino-batch-tank-full-${number}`
                                      : `bino-batch-tank-partial-${number}`
                                  }
                                  aria-pressed={selected}
                                  aria-label={`Item ${number}: ${option.label.toLowerCase()}`}
                                  disabled={inputsDisabled}
                                  onClick={() =>
                                    patchDraft(index, { fullTank: option.value })
                                  }
                                  className={`flex min-h-11 items-center justify-center rounded-full border px-3 text-sm font-bold transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-50 ${
                                    selected
                                      ? "border-primary bg-primary/15 text-foreground"
                                      : "border-border text-muted-foreground hover:bg-foreground/[0.06]"
                                  }`}
                                >
                                  {option.label}
                                </button>
                              );
                            })}
                          </div>
                          {draft.fullTank === undefined && (
                            <p className="mt-1 text-xs font-bold text-foreground">
                              Escolhe tanque cheio ou parcial. Isso decide se a média fecha.
                            </p>
                          )}
                          <label className="mt-2 block text-sm font-bold text-foreground">
                            Km do painel
                            <input
                              data-testid={`bino-batch-km-${number}`}
                              inputMode="numeric"
                              value={draft.kmText}
                              disabled={inputsDisabled}
                              aria-invalid={!kmValid}
                              aria-label={`Km do painel do item ${number}`}
                              onChange={(event) =>
                                patchDraft(index, {
                                  kmText: event.target.value
                                    .replace(/\D/g, "")
                                    .slice(0, 7),
                                })
                              }
                              placeholder="Ex.: 123456"
                              className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-bold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
                            />
                          </label>
                          {!kmValid && (
                            <p className="mt-1 text-xs font-bold text-foreground">
                              Informa o km do painel pra eu lançar.
                            </p>
                          )}
                        </div>
                      )}
                      {invalid && <span className="sr-only">Item {number} precisa de correção antes de confirmar.</span>}
                    </div>
                  ) : null}
                </div>
                {!editable && (
                  <p
                    data-testid={`bino-batch-value-label-${number}`}
                    className={`shrink-0 text-base font-black tabular-nums ${
                      item.kind === "frete" ? "text-primary-text" : "text-foreground"
                    }`}
                  >
                    {copy.sign} {formatCurrency(item.value)}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      <dl className="border-t border-border/60 pt-2">
        <div className="flex items-baseline justify-between gap-4 py-1">
          <dt className="text-xs font-semibold text-muted-foreground">
            Despesas e abastecimento
          </dt>
          <dd
            data-testid="bino-batch-total-expenses"
            className="text-sm font-bold tabular-nums text-foreground"
          >
            {expensesTotal === null ? "—" : `− ${formatCurrency(expensesTotal)}`}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 py-1">
          <dt className="text-xs font-semibold text-muted-foreground">Fretes</dt>
          <dd
            data-testid="bino-batch-total-freights"
            className="text-sm font-bold tabular-nums text-foreground"
          >
            {freightsTotal === null ? "—" : `+ ${formatCurrency(freightsTotal)}`}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 border-t border-border/60 py-1.5">
          <dt className="text-sm font-black text-foreground">Líquido do lote</dt>
          <dd
            data-testid="bino-batch-total-net"
            className={`text-lg font-black tabular-nums ${
              netTotal !== null && netTotal > 0
                ? "text-primary-text"
                : "text-foreground"
            }`}
          >
            {netTotal === null
              ? "—"
              : netTotal > 0
                ? `+ ${formatCurrency(netTotal)}`
                : netTotal < 0
                  ? `− ${formatCurrency(Math.abs(netTotal))}`
                  : formatCurrency(0)}
          </dd>
        </div>
      </dl>
      {!totalsValid && editable && (
        <p className="text-xs font-bold text-muted-foreground">
          Confere os valores para eu somar o lote.
        </p>
      )}

      {(status === "erro" || status === "salvo" || status === "recusado") &&
        message.proposalError && (
          <p
            role="alert"
            data-testid="bino-batch-error"
            className="mt-3 flex items-start gap-2 text-sm font-semibold leading-snug text-foreground"
          >
            <FontAwesomeIcon
              icon={iconAlertTriangle}
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-500"
              aria-hidden="true"
            />
            <span>{message.proposalError}</span>
          </p>
        )}
      {(status === "pendente" || status === "salvando" || status === "erro") && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            data-testid="bino-batch-confirm"
            aria-label={
              status === "erro"
                ? `Tentar de novo lançar ${batch.items.length} itens em lote`
                : `Confirmar lançamento de ${batch.items.length} itens em lote`
            }
            disabled={status === "salvando" || hasInvalid}
            onClick={confirmEditedBatch}
            className={BINO_CARD_PRIMARY_BUTTON}
          >
            {status === "salvando" ? (
              <>
                <FontAwesomeIcon
                  icon={iconLoader2}
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
                Lançando…
              </>
            ) : status === "erro" ? (
              "Tentar de novo"
            ) : (
              <>
                <FontAwesomeIcon icon={iconCheck} className="h-4 w-4" aria-hidden="true" />
                Confirmar lote
              </>
            )}
          </button>
          {!uncertain && (
            <button
              type="button"
              data-testid="bino-batch-cancel"
              aria-label="Cancelar lote de lançamentos"
              disabled={status === "salvando"}
              onClick={onCancel}
              className={BINO_CARD_GHOST_BUTTON}
            >
              Cancelar
            </button>
          )}
        </div>
      )}

      {status === "salvo" && (
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
          <p
            role="status"
            className="mr-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-bold text-primary-text"
          >
            <FontAwesomeIcon icon={iconCircleCheck} className="h-4 w-4 shrink-0" aria-hidden="true" />
            Lançados na viagem
          </p>
          <button
            type="button"
            data-testid="bino-batch-undo"
            aria-label="Desfazer lote de lançamentos"
            disabled={undoing || !message.savedRecords?.length}
            onClick={onUndo}
            className={BINO_CARD_UNDO_BUTTON}
          >
            {undoing ? (
              <>
                <FontAwesomeIcon
                  icon={iconLoader2}
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
                Desfazendo…
              </>
            ) : (
              "Desfazer"
            )}
          </button>
        </div>
      )}

      {status === "cancelado" && (
        <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
          <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
          Cancelado
        </p>
      )}
      {status === "desfeito" && (
        <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
          <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
          Desfeito
        </p>
      )}
      {status === "recusado" && (
        <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
          <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
          Não lançado
        </p>
      )}
    </div>
  );
}

/**
 * Cartão de confirmação da habilidade que eu montei a partir da
 * conversa — abrir viagem com o veículo escolhido ou fechar a
 * viagem aberta com o resumo final conferido. Mesmo padrão visual
 * e mesmo ciclo do cartão de lançamento: nada abre nem fecha sem o
 * toque em "Confirmar" (limão), cancelar é discreto, depois de
 * confirmado vira recibo quieto com "Desfazer", e resultado
 * desconhecido não oferece Cancelar. No fechamento, os fretes
 * planejados pendentes aparecem nomeados: confirmar deixa esses
 * trechos fora do consolidado final, sem apagar nada — nunca em
 * silêncio. Serve o chat cheio e a miniatura.
 */
export function BinoSkillCard({
  message,
  undoing = false,
  onConfirm,
  onCancel,
  onUndo,
  onOpenTrip,
}: {
  message: BinoChatMessage;
  /** Desfazer em andamento (o estado "salvo" continua na tela). */
  undoing?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onUndo: () => void;
  /** Vai direto pra viagem aberta (menos toques depois de confirmar). */
  onOpenTrip?: (tripId: string) => void;
}) {
  const skill = message.skillProposal;
  if (!skill) return null;
  const closing = skill.name === "fechar_viagem";
  const status = message.proposalStatus ?? "pendente";
  const faded =
    status === "cancelado" || status === "desfeito" || status === "recusado";
  // Confirmação enviada sem resposta: pode ter aberto/fechado. Sem
  // Cancelar (cancelar afirmaria "não fiz nada"); só tentar de
  // novo, que a idempotência torna seguro.
  const uncertain = status === "erro" && message.proposalUncertain === true;
  const headline = closing ? skill.tripLabel : skill.vehicleLabel;
  const subtitle = closing
    ? status === "salvo"
      ? "Viagem fechada"
      : status === "cancelado"
        ? "Não fechei nada"
        : status === "desfeito"
          ? "Desfiz o fechamento"
          : status === "recusado"
            ? "Não fechei nada"
            : uncertain
              ? "Não sei se fechou"
              : "Confere o resumo antes de eu fechar"
    : status === "salvo"
      ? "Viagem aberta"
      : status === "cancelado"
        ? "Não abri nada"
        : status === "desfeito"
          ? "Desfiz a abertura"
          : status === "recusado"
            ? "Não abri nada"
            : uncertain
              ? "Não sei se abriu"
              : "Confere antes de eu abrir";

  return (
    <div
      data-testid="bino-skill-card"
      role="group"
      aria-label={
        closing
          ? `Fechar viagem ${skill.tripLabel}`
          : `Abrir viagem com ${skill.vehicleLabel}`
      }
      className={`mt-2 w-full min-w-0 rounded-[20px] border border-border bg-card p-4 shadow-sm transition-opacity duration-200 ${faded ? "opacity-60" : ""}`}
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary-text"
        >
          <FontAwesomeIcon icon={iconTruck} className="h-[18px] w-[18px]" />
        </span>
        <p className="min-w-0 flex-1 text-sm font-black leading-tight text-foreground">
          {closing ? "Fechar viagem" : "Abrir viagem"}
          <span className="block truncate text-xs font-semibold text-muted-foreground">
            {subtitle}
          </span>
        </p>
      </div>

      <p
        data-testid="bino-skill-vehicle"
        className="mt-3 break-words text-[22px] font-black leading-tight tracking-tight text-foreground"
      >
        {headline}
      </p>

      {closing && skill.vehicleLabel && (
        <p className="mt-1 text-sm font-semibold text-muted-foreground">
          {skill.vehicleLabel}
        </p>
      )}
      {closing && skill.arrivalKm !== undefined && (
        <p
          data-testid="bino-skill-arrival-km"
          className="mt-1 text-sm font-semibold text-muted-foreground"
        >
          Km de chegada: {formatNumber(skill.arrivalKm)} km
        </p>
      )}
      {closing && skill.activeFreightLabel && (
        <p className="mt-1 text-sm font-semibold text-muted-foreground">
          O frete em andamento ({skill.activeFreightLabel}) conclui junto
          com o fechamento.
        </p>
      )}
      {closing && skill.plannedFreights.length > 0 && (
        <div
          data-testid="bino-skill-planned"
          className="mt-3 rounded-2xl border border-border/70 bg-muted/40 p-3"
        >
          <p className="text-sm font-bold leading-snug text-foreground">
            {skill.plannedFreights.length === 1
              ? "Tem 1 frete planejado pendente:"
              : `Tem ${skill.plannedFreights.length} fretes planejados pendentes:`}
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm font-semibold leading-snug text-muted-foreground">
            {skill.plannedFreights.map((planned) => (
              <li key={planned.id}>{planned.label}</li>
            ))}
          </ul>
          <p className="mt-2 text-sm font-semibold leading-snug text-foreground">
            Se confirmar, esses trechos ficam fora do consolidado final da
            viagem. Nada é apagado: eles continuam lançados aqui.
          </p>
        </div>
      )}

      {(status === "erro" || status === "salvo" || status === "recusado") && message.proposalError && (
        <p
          role="alert"
          data-testid="bino-skill-error"
          className="mt-3 flex items-start gap-2 text-sm font-semibold leading-snug text-foreground"
        >
          <FontAwesomeIcon
            icon={iconAlertTriangle}
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-500"
            aria-hidden="true"
          />
          <span>{message.proposalError}</span>
        </p>
      )}
      {(status === "pendente" || status === "salvando" || status === "erro") && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            data-testid="bino-skill-confirm"
            aria-label={
              closing
                ? status === "erro"
                  ? `Tentar de novo fechar a viagem ${skill.tripLabel}`
                  : `Confirmar fechamento da viagem ${skill.tripLabel}`
                : status === "erro"
                  ? `Tentar de novo abrir viagem com ${skill.vehicleLabel}`
                  : `Confirmar abertura de viagem com ${skill.vehicleLabel}`
            }
            disabled={status === "salvando"}
            onClick={onConfirm}
            className={BINO_CARD_PRIMARY_BUTTON}
          >
            {status === "salvando" ? (
              <>
                <FontAwesomeIcon
                  icon={iconLoader2}
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
                {closing ? "Fechando…" : "Abrindo…"}
              </>
            ) : status === "erro" ? (
              "Tentar de novo"
            ) : (
              <>
                <FontAwesomeIcon icon={iconCheck} className="h-4 w-4" aria-hidden="true" />
                {closing ? "Fechar viagem" : "Confirmar"}
              </>
            )}
          </button>
          {!uncertain && (
            <button
              type="button"
              data-testid="bino-skill-cancel"
              aria-label={
                closing
                  ? "Cancelar fechamento de viagem"
                  : "Cancelar abertura de viagem"
              }
              disabled={status === "salvando"}
              onClick={onCancel}
              className={BINO_CARD_GHOST_BUTTON}
            >
              Cancelar
            </button>
          )}
        </div>
      )}

      {status === "salvo" && (
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
          <p
            role="status"
            className="mr-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-bold text-primary-text"
          >
            <FontAwesomeIcon icon={iconCircleCheck} className="h-4 w-4 shrink-0" aria-hidden="true" />
            {closing ? "Viagem fechada" : "Tá aberta"}
          </p>
          {!closing && onOpenTrip && message.savedRecord && (
            <button
              type="button"
              data-testid="bino-skill-open-trip"
              aria-label="Abrir a viagem que acabei de abrir"
              onClick={() => onOpenTrip(String(message.savedRecord?.id))}
              className="order-3 flex min-h-11 w-full items-center justify-center whitespace-nowrap rounded-full bg-primary px-4 text-sm font-black text-primary-foreground transition-all duration-150 hover:brightness-105 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Abrir a viagem
            </button>
          )}
          <button
            type="button"
            data-testid="bino-skill-undo"
            aria-label={
              closing
                ? "Desfazer fechamento de viagem"
                : "Desfazer abertura de viagem"
            }
            disabled={undoing || !message.savedRecord}
            onClick={onUndo}
            className={BINO_CARD_UNDO_BUTTON}
          >
            {undoing ? (
              <>
                <FontAwesomeIcon
                  icon={iconLoader2}
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
                Desfazendo…
              </>
            ) : (
              "Desfazer"
            )}
          </button>
        </div>
      )}

      {status === "cancelado" && (
        <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
          <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
          Cancelado
        </p>
      )}
      {status === "desfeito" && (
        <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
          <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
          Desfeito
        </p>
      )}
      {status === "recusado" && (
        <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
          <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
          {closing ? "Não fechada" : "Não aberta"}
        </p>
      )}
    </div>
  );
}

function signedCurrency(value: number): string {
  if (value > 0) return `+ ${formatCurrency(value)}`;
  if (value < 0) return `− ${formatCurrency(Math.abs(value))}`;
  return formatCurrency(0);
}

/**
 * Resumo visual da viagem que eu montei com os dados reais do
 * motorista. Saldo grande e tabular com sinal e cor, linhas com
 * divisória fina (sem caixinha dentro de caixinha) e média/
 * distância só quando eu consegui calcular. Só leitura: nenhum
 * botão, nada é lançado daqui. Serve o chat cheio e a miniatura.
 */
export function BinoSummaryCard({ summary }: { summary: BinoTripSummary }) {
  const rows: Array<{ label: string; value: string; positive?: boolean }> = [
    {
      label: `Fretes (${summary.freightsCount})`,
      value: `+ ${formatCurrency(summary.freightsTotal)}`,
      positive: summary.freightsTotal > 0,
    },
    {
      label: "Comissões",
      value: `− ${formatCurrency(summary.commissionsTotal)}`,
    },
    {
      label: `Despesas (${summary.expensesCount})`,
      value: `− ${formatCurrency(summary.expensesTotal)}`,
    },
    {
      label: `Abastecimentos (${summary.fuelingsCount})`,
      value: `− ${formatCurrency(summary.fuelingsTotal)} · ${formatNumber(summary.litersTotal)} L`,
    },
  ];
  if (summary.averageKmPerLiter !== null) {
    rows.push({
      label: "Média",
      value: `${formatNumber(summary.averageKmPerLiter)} km/L`,
    });
  }
  if (summary.distanceKm !== null) {
    rows.push({
      label:
        summary.distanceSource === "estimada"
          ? "Rota estimada"
          : summary.distanceSource === "rodada"
            ? "Distância rodada"
            : "Distância",
      value: `${summary.distanceSource === "estimada" ? "≈" : ""}${formatNumber(summary.distanceKm)} km`,
    });
  }
  if ((summary.personalExpensesTotal ?? 0) > 0) {
    rows.push({
      label: "Diário de Gastos (fora do saldo)",
      value: `− ${formatCurrency(summary.personalExpensesTotal ?? 0)}`,
    });
  }

  return (
    <div
      data-testid="bino-summary-card"
      role="group"
      aria-label={`Resumo da viagem ${summary.tripLabel}: saldo de ${signedCurrency(summary.balance)}`}
      className="mt-2 w-full min-w-0 rounded-[20px] border border-border bg-card p-4 shadow-sm"
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary-text"
        >
          <FontAwesomeIcon icon={iconWallet} className="h-[18px] w-[18px]" />
        </span>
        <p className="min-w-0 flex-1 text-sm font-black leading-tight text-foreground">
          Resumo da viagem
          <span className="block truncate text-xs font-semibold text-muted-foreground">
            {summary.tripLabel}
          </span>
        </p>
      </div>

      <p className="mt-3 text-xs font-semibold text-muted-foreground">Saldo</p>
      <p
        data-testid="bino-summary-balance"
        className={`text-[28px] font-black leading-none tabular-nums tracking-tight ${
          summary.balance > 0
            ? "text-profit"
            : summary.balance < 0
              ? "text-expense"
              : "text-foreground"
        }`}
      >
        {signedCurrency(summary.balance)}
      </p>

      <dl className="mt-3">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-baseline justify-between gap-4 border-t border-border/60 py-2 first:border-t-0 first:pt-0"
          >
            <dt className="min-w-0 flex-1 text-xs font-semibold text-muted-foreground">
              {row.label}
            </dt>
            <dd
              className={`shrink-0 whitespace-nowrap text-right text-sm font-bold tabular-nums ${
                row.positive ? "text-profit" : "text-foreground"
              }`}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function BinoChat() {
  const inRouter = useInRouterContext();
  return inRouter ? <BinoChatRouted /> : <BinoChatInner pathname={window.location.pathname} />;
}

function BinoChatRouted() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (
    <BinoChatInner
      pathname={pathname}
      onOpenTrip={(tripId) => navigate(appPath(`/trip/${tripId}`))}
    />
  );
}

function BinoChatInner({ pathname, onOpenTrip }: { pathname: string; onOpenTrip?: (tripId: string) => void }) {
  const { user } = useAuth();
  // Reconcilia viagem/financeiro depois de confirmar/desfazer pelo
  // cartão. useContext direto (sem useApp) porque fora do
  // AppProvider — story, teste — o chat continua de pé sem refresh.
  const appContext = useContext(AppContext);
  const refreshAppData = () => {
    // Falha de refresh nunca vira falha do lançamento: o registro
    // já entrou (ou saiu) no servidor; a tela se acerta no próximo
    // carregamento.
    void Promise.resolve()
      .then(() => appContext?.refreshData())
      .catch(() => undefined);
  };
  const userId = user?.id ?? null;
  const [open, setOpen] = useState(false);
  // Medalhao do Bino, gestos do Daniel (2026-12-14): clique abre o
  // chat completo; deslizar pra cima abre opcoes rapidas da tela;
  // deslizar pro lado abre a caixa de digitar/gravar; clicar e
  // segurar entra em modo arrastar pra reposicionar.
  // Superfície junto ao medalhão: máquina de estados pura
  // (docs/bino-interacao-arquitetura.md). Um estado por vez —
  // opções rápidas, caixinha e conversa compacta nunca se empilham.
  // Enviar pela caixinha conversa em miniatura, sem tela cheia;
  // tocar na resposta expande. A conversa é a mesma do chat cheio.
  const [surface, setSurface] = useState<BinoSurfaceMode>("idle");
  const surfaceEvent = (event: BinoSurfaceEvent) =>
    setSurface((mode) => reduceBinoSurface(mode, event));
  const medallionExpanded = surface === "quick";
  const composerOpen = surface === "composer" || surface === "mini";
  const miniOpen = surface === "mini";
  const [composerText, setComposerText] = useState("");
  const [miniId, setMiniId] = useState<string | null>(null);
  const [miniOutgoing, setMiniOutgoing] = useState<string[]>([]);
  const [miniSendTick, setMiniSendTick] = useState(0);
  const [gestureHint, setGestureHint] = useState<"up" | "side" | "down" | null>(null);
  // O medalhão acompanha o dedo no deslize, amortecido, escrito
  // direto no DOM via refs — sem re-render a cada movimento (60 fps).
  // Soltar devolve com mola. Redução de movimento: fica parado.
  const wrapRef = useRef<HTMLDivElement | null>(null);
  // Posição final do arrasto 60fps: mora em ref e só vira estado
  // (setMedallionPos) no soltar — nada de re-render por frame.
  const dragPosRef = useRef<{ x: number; y: number } | null>(null);
  const medallionRef = useRef<HTMLButtonElement | null>(null);
  const hintBarRef = useRef<HTMLSpanElement | null>(null);
  const reducedMotion = useReducedMotion();
  const applySwipeFollow = (dx: number, dy: number) => {
    const follow = swipeFollow(dx, dy, reducedMotion);
    const wrap = wrapRef.current;
    if (wrap) {
      wrap.style.transition = "none";
      wrap.style.transform = `translate(${follow.x}px, ${follow.y}px)`;
    }
    const medallion = medallionRef.current;
    if (medallion && follow.progress > 0) {
      medallion.style.transform = `scale(${1 + follow.progress * 0.07})`;
      medallion.style.boxShadow = `0 0 0 ${4 + follow.progress * 7}px rgba(129,241,108,${0.22 + follow.progress * 0.38}), 0 10px 28px rgba(0,0,0,0.4)`;
    }
    if (hintBarRef.current) {
      hintBarRef.current.style.width = `${Math.round(follow.progress * 100)}%`;
    }
  };
  const resetSwipeFollow = () => {
    const wrap = wrapRef.current;
    if (wrap) {
      wrap.style.transition = reducedMotion
        ? "none"
        : "transform 0.45s cubic-bezier(0.34, 1.56, 0.64, 1)";
      wrap.style.transform = "translate(0px, 0px)";
    }
    const medallion = medallionRef.current;
    if (medallion) {
      medallion.style.transform = "";
      medallion.style.boxShadow = "";
    }
    if (hintBarRef.current) hintBarRef.current.style.width = "0%";
  };
  const [formFocused, setFormFocused] = useState(false);
  const holdTimerRef = useRef<number | null>(null);
  // Modo arrastar (segurar ~350 ms): medalhão cresce, dica aparece,
  // arrasta pra onde quiser e solta pra deixar ali.
  const [dragMode, setDragMode] = useState(false);
  // Medalhao arrastavel: posicao salva no aparelho, presa dentro da tela
  // e acima da navegacao. Arrastar nao dispara toque curto nem longo.
  const [medallionPos, setMedallionPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const raw = window.localStorage.getItem("bino-medallion-pos");
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
      if (typeof parsed.x !== "number" || typeof parsed.y !== "number" || !Number.isFinite(parsed.x) || !Number.isFinite(parsed.y)) return null;
      return { x: Math.min(Math.max(8, parsed.x), window.innerWidth - MEDALLION_SIZE - 8), y: Math.min(Math.max(8, parsed.y), window.innerHeight - MEDALLION_SIZE - 84) };
    } catch { return null; }
  });
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; curDx: number; curDy: number; baseX: number; baseY: number; moved: boolean; holdDrag: boolean; prevPos: { x: number; y: number } | null; startedAt: number; lockedSwipe: "up" | "side" | "down" | null } | null>(null);
  const gestureHandledRef = useRef(false);
  // Fila, nunca slot único: enviar de novo enquanto o Bino responde
  // não pode sobrescrever a pergunta anterior (Codex/Gitar, PR #304).
  const pendingSendsRef = useRef<
    Array<{
      text: string;
      conversationId: string;
      userId: string | null;
      image?: BinoCompressedImage;
    }>
  >([]);
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t.id !== "bino-composer" && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) setFormFocused(true);
    };
    const onFocusOut = (e: FocusEvent) => {
      const next = e.relatedTarget as HTMLElement | null;
      if (!next || !(next.tagName === "INPUT" || next.tagName === "TEXTAREA" || next.tagName === "SELECT")) setFormFocused(false);
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => { document.removeEventListener("focusin", onFocusIn); document.removeEventListener("focusout", onFocusOut); };
  }, []);
  const [view, setView] = useState<BinoView>("list");
  const [conversations, setConversations] = useState<BinoConversation[]>(() =>
    listBinoConversations(userId),
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const conversationsRef = useRef(conversations);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);
  const [search, setSearch] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [menuChatId, setMenuChatId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [input, setInput] = useState("");
  // Foto anexada esperando envio, com prévia e remover. Presa à
  // conversa onde foi anexada ("mini" = caixinha antes da conversa
  // existir): trocar de conversa não manda a foto na conversa
  // errada, e voltar encontra a prévia onde ela estava.
  const [attachedImage, setAttachedImage] = useState<{
    image: BinoCompressedImage;
    conversationId: string;
    // Arquivo original só pra inspecionar no visualizador antes de
    // enviar (ler número pequeno da nota). Vive na memória, nunca
    // é salvo nem enviado — o envio segue com a versão comprimida.
    originalUrl?: string;
  } | null>(null);
  const attachedOriginalRef = useRef<string | null>(null);
  const revokeAttachedOriginal = useCallback(() => {
    if (attachedOriginalRef.current) {
      URL.revokeObjectURL(attachedOriginalRef.current);
      attachedOriginalRef.current = null;
    }
  }, []);
  const clearAttachedImage = useCallback(() => {
    revokeAttachedOriginal();
    setAttachedImage(null);
  }, [revokeAttachedOriginal]);
  // Trocar de conta/desmontar revoga o original da conta anterior.
  useEffect(() => revokeAttachedOriginal, [userId, revokeAttachedOriginal]);
  // Rascunho do campo do chat cheio estacionado na conversa dele
  // quando a sessão do gesto abre outra conversa: rascunhos de
  // conversas diferentes nunca se misturam (Codex, PR #388).
  const parkedInputRef = useRef<{
    conversationId: string | null;
    text: string;
  } | null>(null);
  const [imageViewer, setImageViewer] = useState<{
    src: string;
    fallbackSrc?: string;
    alt: string;
  } | null>(null);
  const [imageProcessing, setImageProcessing] = useState(false);
  const [attachMenuFor, setAttachMenuFor] = useState<"chat" | "mini" | null>(
    null,
  );
  // Micro-aviso legal v1.2 (Seção 4.3): antes do primeiro envio de
  // foto ou áudio pro Bino, uma vez por aparelho.
  const [showMediaLegalNotice, setShowMediaLegalNotice] = useState(false);
  const pendingMediaActionRef = useRef<(() => void) | null>(null);
  const mediaLegalSeenRef = useRef(false);
  const mediaLegalSeen = () => {
    if (mediaLegalSeenRef.current) return true;
    try {
      return window.localStorage.getItem("space-truck:bino-media-legal-v12") === "1";
    } catch {
      return false;
    }
  };
  const guardMediaLegal = (action: () => void) => {
    if (mediaLegalSeen()) {
      action();
      return;
    }
    pendingMediaActionRef.current = action;
    setShowMediaLegalNotice(true);
  };
  const confirmMediaLegal = () => {
    mediaLegalSeenRef.current = true;
    try {
      window.localStorage.setItem("space-truck:bino-media-legal-v12", "1");
    } catch {
      // Sem storage: aviso pode repetir; não trava o envio.
    }
    setShowMediaLegalNotice(false);
    const action = pendingMediaActionRef.current;
    pendingMediaActionRef.current = null;
    action?.();
  };
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  // Para onde o arquivo escolhido vai: conversa aberta ou miniatura.
  const attachTargetRef = useRef<string>("mini");
  const [sending, setSending] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  // Cartões desfazendo agora, por mensagem: o estado guardado
  // continua "salvo" até o servidor confirmar que desfez.
  const [undoingProposalIds, setUndoingProposalIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // Reação breve do avatar do cabeçalho ao que acabou de acontecer:
  // copiou = sucesso, gostei = comemorando, não gostei = confuso.
  // Volta sozinha pro repouso; nunca compete com gravação/erro.
  const [reaction, setReaction] = useState<BinoSituation | null>(null);
  // Falando a resposta em voz alta: o GIF do cabeçalho conversa junto.
  const [speakingCount, setSpeakingCount] = useState(0);
  const handleSpeakingChange = (speaking: boolean) =>
    setSpeakingCount((count) => Math.max(0, count + (speaking ? 1 : -1)));
  const reactionTimerRef = useRef<number | null>(null);
  const react = (situation: BinoSituation) => {
    setReaction(situation);
    if (reactionTimerRef.current) window.clearTimeout(reactionTimerRef.current);
    reactionTimerRef.current = window.setTimeout(() => setReaction(null), 2600);
  };
  // Pedido em andamento que o botão Parar pode cancelar (envio direto
  // ou refazer). A pergunta nunca se perde: ela já está na conversa.
  const abortRef = useRef<AbortController | null>(null);
  const [canStop, setCanStop] = useState(false);
  // Sugestões sorteadas: 3 por vez, sem repetir as 3 anteriores.
  const [suggestions, setSuggestions] = useState<BinoSuggestion[]>(() =>
    drawBinoSuggestions(),
  );
  // Gravação de áudio: o microfone é do aparelho, a UI é nossa. Ao
  // parar, o áudio vai para a função `bino`, que transcreve e responde
  // — a transcrição aparece na bolha, junto do player.
  const [recording, setRecording] = useState(false);
  // Microfone abrindo (getUserMedia pendente): a barra aparece já
  // no apertar. Sem isso, aparelho/permissão demorando = segurar
  // sem nada na tela e soltar descartava em silêncio (Daniel,
  // 2026-12-19). Ref espelha pro handler de soltar na janela.
  const [recordingPending, setRecordingPending] = useState(false);
  const recordingPendingRef = useRef(false);
  const setPending = useCallback((value: boolean) => {
    recordingPendingRef.current = value;
    setRecordingPending(value);
  }, []);
  // Sinal pra fechar o cartãozinho do glossário PX ao gravar/enviar.
  const [fecharGlossarioSinal, setFecharGlossarioSinal] = useState(0);
  const fecharGlossario = () =>
    setFecharGlossarioSinal((atual) => atual + 1);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  // Segurar o botão de gravar (miniatura e chat expandido): grava
  // enquanto segura, soltar envia. Toque rápido segue o fluxo de
  // sempre (barra com parar/cancelar).
  const [holdMicRecording, setHoldMicRecording] = useState(false);
  // Deslizar pra esquerda segurando arma o cancelar (Daniel,
  // 2026-12-19): progresso pra barra acompanhar o dedo e o armado
  // em ref, porque quem decide no soltar é o handler da janela.
  const [holdSlide, setHoldSlide] = useState({ dx: 0, dy: 0, cancelArmed: false, lockArmed: false });
  const holdSlideArmedRef = useRef(false);
  const holdLockArmedRef = useRef(false);
  // Travou deslizando pra cima: grava sem segurar até enviar/cancelar.
  const [recordingLocked, setRecordingLocked] = useState(false);
  const holdMicRef = useRef<{ pointerId: number; pressedAt: number; cleanup: () => void } | null>(null);
  const suppressMicClickRef = useRef(0);
  const [recordingLevels, setRecordingLevels] = useState<number[]>([]);
  const [recordingSilent, setRecordingSilent] = useState(false);
  const recordingStartedAtRef = useRef(0);
  const recordingPeakRef = useRef(0);
  const analyserActiveRef = useRef(false);
  // Analisador só prova silêncio se amostrou de verdade, sem buraco:
  // RAF estrangulado, contexto suspenso/interrompido ou trilha mutada
  // não podem descartar fala que o MediaRecorder captou.
  const analyserSampledRef = useRef(false);
  const analyserGapRef = useRef(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const levelRafRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  // Microfone pré-aquecido (Daniel, 2026-12-19): abrir o aparelho
  // no apertar comia o começo da fala. Com permissão já concedida,
  // a stream abre ao mostrar a caixa/chat e fica pronta por até
  // 90 s; apertar só cria o gravador e começa na hora. Sem
  // permissão concedida nunca pré-aquece (nada de prompt surpresa)
  // e o indicador do sistema mostra o mic aberto enquanto quente.
  const warmStreamRef = useRef<MediaStream | null>(null);
  const warmPromiseRef = useRef<Promise<MediaStream | null> | null>(null);
  const warmTimerRef = useRef<number | null>(null);
  const warmGenerationRef = useRef(0);
  const micPressAtRef = useRef(0);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingSecondsRef = useRef(0);
  const recordingCancelledRef = useRef(false);
  // Pedido de microfone em andamento: sair da conversa invalida o
  // pedido, para a gravação não começar depois, fora da tela.
  const recordingRequestRef = useRef(0);
  // Envios sobrepostos (texto + áudio) contam juntos: o fim de um não
  // apaga o "enviando" do outro.
  const sendingCountRef = useRef(0);
  // Envios diretos (texto, retry, áudio) separados da drenagem: a
  // fila não pode drenar no meio de um envio direto sem o contexto
  // dele — a drenagem pedida nesse intervalo fica adiada e sai no
  // fim do envio, com a entrega dele como contexto (seed).
  const directSendingCountRef = useRef(0);
  // Drenagem adiada pode excluir uma conversa: falha recuperável
  // segura só os itens atrás do retry dela, nunca a fila inteira.
  const flushDeferredRef = useRef<{
    excludeConversationId?: string;
    queuedBeforeMessageIds?: string[];
  } | null>(null);
  // Endereços blob: dos players grandes desta sessão, por conversa,
  // para revogar ao apagar a conversa/tudo, trocar de conta ou
  // desmontar — mesmo depois de renomear (renomear recarrega a
  // conversa do armazenamento, que não guarda endereços blob:).
  const objectUrlsRef = useRef<Map<string, Set<string>>>(new Map());
  // Envio da gravação só com escolha explícita ("Parar e enviar" ou
  // o teto de 60 s): evento stop por fim das trilhas não envia.
  const authorizedRecorderRef = useRef<MediaRecorder | null>(null);
  const authorizedAtRef = useRef(0);
  // Conversas apagadas nesta sessão: leitura de áudio ainda pendente
  // delas é descartada — apagar a conversa (ou tudo) antes de o
  // FileReader terminar não pode enviar/enfileirar o áudio mesmo
  // assim. Ids de conversa são únicos, então o conjunto não precisa
  // ser limpo.
  const deletedConversationIdsRef = useRef<Set<string>>(new Set());
  // Leituras de áudio em série, na ordem em que a gravação parou:
  // FileReader de gravação mais nova terminar antes não pode fazer
  // ela ser enviada (e respondida) antes da anterior.
  const audioReadChainRef = useRef<Promise<void>>(Promise.resolve());
  const audioReadPendingRef = useRef(0);
  const userIdRef = useRef(userId);
  type FailedSend = {
    conversationId: string;
    text: string;
    history: Array<{ role: "user" | "bino"; text: string }>;
    /** Quando a pergunta foi um áudio, o retry reenvia o mesmo áudio. */
    audio?: BinoAudioPayload;
    /** Quando a pergunta levou foto, o retry reenvia a mesma foto. */
    image?: BinoImagePayload;
    /** Foto real sem os bytes aqui: retry avisa, não manda como texto. */
    imageAttached?: boolean;
    messageId?: string;
    /**
     * Itens que já estavam na fila quando o envio original começou.
     * Guardar a posição original impede o retry de capturar como
     * "anteriores" itens que entraram atrás dele durante a chamada.
     */
    queuedBeforeMessageIds?: string[];
    /** Aviso desta pergunta, mostrado junto do botão dela. */
    error?: string;
    /** Limite diário: nunca reenvia sozinho, só pelo botão. */
    manualOnly?: boolean;
    /** Bolha legada resolvida: retry guarda só o id da fila, e a
     * associação com a bolha precisa sobreviver entre tentativas. */
    bubbleId?: string;
  };
  // Retry guardado POR MENSAGEM, nunca um slot único: duas
  // gravações que não cabem na fila ficam as duas com o seu
  // "Tentar de novo", e o fim de uma não apaga nem substitui o
  // retry da outra. Só sai quando a própria mensagem é entregue,
  // enfileirada, falha de forma terminal ou é descartada pelo
  // usuário (fechar o aviso, apagar a conversa).
  // Item só-manual gravado na fila (limite diário) recria o botão
  // ao montar/trocar de conta: sem isto ele ficava preso para
  // sempre após reabrir o app, sem "Tentar de novo" e furando a
  // ordem dos de trás.
  const manualOnlyRetries = useCallback(
    (ownerId: string | null): FailedSend[] => {
      const queue = ownerId ? listPendingBinoMessages(ownerId) : [];
      return queue
        .filter((item) => item.manualOnly)
        .map((item) => ({
          conversationId: item.conversationId,
          text: item.text,
          history: [],
          audio: item.audio,
          image: item.image,
          imageAttached: Boolean(item.imageAttached || item.image),
          messageId: item.messageId ?? item.queueId,
          // Posição original reconstruída da fila gravada: sem o
          // snapshot, o retry tratava quem estava atrás como
          // anterior e reenfileirava depois dele.
          queuedBeforeMessageIds: queue
            .slice(0, queue.indexOf(item))
            .filter((entry) => entry.conversationId === item.conversationId)
            .map((entry) => entry.messageId ?? entry.queueId)
            .filter((id): id is string => Boolean(id)),
          error:
            "Você já falou bastante comigo hoje. Amanhã a gente continua.",
          manualOnly: true,
        }));
    },
    [],
  );
  // Sincroniza em layout effect, não em efeito passivo: leitura de
  // áudio pendente da conta anterior não pode passar na checagem
  // com o id velho e enviar com a sessão da conta nova — e mutar o
  // ref durante a renderização vazaria id ainda não confirmado.
  useLayoutEffect(() => {
    userIdRef.current = userId;
    // Retry/aviso secundário são da conta anterior (mutar ref
    // durante a renderização é o que a Codacy aponta).
    failedSendsRef.current = manualOnlyRetries(userId);
    secondaryErrorForRef.current = null;
  }, [userId, manualOnlyRetries]);
  // A resposta demora: depois de alguns segundos esperando, o indicador
  // muda de "Pensando…" para o aviso de demora (troca de provedor no
  // fallback). "Digitando…" é outra fase: a resposta já chegou e está
  // aparecendo letra por letra na bolha.
  const [thinkingLong, setThinkingLong] = useState(false);
  const [typingMessageId, setTypingMessageId] = useState<string | null>(null);
  // Última pergunta que falhou, para o botão "Tentar de novo". Guarda a
  // conversa junto: sem o id, trocar de conversa e depois errar de novo
  // (ex. microfone negado) fazia o "Tentar de novo" reenviar a pergunta
  // da conversa A e colar a resposta na conversa B. Ao trocar ou criar
  // conversa, o failedSend é limpo — e o retry usa o id guardado.
  const [failedSends, setFailedSendsState] = useState<FailedSend[]>(() =>
    manualOnlyRetries(userId),
  );
  const failedSendsRef = useRef<FailedSend[]>([]);
  const setFailedSends = useCallback(
    (next: FailedSend[] | ((current: FailedSend[]) => FailedSend[])) => {
      const value =
        typeof next === "function" ? next(failedSendsRef.current) : next;
      failedSendsRef.current = value;
      setFailedSendsState(value);
    },
    [],
  );
  const failedIdentity = useCallback(
    (entry: FailedSend) =>
      entry.messageId ??
      `${entry.conversationId}|${entry.text}|${entry.audio?.data ?? ""}|${entry.image?.data.length ?? 0}:${entry.image?.data.slice(0, 64) ?? ""}`,
    [],
  );
  const upsertFailedSend = useCallback(
    (entry: FailedSend) => {
      setFailedSends((current) => {
        const index = current.findIndex(
          (item) => failedIdentity(item) === failedIdentity(entry),
        );
        if (index < 0) {
          // Ordem pela pergunta ORIGINAL na conversa, não pela
          // ordem das falhas: A em trânsito quando B falhou, e A
          // falhando depois, continua antes de B. Sem posição
          // conhecida (legado), vale o snapshot de anteriores.
          const orderOf = (candidate: FailedSend) => {
            const chat = conversationsRef.current.find(
              (item) => item.id === candidate.conversationId,
            );
            const at = candidate.messageId
              ? (chat?.messages.findIndex(
                  (message) => message.id === candidate.messageId,
                ) ?? -1)
              : -1;
            return at < 0 ? Number.POSITIVE_INFINITY : at;
          };
          const entryOrder = orderOf(entry);
          const insertAt = current.findIndex(
            (item) =>
              item.conversationId === entry.conversationId &&
              ((Number.isFinite(orderOf(item)) &&
                Number.isFinite(entryOrder) &&
                orderOf(item) > entryOrder) ||
                (entry.messageId !== undefined &&
                  (item.queuedBeforeMessageIds?.includes(entry.messageId) ??
                    false))),
          );
          if (insertAt < 0) return [...current, entry];
          const next = [...current];
          next.splice(insertAt, 0, entry);
          return next;
        }
        const next = [...current];
        next[index] = entry;
        return next;
      });
    },
    [failedIdentity, setFailedSends],
  );
  const removeFailedSend = useCallback(
    (messageId: string | undefined) => {
      if (!messageId) return;
      setFailedSends((current) =>
        current.filter((item) => item.messageId !== messageId),
      );
    },
    [setFailedSends],
  );
  const [error, setError] = useState<string | null>(null);
  // Título do erro: "Não consegui responder" não serve para erro de
  // microfone — cada tipo de erro tem o seu título.
  const [errorTitle, setErrorTitle] = useState<string | null>(null);
  // Falha de outro item da fila enquanto um retry aguarda: aparece
  // separada, sem trocar o aviso que o "Tentar de novo" reenvia.
  const [secondaryError, setSecondaryError] = useState<string | null>(null);
  const secondaryErrorForRef = useRef<string | null>(null);
  // Áudio descartado ao salvar por falta de espaço: avisa uma vez por
  // áudio, sem reaparecer a cada salvamento (o id fica marcado).
  const [audioDroppedNotice, setAudioDroppedNotice] = useState(false);
  const notifiedAudioIdsRef = useRef<Set<string>>(new Set());
  const [imageDroppedNotice, setImageDroppedNotice] = useState(false);
  const notifiedImageIdsRef = useRef<Set<string>>(new Set());
  // Celular sem espaço nenhum: avisa uma vez por episódio — se o save
  // voltar a funcionar, o aviso pode aparecer de novo numa próxima vez.
  const [storageFullNotice, setStorageFullNotice] = useState(false);
  const storageFullNotifiedRef = useRef(false);
  const [online, setOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [pendingQueue, setPendingQueue] = useState(() =>
    listPendingBinoMessages(userId),
  );
  const pendingCount = pendingQueue.length;
  const refreshPendingQueue = useCallback(
    (ownerId: string | null = userId) => {
      setPendingQueue(listPendingBinoMessages(ownerId));
    },
    [userId],
  );
  // Item sendo entregue agora: cancelar no meio removeria a entrada
  // mas a chamada completaria e colaria a resposta.
  const [deliveringMessageId, setDeliveringMessageId] = useState<string | null>(null);
  const [flushing, setFlushing] = useState(false);
  // Uma fonte só de verdade pro sinal: reconcilia o estado com o
  // navegador na hora de decidir (evento perdido não vira "sem
  // sinal" fantasma nem drenagem offline).
  const isOnlineNow = useCallback(() => {
    const now = typeof navigator === "undefined" ? true : navigator.onLine;
    setOnline(now);
    return now;
  }, []);
  // Conta de onde as conversas carregadas vieram: quando ela muda,
  // recarrega as conversas daquela conta (ajuste de estado durante a
  // renderização, padrão do React para "prop mudou" — sem useEffect).
  const [prevUserId, setPrevUserId] = useState(userId);
  if (prevUserId !== userId) {
    setPrevUserId(userId);
    setConversations(listBinoConversations(userId));
    refreshPendingQueue(userId);
    setActiveId(null);
    setSurface("idle");
    setMiniId(null);
    setMiniOutgoing([]);
    pendingSendsRef.current = [];
    setComposerText("");
    setAttachedImage(null);
    setImageViewer(null);
    setAttachMenuFor(null);
    setView("list");
    setSearch("");
    // Gravação é da conta anterior: a tela não mostra mais os
    // controles dela (o cancelamento do gravador, do timer e da
    // permissão pendente acontece no cleanup do efeito por conta).
    setRecording(false);
    setRecordingSeconds(0);
    // Erro e "Tentar de novo" são da conta anterior: não valem aqui.
    setFailedSendsState(manualOnlyRetries(userId));
    setError(null);
    setErrorTitle(null);
    setSecondaryError(null);
  }
  // Mostra um erro com o título certo para o tipo dele; limpar o erro
  // limpa também o "Tentar de novo" (só vale para erro de envio).
  const showError = (title: string, message: string) => {
    setErrorTitle(title);
    setError(message);
    // Aviso novo substitui o ciclo anterior inteiro: falha secundária
    // antiga não reaparece embaixo de erro sem relação com ela.
    setSecondaryError(null);
    secondaryErrorForRef.current = null;
  };
  const clearError = () => {
    setError(null);
    setErrorTitle(null);
    setSecondaryError(null);
    secondaryErrorForRef.current = null;
  };
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const flushingRef = useRef(false);
  // Transições de reconexão observadas: drenagem imediata após falha
  // de rede só vale se o sinal VOLTOU durante o envio. Falha com o
  // navegador dizendo "online" o tempo todo pode ser resposta
  // perdida — reenviar na hora consumiria cota e provedor em dobro.
  const onlineTransitionsRef = useRef(0);

  const active = useMemo(
    () => conversations.find((chat) => chat.id === activeId) ?? null,
    [conversations, activeId],
  );
  const messages = active?.messages ?? [];
  const visibleConversations = useMemo(
    () => filterBinoConversations(conversations, search),
    [conversations, search],
  );
  const searching = search.trim().length > 0;

  // As conversas já nascem carregadas (inicializador do useState) e são
  // guardadas no celular sempre que mudam. Nenhum setState aqui dentro,
  // fora os avisos de salvamento: se o celular não teve espaço e o save
  // descartou o áudio para salvar o texto, o usuário precisa saber —
  // antes, o histórico só sumia ao fechar o app, sem avisar nada. E se
  // nem o texto coube, o aviso é outro, honesto: nada foi salvo.
  useEffect(() => {
    const result = saveBinoConversations(userId, conversations);
    if (!result.ok) {
      if (!storageFullNotifiedRef.current) {
        storageFullNotifiedRef.current = true;
        setStorageFullNotice(true);
      }
      return;
    }
    storageFullNotifiedRef.current = false;
    if (result.imageDropped) {
      const imageIds = conversations.flatMap((chat) =>
        chat.messages
          .filter((message) => Boolean(message.imageUrl))
          .map((message) => message.id),
      );
      const freshImages = imageIds.filter(
        (id) => !notifiedImageIdsRef.current.has(id),
      );
      freshImages.forEach((id) => notifiedImageIdsRef.current.add(id));
      if (freshImages.length > 0) setImageDroppedNotice(true);
    }
    if (result.audioDropped) {
      const dataAudioIds = conversations.flatMap((chat) =>
        chat.messages
          .filter((message) => message.audioUrl?.startsWith("data:"))
          .map((message) => message.id),
      );
      const fresh = dataAudioIds.filter(
        (id) => !notifiedAudioIdsRef.current.has(id),
      );
      fresh.forEach((id) => notifiedAudioIdsRef.current.add(id));
      if (fresh.length > 0) setAudioDroppedNotice(true);
    }
  }, [conversations, userId]);

  const messageCount = messages.length;

  useEffect(() => {
    const anchor = messagesEndRef.current;
    // jsdom (testes) não implementa scrollIntoView: protege a chamada.
    if (anchor && typeof anchor.scrollIntoView === "function") {
      anchor.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messageCount, sending, open, view]);

  // Sem auto-focus: abrir o chat NÃO abre o teclado sozinho (ordem
  // do Daniel). O usuário toca no campo quando quiser digitar.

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
    (
      conversationId: string,
      text: string,
      cards?: {
        proposal?: BinoChatMessage["proposal"];
        skillProposal?: BinoSkillProposal;
        batchProposal?: BinoBatchProposal;
        summary?: BinoTripSummary;
        voiceAudio?: { dataUrl: string; durationSeconds: number };
        voiceFallback?: boolean;
        voiceFallbackReasonCode?: string;
      },
    ) => {
      const reply: BinoChatMessage = {
        ...newMessage("bino", text),
        ...(cards?.proposal ? { proposal: cards.proposal } : {}),
        ...(cards?.skillProposal
          ? { skillProposal: cards.skillProposal }
          : {}),
        ...(cards?.batchProposal
          ? { batchProposal: cards.batchProposal }
          : {}),
        ...(cards?.summary ? { summary: cards.summary } : {}),
        // Cartão de ação nasce pendente; resumo é só leitura.
        ...(cards?.proposal || cards?.skillProposal || cards?.batchProposal
          ? { proposalStatus: "pendente" as const }
          : {}),
        ...(cards?.voiceAudio
          ? {
              voiceAudioUrl: cards.voiceAudio.dataUrl,
              voiceDurationSeconds: cards.voiceAudio.durationSeconds,
            }
          : {}),
        ...(cards?.voiceFallback ? { voiceFallback: true } : {}),
        ...(cards?.voiceFallbackReasonCode
          ? { voiceFallbackReasonCode: cards.voiceFallbackReasonCode }
          : {}),
      };
      updateConversation(conversationId, (chat) => ({
        ...chat,
        messages: [
          ...chat.messages.map((message) =>
            (cards?.proposal || cards?.skillProposal || cards?.batchProposal) &&
            (message.proposal || message.skillProposal || message.batchProposal) &&
            (message.proposalStatus === "pendente" ||
              (message.proposalStatus === "erro" &&
                message.proposalUncertain !== true))
              ? {
                  ...message,
                  proposalStatus: "cancelado" as const,
                  proposalUncertain: undefined,
                  proposalError: undefined,
                }
              : message,
          ),
          reply,
        ],
      }));
      // A resposta nova aparece digitando; o histórico antigo, não.
      setTypingMessageId(reply.id);
      return reply.id;
    },
    [updateConversation],
  );


  const beginSending = useCallback(() => {
    sendingCountRef.current += 1;
    setSending(true);
  }, []);
  const endSending = useCallback(() => {
    sendingCountRef.current = Math.max(0, sendingCountRef.current - 1);
    if (sendingCountRef.current === 0) {
      setSending(false);
      setThinkingLong(false);
    }
  }, []);

  const setMessagePending = useCallback(
    (conversationId: string, messageId: string | undefined, pending: boolean) => {
      if (!messageId) return;
      updateConversation(conversationId, (chat) => ({
        ...chat,
        messages: chat.messages.map((message) =>
          message.id === messageId ? { ...message, pending } : message,
        ),
      }));
    },
    [updateConversation],
  );

  const applyTranscript = useCallback(
    (conversationId: string, messageId: string | undefined, transcript: string) => {
      if (!messageId || !transcript) return;
      updateConversation(conversationId, (chat) => ({
        ...chat,
        title: chat.title === "Áudio" ? titleFromMessage(transcript) : chat.title,
        messages: chat.messages.map((message) =>
          message.id === messageId
            ? { ...message, text: transcript, pending: false }
            : message,
        ),
      }));
    },
    [updateConversation],
  );

  // Guarda áudio/foto na fila offline; se não couber no celular,
  // avisa e deixa o "Tentar de novo" com o mesmo arquivo — a
  // pergunta nunca some em silêncio prometendo envio automático.
  const queueAttachmentOrFail = useCallback(
    (
      conversationId: string,
      messageId: string,
      text: string,
      attachment: { audio?: BinoAudioPayload; image?: BinoImagePayload },
      history: Array<{ role: "user" | "bino"; text: string }>,
      pendingWhenQueued: boolean,
      queuedBeforeMessageIds?: ReadonlySet<string>,
    ): boolean => {
      if (!userId) return false;
      // Conversa apagada depois do envio começar: nunca volta para
      // a fila nem vira "Tentar de novo" de conversa que não existe.
      if (deletedConversationIdsRef.current.has(conversationId)) return false;
      const positionBefore =
        queuedBeforeMessageIds ??
        new Set(
          listPendingBinoMessages(userId)
            .filter((item) => item.conversationId === conversationId)
            .map((item) => item.messageId ?? item.queueId)
            .filter((id): id is string => Boolean(id)),
        );
      const queued = queueBinoMessageForChat(
        userId,
        conversationId,
        text,
        attachment.audio,
        messageId,
        {
          queuedBeforeMessageIds: positionBefore,
          ...(attachment.image ? { image: attachment.image } : {}),
        },
      );
      refreshPendingQueue(userId);
      setMessagePending(
        conversationId,
        messageId,
        queued ? pendingWhenQueued : false,
      );
      if (!queued) {
        upsertFailedSend({
          conversationId,
          text,
          history,
          audio: attachment.audio,
          image: attachment.image,
          imageAttached: Boolean(attachment.image),
          messageId,
          queuedBeforeMessageIds: [...positionBefore],
          error: QUEUE_FULL_NOTICE,
        });
      }
      return queued;
    },
    [userId, setMessagePending, upsertFailedSend, refreshPendingQueue],
  );

  const queueAudioOrFail = useCallback(
    (
      conversationId: string,
      messageId: string,
      audio: BinoAudioPayload,
      history: Array<{ role: "user" | "bino"; text: string }>,
      pendingWhenQueued: boolean,
      queuedBeforeMessageIds?: ReadonlySet<string>,
    ): boolean =>
      queueAttachmentOrFail(
        conversationId,
        messageId,
        "[Áudio]",
        { audio },
        history,
        pendingWhenQueued,
        queuedBeforeMessageIds,
      ),
    [queueAttachmentOrFail],
  );

  // A resposta está demorando: avisa que pode ser a troca de provedor.
  // O aviso é zerado junto com o envio (nos `finally` de sendMessage e
  // retrySend), nunca com setState síncrono dentro deste efeito.
  useEffect(() => {
    if (!sending) return;
    const timer = window.setTimeout(() => setThinkingLong(true), 6000);
    return () => window.clearTimeout(timer);
  }, [sending]);

  // Entrega recém-feita fora da drenagem (envio direto): entra no
  // histórico do próximo item mesmo antes de o salvamento no
  // celular acompanhar o estado da tela.
  type DeliveredSeed = {
    conversationId: string;
    userText: string;
    userMessageId?: string;
    replyText: string;
    replyId: string;
  };
  // Ids já na fila desta conversa no início de um envio direto: se
  // ele falhar por rede, volta para a fila antes dos itens guardados
  // durante a chamada, sem furar os mais antigos.
  const queuedMessageIds = useCallback(
    (conversationId: string) =>
      new Set(
        (userId ? listPendingBinoMessages(userId) : [])
          .filter((item) => item.conversationId === conversationId)
          .map((item) => item.messageId ?? item.queueId)
          .filter((id): id is string => Boolean(id)),
      ),
    [userId],
  );

  const flushPending = useCallback(async (
    seed?: DeliveredSeed,
    preserveError = false,
    excludeConversationId?: string,
    queuedBeforeMessageIds?: ReadonlySet<string>,
  ) => {
    if (flushingRef.current || !userId) return;
    if (listPendingBinoMessages(userId).length === 0) return;
    // Envio direto em andamento sem entrega para semear o histórico:
    // drenar agora mandaria o próximo áudio sem a transcrição e a
    // resposta do anterior (e ele poderia responder primeiro). Adia
    // para o fim do envio direto, que drena com o seed dele — ou,
    // se ele falhar de forma terminal, drena os seguintes mesmo
    // assim, para não ficarem presos com sinal.
    if (directSendingCountRef.current > 0 && !seed) {
      flushDeferredRef.current = excludeConversationId
        ? {
            excludeConversationId,
            queuedBeforeMessageIds: queuedBeforeMessageIds
              ? [...queuedBeforeMessageIds]
              : undefined,
          }
        : {};
      return;
    }
    // Conversa com retry recuperável aguardando: os itens atrás
    // dele esperam o retry (ou o descarte explícito), para não
    // furar a ordem — mas as outras conversas drenam normalmente.
    const blockedConversationIds = new Set<string>();
    const isBlocked = (
      entry: ReturnType<typeof listPendingBinoMessages>[number],
    ) => {
      if (blockedConversationIds.has(entry.conversationId)) return true;
      // Limite diário gravado na fila: nunca drena sozinho, nem
      // com seed, nem ao reabrir — só o botão assume o item.
      if (entry.manualOnly) return true;
      // Seed compõe histórico, não libera a barreira: item atrás
      // de retry aguardando continua esperando, mesmo quando a
      // entrega anterior semeia esta drenagem.
      const identity = entry.messageId ?? entry.queueId;
      // Qualquer retry aguardando nesta conversa segura os itens
      // atrás dele (os que já estavam na fila antes dele drenam).
      if (
        failedSendsRef.current.some(
          (failed) =>
            failed.conversationId === entry.conversationId &&
            (failed.manualOnly
              ? failed.messageId === identity ||
                !(identity && failed.queuedBeforeMessageIds?.includes(identity))
              : failed.messageId !== identity &&
                !(identity && failed.queuedBeforeMessageIds?.includes(identity))),
        )
      ) {
        return true;
      }
      if (
        excludeConversationId === entry.conversationId &&
        !(identity && queuedBeforeMessageIds?.has(identity))
      ) {
        return true;
      }
      return false;
    };
    if (!listPendingBinoMessages(userId).some((entry) => !isBlocked(entry))) {
      return;
    }
    flushDeferredRef.current = null;
    const ownerId = userId;
    flushingRef.current = true;
    setFlushing(true);
    // A drenagem conta como envio: sem isto, pergunta nova furava a
    // fila e ia sem o histórico/ordem das guardadas. O contador de
    // envios sobrepostos mantém o "enviando" até a drenagem acabar,
    // mesmo se um envio direto terminar no meio.
    beginSending();
    // Drenagem adiada depois de erro terminal preserva o aviso e o
    // "Tentar de novo" da pergunta anterior: entregar a seguinte
    // não pode esconder a recuperação dela.
    // Retry aguardando mantém erro e botão visíveis mesmo quando
    // outra conversa drena ou a reconexão só encontra item bloqueado.
    if (!preserveError && failedSendsRef.current.length === 0) {
      setError(null);
      setErrorTitle(null);
    }
    // Entregas desta drenagem, por conversa: o próximo item da mesma
    // conversa recebe o histórico já com a transcrição e a resposta
    // anteriores, sem depender do salvamento no celular acontecer
    // entre um item e outro.
    const delivered = new Map<string, BinoChatMessage[]>();
    const deliveredIds = new Set<string>();
    const historyWithDelivered = (
      conversationId: string,
      messages: BinoChatMessage[],
    ) =>
      historyForBino([
        ...messages.filter((message) => !deliveredIds.has(message.id)),
        ...(delivered.get(conversationId) ?? []),
      ]);
    const rememberDelivery = (
      conversationId: string,
      userText: string,
      userMessageId: string | undefined,
      replyText: string,
      replyId: string,
    ) => {
      const now = new Date().toISOString();
      const entries: BinoChatMessage[] = [
        {
          id: userMessageId ?? `fila-${conversationId}-${userText}`,
          role: "user",
          text: userText,
          createdAt: now,
        },
        { id: replyId, role: "bino", text: replyText, createdAt: now },
      ];
      entries.forEach((entry) => deliveredIds.add(entry.id));
      delivered.set(conversationId, [
        ...(delivered.get(conversationId) ?? []),
        ...entries,
      ]);
    };

    if (seed) {
      rememberDelivery(
        seed.conversationId,
        seed.userText,
        seed.userMessageId,
        seed.replyText,
        seed.replyId,
      );
    }

    // Entrega um item; devolve se a drenagem pode continuar.
    const deliver = async (
      item: ReturnType<typeof listPendingBinoMessages>[number],
    ): Promise<boolean> => {
      // A conversa pode existir só na memória se o histórico não
      // coube no celular: a fila aceita não pode ser descartada.
      const storedChat = listBinoConversations(ownerId).find(
        (entry) => entry.id === item.conversationId,
      );
      const memoryChat = conversationsRef.current.find(
        (entry) => entry.id === item.conversationId,
      );
      // A cópia mais nova vence: transcrição/resposta recém-aplicadas
      // podem estar só na memória, ainda sem salvar no celular.
      const chat =
        memoryChat &&
        (!storedChat || memoryChat.updatedAt >= storedChat.updatedAt)
          ? memoryChat
          : storedChat;
      if (!chat) return removePendingBinoMessage(ownerId, item);
      // A própria pergunta do item nunca entra no histórico: na
      // drenagem imediata a bolha pode ainda não estar marcada como
      // pendente no armazenamento, e ela iria duas vezes (histórico
      // + pergunta atual). Filtra pelo id, nunca pelo texto. O corte
      // na própria bolha também deixa fora pergunta mais nova ainda
      // aguardando retry (pending: false): ela não é contexto de
      // quem foi perguntado antes dela.
      const ownIndex = item.messageId
        ? chat.messages.findIndex((message) => message.id === item.messageId)
        : -1;
      const failedIds = new Set(
        failedSendsRef.current
          .map((entry) => entry.messageId)
          .filter((id): id is string => Boolean(id)),
      );
      const ownMessages = (
        ownIndex >= 0
          ? [
              ...chat.messages.slice(0, ownIndex),
              // Resposta do Bino colada depois desta bolha é resposta
              // a pergunta mais antiga que drenou antes (a resposta
              // entra no fim da lista): ela é contexto válido.
              // Pergunta de usuário depois desta bolha, não.
              ...chat.messages
                .slice(ownIndex + 1)
                .filter((message) => message.role === "bino"),
            ]
          : chat.messages
      ).filter(
        (message) => message.id !== item.messageId && !failedIds.has(message.id),
      );
      // Retry só é limpo se for DESTE item: entrega antiga não pode
      // apagar o "Tentar de novo" de gravação nova da mesma conversa
      // que não coube na fila.
      const clearOwnFailedSend = () =>
        setFailedSends((current) =>
          current.filter((entry) => {
            if (entry.conversationId !== item.conversationId) return true;
            const sameItem =
              entry.messageId === (item.messageId ?? item.queueId) ||
              (!item.messageId &&
                !entry.messageId &&
                entry.text === item.text &&
                entry.audio?.data === item.audio?.data &&
                entry.image?.data === item.image?.data);
            return !sameItem;
          }),
        );
      try {
        if (item.image) {
          const caption = item.text === "[Foto]" ? undefined : item.text;
          const { reply, proposal, skillProposal, batchProposal, summary } =
            await callBinoImage(
            item.image,
            caption,
            historyWithDelivered(item.conversationId, ownMessages),
          );
          if (
            item.messageId &&
            chat.messages.some((message) => message.id === item.messageId)
          ) {
            setMessagePending(item.conversationId, item.messageId, false);
          } else {
            updateConversation(item.conversationId, (entry) => {
              const index = entry.messages.findIndex(
                (message) => message.pending && message.imageAttached,
              );
              return {
                ...entry,
                messages: entry.messages.map((message, i) =>
                  i === index ? { ...message, pending: false } : message,
                ),
              };
            });
          }
          const replyId = appendReply(item.conversationId, reply, {
            proposal,
            skillProposal,
            batchProposal,
            summary,
          });
          rememberDelivery(
            item.conversationId,
            item.text,
            item.messageId ??
              chat.messages.find(
                (message) => message.pending && message.imageAttached,
              )?.id,
            reply,
            replyId,
          );
        } else if (
          !item.audio &&
          (item.imageAttached ||
            chat.messages.some(
              (message) =>
                message.id === item.messageId &&
                (message.imageAttached || message.imageUrl),
            ))
        ) {
          // Foto real guardada torta/sem os bytes: mandar o
          // placeholder (ou só a legenda) como pergunta seria
          // mentira. Sai da fila com aviso e a bolha continua na
          // conversa para ele mandar de novo. "[Foto]" digitado,
          // sem marcador de anexo, cai no ramo de texto abaixo.
          showError(
            "Não consegui responder",
            "Não consegui olhar essa foto que ficou guardada. Manda ela de novo pra mim.",
          );
          clearOwnFailedSend();
          setMessagePending(item.conversationId, item.messageId, false);
        } else if (item.audio) {
          const result = await callBinoAudio(
            item.audio,
            historyWithDelivered(item.conversationId, ownMessages),
          );
          const targetId =
            (item.messageId &&
            chat.messages.some((message) => message.id === item.messageId)
              ? item.messageId
              : undefined) ??
            chat.messages.find(
              (message) => message.pending && message.audioUrl,
            )?.id;
          applyTranscript(item.conversationId, targetId, result.transcript);
          setMessagePending(item.conversationId, targetId, false);
          const replyId = appendReply(item.conversationId, result.reply, {
            proposal: result.proposal,
            skillProposal: result.skillProposal,
            batchProposal: result.batchProposal,
            summary: result.summary,
            voiceAudio: result.voiceAudio,
            voiceFallback: result.voiceFallback,
            voiceFallbackReasonCode: result.voiceFallbackReasonCode,
          });
          rememberDelivery(
            item.conversationId,
            result.transcript || item.text,
            targetId,
            result.reply,
            replyId,
          );
        } else {
          const { reply, proposal, skillProposal, batchProposal, summary } =
            await callBinoChatWithProposal(
            item.text,
            historyWithDelivered(item.conversationId, ownMessages),
          );
          if (
            item.messageId &&
            chat.messages.some((message) => message.id === item.messageId)
          ) {
            setMessagePending(item.conversationId, item.messageId, false);
          } else {
            // Fila antiga sem messageId: limpa a primeira bolha
            // pendente com esse texto, nunca todas.
            updateConversation(item.conversationId, (entry) => {
              const index = entry.messages.findIndex(
                (message) => message.pending && message.text === item.text,
              );
              return {
                ...entry,
                messages: entry.messages.map((message, i) =>
                  i === index ? { ...message, pending: false } : message,
                ),
              };
            });
          }
          const replyId = appendReply(item.conversationId, reply, {
            proposal,
            skillProposal,
            batchProposal,
            summary,
          });
          rememberDelivery(
            item.conversationId,
            item.text,
            item.messageId ??
              chat.messages.find(
                (message) => message.pending && message.text === item.text,
              )?.id,
            reply,
            replyId,
          );
        }
        clearOwnFailedSend();
        const identity = item.messageId ?? item.queueId;
        if (identity && secondaryErrorForRef.current === identity) {
          setSecondaryError(null);
          secondaryErrorForRef.current = null;
        }
      } catch (error_) {
        const friendly = friendlyBinoError(error_);
        if (isTerminalAttachmentError(error_)) {
          // Terminal: sai da fila para não travar as seguintes e a
          // bolha fica na conversa, sem pendente preso nem retry.
          showError("Não consegui responder", friendly);
          clearOwnFailedSend();
          setMessagePending(item.conversationId, item.messageId, false);
        } else if (friendly === BINO_PENDING_NOTICE) {
          // Sem sinal de novo: continua na fila para a próxima
          // reconexão, sem virar retry manual.
          return false;
        } else {
          // Recuperável (incl. audio_indisponivel e limite diário):
          // continua na fila e ganha o "Tentar de novo" DESTA
          // mensagem — limite diário nunca é reenviado sozinho na
          // reconexão (manualOnly), e áudio indisponível não fica
          // sem botão. Os itens atrás ficam segurados pelo retry.
          const queueNow = listPendingBinoMessages(ownerId);
          const ownPos = queueNow.findIndex(
            (entry) =>
              (entry.messageId ?? entry.queueId) ===
              (item.messageId ?? item.queueId),
          );
          const beforeIds = queueNow
            .slice(0, ownPos < 0 ? 0 : ownPos)
            .filter((entry) => entry.conversationId === item.conversationId)
            .map((entry) => entry.messageId ?? entry.queueId)
            .filter((id): id is string => Boolean(id));
          // Conversa apagada (ou conta trocada) durante a chamada:
          // não recria retry nem guarda os bytes de novo.
          if (
            deletedConversationIdsRef.current.has(item.conversationId) ||
            userIdRef.current !== ownerId
          ) {
            return false;
          }
          if (isDailyLimitError(error_)) {
            markPendingBinoMessageManualOnly(ownerId, item);
          }
          upsertFailedSend({
            conversationId: item.conversationId,
            text: item.text,
            history: historyWithDelivered(item.conversationId, ownMessages),
            audio: item.audio,
            image: item.image,
            imageAttached: Boolean(item.imageAttached || item.image),
            messageId: item.messageId ?? item.queueId,
            queuedBeforeMessageIds: beforeIds,
            error: friendly,
            manualOnly: isDailyLimitError(error_),
          });
          setMessagePending(item.conversationId, item.messageId, true);
          return false;
        }
      }
      // Se a remoção não gravar no celular, para a drenagem: reler a
      // fila reenviaria o mesmo item para sempre.
      return removePendingBinoMessage(ownerId, item);
    };

    try {
      // Drena até esvaziar, relendo a fila a cada volta: item guardado
      // DURANTE o envio entra na mesma drenagem. Cada volta pega o
      // primeiro item: entrega ou erro terminal remove ele (ou a
      // drenagem para se a remoção não gravar), e erro temporário
      // para a drenagem — nunca há volta sem progresso, mesmo com
      // perguntas repetidas iguais na fila antiga, sem messageId.
      for (;;) {
        // Trocou de conta (ou desmontou): a drenagem da conta antiga
        // para aqui, nunca envia a fila dela com a sessão da nova.
        if (userIdRef.current !== ownerId) break;
        const item = listPendingBinoMessages(ownerId).find(
          (entry) => !isBlocked(entry),
        );
        if (!item) break;
        setDeliveringMessageId(item.messageId ?? item.queueId ?? null);
        // Falha recuperável/remover que não grava segura só esta
        // conversa nesta drenagem; as outras continuam.
        if (!(await deliver(item))) {
          blockedConversationIds.add(item.conversationId);
        }
      }
    } finally {
      setDeliveringMessageId(null);
      flushingRef.current = false;
      setFlushing(false);
      endSending();
      refreshPendingQueue(ownerId);
    }
  }, [
    userId,
    appendReply,
    applyTranscript,
    setMessagePending,
    updateConversation,
    beginSending,
    endSending,
    setFailedSends,
    upsertFailedSend,
    refreshPendingQueue,
  ]);

  const flushPendingRef = useRef(flushPending);
  useEffect(() => {
    flushPendingRef.current = flushPending;
  }, [flushPending]);
  const beginDirectSending = useCallback(() => {
    directSendingCountRef.current += 1;
    beginSending();
  }, [beginSending]);
  const endDirectSending = useCallback(() => {
    directSendingCountRef.current = Math.max(
      0,
      directSendingCountRef.current - 1,
    );
    endSending();
    // Drenagem adiada durante o envio direto (sinal voltou, ou erro
    // terminal com áudio guardado atrás): sai agora, em ordem.
    if (
      directSendingCountRef.current === 0 &&
      flushDeferredRef.current &&
      typeof navigator !== "undefined" &&
      navigator.onLine
    ) {
      const deferred = flushDeferredRef.current;
      flushDeferredRef.current = null;
      // Callback mais recente: se a conta trocou durante o envio, a
      // drenagem é da conta atual, nunca da fila da anterior com a
      // sessão nova.
      void flushPendingRef.current(
        undefined,
        true,
        deferred.excludeConversationId,
        deferred.queuedBeforeMessageIds
          ? new Set(deferred.queuedBeforeMessageIds)
          : undefined,
      );
    }
  }, [endSending]);

  // Pergunta que acabou de entrar na fila com sinal já de volta:
  // drena na hora. Sem isto, se o evento "online" chegou durante o
  // envio pendente (fila ainda vazia naquela hora), a pergunta
  // enfileirada depois ficava esperando o próximo envio/reconexão.
  // Drena já só quando houve reconexão de verdade desde o início do
  // envio que falhou (ou quando o estado estava "sem sinal" e o
  // navegador já diz online: o sinal voltou sem o estado acompanhar).
  const flushQueueIfOnline = (transitionsAtSendStart?: number) => {
    if (typeof navigator === "undefined" || !navigator.onLine) return;
    if (
      transitionsAtSendStart === undefined ||
      onlineTransitionsRef.current > transitionsAtSendStart
    ) {
      void flushPending();
    }
  };

  // Já tem pergunta guardada desta conversa esperando (ex.: falha
  // temporária anterior)? Pergunta nova entra atrás dela, nunca
  // fura a ordem nem vai sem o histórico das guardadas.
  // Cancelar uma pergunta guardada na fila (botão na própria
  // bolha): sai da fila primeiro e só então a bolha some — se a
  // remoção não gravar, nada muda e o aviso explica. Item em
  // entrega não cancela (a resposta já está a caminho).
  const cancelQueuedMessage = (conversationId: string, messageId: string) => {
    if (!userId || deliveringMessageId === messageId) return;
    const item = listPendingBinoMessages(userId).find(
      (entry) =>
        entry.conversationId === conversationId &&
        (entry.messageId ?? entry.queueId) === messageId,
    );
    if (item && !removePendingBinoMessage(userId, item)) {
      showError(
        "Não consegui cancelar",
        "Não consegui tirar essa pergunta da fila neste celular. Libera espaço e tenta de novo.",
      );
      return;
    }
    refreshPendingQueue(userId);
    setFailedSends((current) =>
      current.filter(
        (entry) =>
          !(
            entry.conversationId === conversationId &&
            (entry.messageId === messageId || entry.bubbleId === messageId)
          ),
      ),
    );
    updateConversation(conversationId, (chat) => ({
      ...chat,
      messages: chat.messages.filter((message) => message.id !== messageId),
    }));
    clearError();
    if (isOnlineNow()) void flushPending();
  };

  // Apagar o erro de UMA bolha (inline, sem cartão agregado):
  // mesmo descarte do X antigo, mas por mensagem.
  const discardFailedSend = (entry: FailedSend) => {
    if (userId && entry.messageId) {
      const item = listPendingBinoMessages(userId).find(
        (queued) =>
          queued.conversationId === entry.conversationId &&
          (queued.messageId ?? queued.queueId) === entry.messageId,
      );
      if (item && !removePendingBinoMessage(userId, item)) {
        showError(
          "Não consegui descartar",
          "Não consegui tirar essa pergunta da fila neste celular. Libera espaço e tenta de novo.",
        );
        return false;
      }
      refreshPendingQueue(userId);
    }
    const chatMessages =
      conversationsRef.current.find((chat) => chat.id === entry.conversationId)
        ?.messages ?? [];
    const bubbleId =
      entry.bubbleId ??
      (entry.messageId &&
      chatMessages.some((message) => message.id === entry.messageId)
        ? entry.messageId
        : chatMessages.find(
            (message) =>
              message.pending &&
              message.role === "user" &&
              (entry.audio
                ? Boolean(message.audioUrl)
                : entry.image
                  ? Boolean(message.imageAttached)
                  : message.text === entry.text),
          )?.id);
    if (bubbleId) setMessagePending(entry.conversationId, bubbleId, false);
    setFailedSends((current) => current.filter((item) => item !== entry));
    clearError();
    if (isOnlineNow()) void flushPending();
    return true;
  };

  const hasQueuedForConversation = (conversationId: string) =>
    Boolean(userId) &&
    listPendingBinoMessages(userId).some(
      (item) => item.conversationId === conversationId,
    );

  // O sinal voltou: envia as perguntas guardadas. O envio acontece
  // dentro do callback do evento (o efeito só assina o evento), que é
  // o padrão do React para sincronizar com sistemas externos.
  useEffect(() => {
    const handleOnline = () => {
      onlineTransitionsRef.current += 1;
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
    // Conversa só com saudação não empilha: reaproveita a que já
    // existe em vez de criar outra igual na lista (vídeo 15/12).
    const empty = conversations.find(isBinoEmptyGreetingChat);
    if (empty) {
      setActiveId(empty.id);
      setView("chat");
      clearError();
      return empty;
    }
    const greeting = getBinoGreeting({
      online: typeof navigator === "undefined" ? true : navigator.onLine,
      hasChattedBefore: hasUsedBinoBefore(userId),
    });
    const chat = createBinoConversation(newMessage("bino", greeting));
    setConversations((current) => [chat, ...current]);
    setActiveId(chat.id);
    setView("chat");
    // Retry de outra conversa continua guardado nela.
    clearError();
    markBinoAsUsed(userId);
    return chat;
  };

  const openChat = () => {
    clearError();
    setOpen(true);
    // A cada abertura, 3 sugestões novas.
    setSuggestions((current) =>
      drawBinoSuggestions(current.map((suggestion) => suggestion.label)),
    );
    // Com sinal, tenta enviar na hora as perguntas guardadas.
    if (isOnlineNow()) void flushPending();
    // Sem conversa nenhuma, abre direto um chat novo com a saudação.
    // Com conversas, mostra a lista de recentes primeiro.
    if (conversations.length === 0) {
      startNewChat();
    } else {
      setView("list");
    }
  };

  const openConversation = (conversationId: string) => {
    if (parkedInputRef.current?.conversationId === conversationId) {
      setInput(parkedInputRef.current.text);
      parkedInputRef.current = null;
    }
    setActiveId(conversationId);
    setView("chat");
    // Trocar de conversa NÃO descarta o "Tentar de novo" da
    // anterior: ele fica guardado na conversa dele e reaparece ao
    // voltar — só não é mostrado aqui, para não colar resposta na
    // conversa errada.
    clearError();
  };

  const sendMessage = async (
    rawText: string,
    image?: BinoCompressedImage,
    options?: { fromComposer?: boolean },
  ): Promise<boolean> => {
    const caption = rawText.trim();
    // Com foto, a legenda é opcional; sem foto, texto vazio não vai.
    // Drenagem da fila em andamento conta como envio (flushPending
    // marca sending), mas a trava pelo ref vale já no mesmo instante,
    // antes de a tela atualizar: pergunta nova não fura a fila.
    if (
      (!caption && !image) ||
      sending ||
      flushingRef.current ||
      !active ||
      !userId
    ) {
      return false;
    }
    const text = caption || "[Foto]";
    fecharGlossario();
    const onlineNow = isOnlineNow();

    setError(null);
    setErrorTitle(null);
    setSecondaryError(null);
    secondaryErrorForRef.current = null;
    if (options?.fromComposer !== false) {
      setInput("");
      // Ao enviar, o teclado fecha.
      inputRef.current?.blur();
    }
    // A prévia sai do composer só quando o envio foi aceito — e só
    // a foto que foi enviada, nunca um anexo de outra conversa.
    if (image) {
      if (attachedImage?.image.payload.data === image.payload.data) {
        clearAttachedImage();
      }
      setAttachMenuFor(null);
    }
    const priorMessages = active.messages;
    const transitionsAtSendStart = onlineTransitionsRef.current;
    // Fila ou retry aguardando nesta conversa: entra atrás, em
    // ordem, sem apagar o retry de quem veio antes.
    const queueBehind =
      onlineNow &&
      (hasQueuedForConversation(active.id) ||
        failedSendsRef.current.some(
          (entry) => entry.conversationId === active.id,
        ));
    const userMessage: BinoChatMessage = {
      ...newMessage("user", text, !onlineNow || queueBehind),
      ...(image
        ? { imageUrl: image.dataUrl, imageAttached: true }
        : {}),
    };
    updateConversation(active.id, (chat) => ({
      ...chat,
      title: chat.messages.some((message) => message.role === "user")
        ? chat.title
        : caption
          ? titleFromMessage(caption)
          : "Foto",
      messages: [...chat.messages, userMessage],
    }));

    if (!onlineNow || queueBehind) {
      const queuedBeforeQueue = queuedMessageIds(active.id);
      const queued = queueBinoMessageForChat(
        userId,
        active.id,
        text,
        undefined,
        userMessage.id,
        image ? { image: image.payload } : undefined,
      );
      refreshPendingQueue(userId);
      if (!queued) {
        // Não coube guardar: não promete envio automático — avisa e
        // deixa o "Tentar de novo" com a pergunta (e a foto junto).
        updateConversation(active.id, (chat) => ({
          ...chat,
          messages: chat.messages.map((message) =>
            message.id === userMessage.id
              ? { ...message, pending: false }
              : message,
          ),
        }));
        upsertFailedSend({
          conversationId: active.id,
          text,
          history: historyForBino(priorMessages),
          image: image?.payload,
          imageAttached: Boolean(image),
          messageId: userMessage.id,
          queuedBeforeMessageIds: [...queuedBeforeQueue],
          error: QUEUE_FULL_NOTICE,
        });
      } else {
        // Com sinal, a pergunta nova é ação explícita do motorista:
        // drena a fila em ordem em vez de travar a conversa em
        // "Aguardando envio" sem nenhuma ação na tela. (A drenagem
        // automática logo após a falha continua proibida: aquela
        // sim poderia ser resposta perdida e cota em dobro.)
        flushQueueIfOnline();
      }
      return true;
    }

    const queuedBefore = queuedMessageIds(active.id);
    beginDirectSending();
    const controller = new AbortController();
    abortRef.current = controller;
    setCanStop(true);
    try {
      // O Bino lembra da conversa: o histórico vai junto.
      const { reply, proposal, skillProposal, batchProposal, summary } = image
        ? await callBinoImage(
            image.payload,
            caption || undefined,
            historyForBino(priorMessages),
            controller.signal,
          )
        : await callBinoChatWithProposal(
            text,
            historyForBino(priorMessages),
            controller.signal,
          );
      const replyId = appendReply(active.id, reply, {
        proposal,
        skillProposal,
        batchProposal,
        summary,
      });
      // Pergunta guardada atrás deste envio sai agora, com contexto.
      if (typeof navigator !== "undefined" && navigator.onLine) {
        void flushPending({
          conversationId: active.id,
          userText: text,
          userMessageId: userMessage.id,
          replyText: reply,
          replyId,
        });
      }
    } catch (error_) {
      const friendly = friendlyBinoError(error_);
      if (deletedConversationIdsRef.current.has(active.id)) {
        // Conversa apagada durante a chamada: nada volta.
      } else if (friendly === BINO_PENDING_NOTICE) {
        const queued = queueBinoMessageForChat(
          userId,
          active.id,
          text,
          undefined,
          userMessage.id,
          {
            queuedBeforeMessageIds: queuedBefore,
            ...(image ? { image: image.payload } : {}),
          },
        );
        refreshPendingQueue(userId);
        if (queued) {
          updateConversation(active.id, (chat) => ({
            ...chat,
            messages: chat.messages.map((message) =>
              message.id === userMessage.id
                ? { ...message, pending: true }
                : message,
            ),
          }));
          // Entra no snapshot dos retries mais novos desta
          // conversa: ela estava antes deles na ordem.
          setFailedSends((current) =>
            current.map((entry) =>
              entry.conversationId === active.id
                ? {
                    ...entry,
                    queuedBeforeMessageIds: [
                      ...new Set([
                        ...(entry.queuedBeforeMessageIds ?? []),
                        userMessage.id,
                      ]),
                    ],
                  }
                : entry,
            ),
          );
          if (onlineTransitionsRef.current === transitionsAtSendStart) {
            flushDeferredRef.current = {
              excludeConversationId: active.id,
              queuedBeforeMessageIds: [...queuedBefore],
            };
          }
          flushQueueIfOnline(transitionsAtSendStart);
        } else {
          flushDeferredRef.current = {
            excludeConversationId: active.id,
            queuedBeforeMessageIds: [...queuedBefore],
          };
          upsertFailedSend({
            conversationId: active.id,
            text,
            history: historyForBino(priorMessages),
            image: image?.payload,
            imageAttached: Boolean(image),
            messageId: userMessage.id,
            queuedBeforeMessageIds: [...queuedBefore],
            error: QUEUE_FULL_NOTICE,
          });
        }
      } else if (isTerminalImageError(error_)) {
        // Foto que o servidor recusou de vez: sem "Tentar de novo"
        // da mesma foto; a bolha continua e o que estava atrás
        // drena no fim do envio.
        showError("Não consegui responder", friendly);
        flushDeferredRef.current = {};
      } else {
        // Inclui limite diário (429): nunca enfileira para reenvio
        // automático — fica só o "Tentar de novo" manual desta
        // mensagem (com a foto), sem apagar retry de outra.
        flushDeferredRef.current = {
          excludeConversationId: active.id,
          queuedBeforeMessageIds: [...queuedBefore],
        };
        upsertFailedSend({
          conversationId: active.id,
          text,
          history: historyForBino(priorMessages),
          image: image?.payload,
          imageAttached: Boolean(image),
          messageId: userMessage.id,
          queuedBeforeMessageIds: [...queuedBefore],
          error: friendly,
        });
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setCanStop(false);
      }
      endDirectSending();
    }
    return true;
  };

  // Parar: cancela o pedido em andamento e libera a tela. A pergunta
  // continua na conversa e ganha o "Tentar de novo".
  const stopGenerating = () => {
    abortRef.current?.abort();
  };

  const copyReply = async (message: BinoChatMessage) => {
    try {
      await copyText(stripBinoMarkdown(message.text));
      setCopiedMessageId(message.id);
      react("sucesso");
      window.setTimeout(
        () =>
          setCopiedMessageId((current) =>
            current === message.id ? null : current,
          ),
        2000,
      );
    } catch {
      setError("Não consegui copiar agora. Segura na resposta pra selecionar o texto.");
    }
  };

  const rateReply = (messageId: string, feedback: "gostei" | "nao-gostei") => {
    if (!active) return;
    const marking =
      active.messages.find((message) => message.id === messageId)?.feedback !==
      feedback;
    if (marking) react(feedback === "gostei" ? "comemorando" : "confuso");
    updateConversation(active.id, (chat) => ({
      ...chat,
      messages: chat.messages.map((message) =>
        message.id === messageId
          ? {
              ...message,
              feedback: message.feedback === feedback ? undefined : feedback,
            }
          : message,
      ),
    }));
  };

  // Cartão de ação (lançamento, habilidade ou lote): confirmar/cancelar/
  // desfazer mexem só na mensagem dona do cartão, na conversa dela
  // (chat cheio ou miniatura). Cartão nunca entra em fila offline:
  // sem sinal, ele mostra o erro e espera o próximo toque.
  const patchCardMessage = (
    conversationId: string,
    messageId: string,
    patch: Partial<BinoChatMessage>,
    // Identidade do cartão que gerou o patch: se a resposta foi
    // refeita e o cartão trocou no meio, o patch antigo (ex.: o
    // sucesso de um confirmar) nunca marca a proposta nova.
    expectedIdempotencyKey?: string,
  ) => {
    updateConversation(conversationId, (chat) => ({
      ...chat,
      messages: chat.messages.map((message) =>
        message.id === messageId &&
        (expectedIdempotencyKey === undefined ||
          message.proposal?.idempotencyKey === expectedIdempotencyKey ||
          message.skillProposal?.idempotencyKey === expectedIdempotencyKey ||
          message.batchProposal?.idempotencyKey === expectedIdempotencyKey)
          ? { ...message, ...patch }
          : message,
      ),
    }));
  };

  const patchBatchDrafts = (
    conversationId: string,
    message: BinoChatMessage,
    drafts: BinoBatchItemDraft[],
  ) => {
    patchCardMessage(
      conversationId,
      message.id,
      {
        batchDrafts: drafts,
        batchDraftsKey: message.batchProposal?.idempotencyKey,
      },
      message.batchProposal?.idempotencyKey,
    );
  };

  const confirmCard = async (
    conversationId: string,
    message: BinoChatMessage,
    fullTankChoice?: boolean,
    kmCurrentChoice?: number,
    // Lote já editado no cartão (valores/tanque/km exibidos): é
    // exatamente este lote que vai pro servidor.
    batchChoice?: BinoBatchProposal,
  ) => {
    const skill = message.skillProposal;
    const batch = message.batchProposal
      ? (batchChoice ?? message.batchProposal)
      : undefined;
    if (!message.proposal && !skill && !batch) return;
    // Lote editado de outro cartão nunca confirma neste.
    if (
      batch &&
      batch.idempotencyKey !== message.batchProposal?.idempotencyKey
    ) {
      return;
    }
    if (
      batch?.items.some(
        (item) =>
          item.kind === "abastecimento" &&
          (item.fullTank === undefined || !item.kmCurrent),
      )
    ) {
      return;
    }
    // Escolha do cartão (tanque cheio/parcial e km do painel) entra
    // na proposta que vai pro servidor e fica guardada no cartão.
    const proposal: BinoProposal | undefined = message.proposal
      ? message.proposal.kind === "abastecimento"
        ? {
            ...message.proposal,
            ...(fullTankChoice !== undefined
              ? { fullTank: fullTankChoice }
              : {}),
            ...(kmCurrentChoice !== undefined && kmCurrentChoice > 0
              ? { kmCurrent: kmCurrentChoice }
              : {}),
          }
        : message.proposal
      : undefined;
    if (
      proposal?.kind === "abastecimento" &&
      (proposal.fullTank === undefined || !proposal.kmCurrent)
    ) {
      return;
    }
    const cardKey = (proposal ?? skill ?? batch)?.idempotencyKey;
    const unknownNotice = skill?.name === "fechar_viagem"
      ? BINO_CLOSE_SKILL_UNKNOWN_NOTICE
      : skill
      ? BINO_SKILL_UNKNOWN_NOTICE
      : batch
        ? BINO_BATCH_UNKNOWN_NOTICE
        : BINO_PROPOSAL_UNKNOWN_NOTICE;
    const offlineNotice = skill?.name === "fechar_viagem"
      ? BINO_CLOSE_SKILL_OFFLINE_NOTICE
      : skill
      ? BINO_SKILL_OFFLINE_NOTICE
      : batch
        ? BINO_BATCH_OFFLINE_NOTICE
        : BINO_PROPOSAL_OFFLINE_NOTICE;
    if (
      message.proposalStatus === "salvando" ||
      message.proposalStatus === "salvo" ||
      message.proposalStatus === "cancelado" ||
      message.proposalStatus === "desfeito" ||
      message.proposalStatus === "recusado"
    ) {
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      // Nada foi enviado agora. Se uma tentativa anterior já tinha
      // resultado desconhecido, ele continua desconhecido — não
      // vira "não lancei/abri nada" só porque o sinal caiu de novo.
      patchCardMessage(
        conversationId,
        message.id,
        message.proposalUncertain
          ? {
              // O lote editado fica guardado no cartão mesmo sem
              // sinal: reabrir o app não perde a correção.
              ...(batch ? { batchProposal: batch } : {}),
              proposalStatus: "erro",
              proposalUncertain: true,
              proposalError: unknownNotice,
            }
          : {
              ...(batch ? { batchProposal: batch } : {}),
              proposalStatus: "erro",
              proposalUncertain: undefined,
              proposalError: offlineNotice,
            },
        cardKey,
      );
      return;
    }
    const ownerId = userId;
    patchCardMessage(
      conversationId,
      message.id,
      {
        proposal,
        ...(batch ? { batchProposal: batch } : {}),
        proposalStatus: "salvando",
        proposalError: undefined,
      },
      cardKey,
    );
    try {
      let preservedCard: {
        proposal?: BinoProposal;
        batchProposal?: BinoBatchProposal;
      } | null = null;
      let preservedLost = false;
      let attachmentWarning: string | undefined;
      const savedPatch: Partial<BinoChatMessage> = batch
        ? {
            savedRecord: undefined,
            savedRecords: (await confirmBinoBatch(batch)).records,
          }
        : await (async (): Promise<Partial<BinoChatMessage>> => {
            if (proposal) {
              const result = await confirmBinoProposal(proposal);
              if (result.attachmentLinked === false) {
                attachmentWarning =
                  "O lançamento entrou, mas a foto guardada não ficou vinculada como comprovante. Se precisar dela aqui, me manda a foto de novo.";
              }
              return { savedRecord: result.record };
            }
            const result = await confirmBinoSkill(
              skill as BinoSkillProposal,
            );
            if (result.proposal || result.batchProposal) {
              preservedCard = {
                ...(result.proposal ? { proposal: result.proposal } : {}),
                ...(result.batchProposal
                  ? { batchProposal: result.batchProposal }
                  : {}),
              };
            }
            preservedLost = result.preservedLost === true;
            return { savedRecord: result.record };
          })();
      // Trocou de conta no meio: a ação foi da conta que confirmou,
      // mas o cartão dela não entra na conversa da nova.
      if (userIdRef.current !== ownerId) return;
      patchCardMessage(
        conversationId,
        message.id,
        {
          proposalStatus: "salvo",
          proposalUncertain: undefined,
          ...savedPatch,
          proposalError: attachmentWarning,
        },
        cardKey,
      );
      if (preservedCard) {
        // Viagem abriu e o lançamento guardado volta como cartão
        // novo, já na viagem nova: nada dele entra sem esse
        // segundo toque.
        appendReply(
          conversationId,
          "Viagem aberta. Trouxe aquele lançamento que estava guardado, já na viagem nova. Confere o cartão aí embaixo e confirma se estiver certo — nada entrou ainda.",
          preservedCard,
        );
      } else if (preservedLost) {
        appendReply(
          conversationId,
          "Viagem aberta. Aquele lançamento que estava guardado não deu para recuperar, então me pede ele de novo que eu monto o cartão na viagem nova.",
        );
      }
      const fuelingTripId =
        proposal?.kind === "abastecimento"
          ? proposal.tripId
          : batch?.items.some((item) => item.kind === "abastecimento")
            ? batch.tripId
            : undefined;
      if (fuelingTripId && ownerId) {
        // Média/rateio recalculam já, sem esperar outra tela.
        await reprocessFuelingsForTrip({
          userId: ownerId,
          tripId: fuelingTripId,
        }).catch(() => undefined);
      }
      refreshAppData();
      // Cartão confirmado: o Bino único do cabeçalho comemora.
      react("comemorando");
    } catch (error_) {
      if (userIdRef.current !== ownerId) return;
      // Recusa definitiva: motivo na tela, sem "Tentar de novo"
      // inútil. Erro passageiro continua com retry. Mas se uma
      // tentativa anterior já ficou incerta, uma falha nova que não
      // prova que nada gravou (ex.: login vencido no retry, viagem
      // que fechou depois) NÃO limpa a incerteza: a primeira pode
      // ter lançado. Provam que nada gravou: recusa de validação
      // do próprio lançamento e as recusas do RPC de viagem
      // encerrada/não encontrada — ele só as devolve quando não
      // existe registro com esse id (se tivesse gravado, a
      // repetição devolveria already_saved). Na habilidade vale o
      // mesmo: o servidor confere a repetição idempotente antes
      // de recusar por veículo/viagem aberta/conflito/dados, e
      // habilidade_invalida nem passa da validação — se a 1ª
      // tentativa tivesse aberto, o retry devolveria already_saved
      // ou passaria na mesma validação.
      const reasonCode =
        error_ instanceof BinoChatError ? error_.reasonCode : undefined;
      const provesNothingSaved =
        reasonCode === "valor_invalido" ||
        reasonCode === "categoria_invalida" ||
        reasonCode === "conflito_lancamento" ||
        reasonCode === "proposta_invalida" ||
        reasonCode === "viagem_encerrada" ||
        reasonCode === "viagem_nao_encontrada" ||
        reasonCode === "veiculo_com_viagem_aberta" ||
        reasonCode === "veiculo_nao_encontrado" ||
        reasonCode === "conflito_habilidade" ||
        reasonCode === "dados_invalidos" ||
        reasonCode === "habilidade_invalida" ||
        // Lote: mesma lógica — recusa definitiva só vem quando
        // nada do lote gravou (se tivesse gravado, a repetição
        // devolveria already_saved com os registros).
        reasonCode === "conflito_lote" ||
        reasonCode === "cartao_antigo" ||
        reasonCode === "lote_invalido" ||
        // Fechar viagem e comprovante: o servidor confere a
        // repetição idempotente antes dessas recusas, então elas
        // provam que este cartão não fechou nem lançou nada.
        reasonCode === "planejados_mudaram" ||
        reasonCode === "km_chegada_menor" ||
        reasonCode === "viagem_sem_frete" ||
        reasonCode === "frete_ativo_conflito" ||
        reasonCode === "fechamento_desfeito" ||
        reasonCode === "viagem_mudou" ||
        reasonCode === "comprovante_indisponivel";
      const stillUncertain =
        isUncertainBinoProposalError(error_) ||
        (message.proposalUncertain === true && !provesNothingSaved);
      patchCardMessage(
        conversationId,
        message.id,
        {
          proposalStatus:
            isDefinitiveBinoProposalError(error_) && !stillUncertain
              ? "recusado"
              : "erro",
          // Falha depois do envio sem recusa do servidor: pode ter
          // lançado. O cartão perde o Cancelar e fica só com o
          // "Tentar de novo" idempotente.
          proposalUncertain: stillUncertain ? true : undefined,
          proposalError: friendlyBinoError(error_),
        },
        cardKey,
      );
    }
  };

  const cancelCard = (conversationId: string, message: BinoChatMessage) => {
    if (
      message.proposalStatus === "salvando" ||
      message.proposalStatus === "salvo" ||
      // Resultado desconhecido não se cancela: pode ter entrado.
      message.proposalUncertain
    ) {
      return;
    }
    const cancelKey =
      message.proposal?.idempotencyKey ??
      message.skillProposal?.idempotencyKey ??
      message.batchProposal?.idempotencyKey;
    const cancelVersion =
      message.proposal?.version ??
      message.skillProposal?.version ??
      message.batchProposal?.version ??
      1;
    if (cancelKey) {
      void cancelBinoProposal(cancelKey, cancelVersion).catch(() => {
        // Cancelamento local já vale na tela; a proposta canônica
        // vence sozinha ou é substituída pelo próximo cartão.
      });
    }
    patchCardMessage(
      conversationId,
      message.id,
      {
        proposalStatus: "cancelado",
        proposalUncertain: undefined,
        proposalError: undefined,
      },
      cancelKey,
    );
  };

  const undoCard = async (
    conversationId: string,
    message: BinoChatMessage,
  ) => {
    const cardKey =
      message.proposal?.idempotencyKey ??
      message.skillProposal?.idempotencyKey ??
      message.batchProposal?.idempotencyKey;
    if (
      message.proposalStatus !== "salvo" ||
      (!message.savedRecord && !message.savedRecords?.length) ||
      undoingProposalIds.has(message.id)
    ) {
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      // Antes do envio dá para afirmar; falha depois de enviar usa
      // a frase de resultado desconhecido da lib.
      patchCardMessage(
        conversationId,
        message.id,
        {
          proposalError: message.skillProposal?.name === "fechar_viagem"
            ? "Sem sinal agora, então não desfiz o fechamento. Tenta de novo quando o sinal voltar."
            : message.skillProposal
            ? "Sem sinal agora, então não desfiz a abertura. Tenta de novo quando o sinal voltar."
            : message.batchProposal
              ? "Sem sinal agora, então não desfiz esses lançamentos. Tenta de novo quando o sinal voltar."
              : "Sem sinal agora, então não desfiz nada. Tenta de novo quando o sinal voltar.",
        },
        cardKey,
      );
      return;
    }
    const ownerId = userId;
    setUndoingProposalIds((current) => new Set(current).add(message.id));
    try {
      let batchUndoResult: Awaited<ReturnType<typeof undoBinoBatch>> | null =
        null;
      if (message.batchProposal && message.savedRecords?.length) {
        batchUndoResult = await undoBinoBatch(message.savedRecords);
      } else if (message.skillProposal && message.savedRecord) {
        await undoBinoSkill(
          message.savedRecord,
          message.skillProposal.name,
        );
      } else if (message.savedRecord) {
        await undoBinoRecord(message.savedRecord);
      } else {
        return;
      }
      if (userIdRef.current !== ownerId) return;
      const reprocessTripIds = new Set<string>();
      if (message.proposal?.kind === "abastecimento") {
        reprocessTripIds.add(message.proposal.tripId);
      }
      if (batchUndoResult?.needsReprocess) {
        for (const tripId of batchUndoResult.tripIds ??
          (batchUndoResult.tripId ? [batchUndoResult.tripId] : [])) {
          reprocessTripIds.add(tripId);
        }
        if (reprocessTripIds.size === 0 && message.batchProposal) {
          reprocessTripIds.add(message.batchProposal.tripId);
        }
      } else if (
        message.batchProposal?.items.some(
          (item) =>
            item.kind === "abastecimento" || item.kind === "frete",
        )
      ) {
        // Resposta antiga sem metadados: frete removido também pode
        // mudar o km inicial usado no rateio.
        reprocessTripIds.add(message.batchProposal.tripId);
      }
      if (ownerId) {
        await Promise.all(
          [...reprocessTripIds].map((tripId) =>
            reprocessFuelingsForTrip({ userId: ownerId, tripId }).catch(
              () => undefined,
            ),
          ),
        );
      }
      patchCardMessage(
        conversationId,
        message.id,
        {
          proposalStatus: "desfeito",
          proposalUncertain: undefined,
          proposalError: undefined,
        },
        cardKey,
      );
      refreshAppData();
    } catch (error_) {
      if (userIdRef.current !== ownerId) return;
      // Continua "salvo": o registro segue lá (inclusive na recusa
      // definitiva de viagem com lançamentos — tirando os
      // lançamentos, desfazer volta a valer) e o Desfazer continua
      // ali para tentar de novo.
      patchCardMessage(
        conversationId,
        message.id,
        {
          proposalError: friendlyBinoError(error_),
        },
        cardKey,
      );
    } finally {
      setUndoingProposalIds((current) => {
        const next = new Set(current);
        next.delete(message.id);
        return next;
      });
    }
  };

  // Refazer / mais curta: reenvia a pergunta que gerou esta resposta,
  // com a instrução junto, e troca o texto desta bolha. Sem bolha nova.
  const regenerateReply = async (
    message: BinoChatMessage,
    mode: "refazer" | "mais-curta",
  ) => {
    if (!active || sending || flushingRef.current || !userId || !online) return;
    const index = active.messages.findIndex((entry) => entry.id === message.id);
    const question = [...active.messages.slice(0, index)]
      .reverse()
      .find((entry) => entry.role === "user");
    if (!question) return;
    const questionImage = question.imageAttached
      ? binoImagePayloadFromDataUrl(question.imageUrl)
      : undefined;
    if (question.imageAttached && !questionImage) {
      // A foto não coube guardada neste celular: refazer só com o
      // texto fingiria que eu olhei de novo. Peço a foto outra vez.
      setError(
        "Não guardei essa foto neste celular, então não consigo refazer olhando pra ela. Manda a foto de novo pra mim.",
      );
      return;
    }
    const prior = active.messages.slice(
      0,
      active.messages.findIndex((entry) => entry.id === question.id),
    );
    const instruction =
      mode === "mais-curta"
        ? "\n\n(Responde de novo, bem mais curto e direto.)"
        : "\n\n(Refaça sua resposta, de outro jeito.)";
    beginDirectSending();
    const controller = new AbortController();
    abortRef.current = controller;
    setCanStop(true);
    try {
      const questionCaption =
        question.text === "[Foto]" && question.imageAttached
          ? ""
          : question.text;
      const { reply, proposal, skillProposal, batchProposal, summary } = questionImage
        ? await callBinoImage(
            questionImage,
            `${questionCaption}${instruction}`.trim(),
            historyForBino(prior),
            controller.signal,
          )
        : await callBinoChatWithProposal(
            `${question.text}${instruction}`,
            historyForBino(prior),
            controller.signal,
          );
      updateConversation(active.id, (chat) => ({
        ...chat,
        messages: chat.messages.map((entry) => {
          if (entry.id !== message.id) return entry;
          // Resposta refeita não carrega cartão pendente da versão
          // anterior (o texto novo pode dizer outra coisa); cartão
          // já lançado, em salvamento ou com resultado desconhecido
          // continua, porque o registro existe (ou pode existir) de
          // verdade — trocar agora perderia o Desfazer ou marcaria
          // a proposta nova com o destino da antiga.
          const keepCard =
            entry.proposalStatus === "salvo" ||
            entry.proposalStatus === "desfeito" ||
            entry.proposalStatus === "salvando" ||
            (entry.proposalStatus === "erro" &&
              entry.proposalUncertain === true);
          return {
            ...entry,
            text: reply,
            feedback: undefined,
            // O resumo troca junto do texto, mesmo quando o cartão
            // de ação fica: ele é só leitura da resposta nova.
            summary,
            ...(keepCard
              ? {}
              : proposal || skillProposal || batchProposal
                ? {
                    // A resposta refeita pode trazer cartão novo
                    // (lançamento, habilidade ou lote): ele entra
                    // pendente no lugar do anterior.
                    proposal,
                    skillProposal,
                    batchProposal,
                    proposalStatus: "pendente" as const,
                    proposalUncertain: undefined,
                    savedRecord: undefined,
                    savedRecords: undefined,
                    proposalError: undefined,
                  }
                : {
                    proposal: undefined,
                    skillProposal: undefined,
                    batchProposal: undefined,
                    proposalStatus: undefined,
                    proposalUncertain: undefined,
                    savedRecord: undefined,
                    savedRecords: undefined,
                    proposalError: undefined,
                  }),
          };
        }),
      }));
      setTypingMessageId(message.id);
    } catch (error_) {
      setError(friendlyBinoError(error_));
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setCanStop(false);
      }
      endDirectSending();
    }
  };

  // "Tentar de novo" reenvia a mesma pergunta, sem duplicar a
  // mensagem do usuário: só a resposta é pedida outra vez. Cada
  // botão reenvia a SUA mensagem, na conversa dela, sem trocar a
  // conversa ativa da tela — resposta de retry antigo não arranca
  // o motorista da conversa onde ele está (nem da gravação dela).
  const retrySend = async (failedSend: FailedSend) => {
    if (sending || flushingRef.current || !userId) return;
    isOnlineNow();
    // Retry mais antigo da mesma conversa primeiro: reenviar o de
    // trás antes inverteria a ordem das respostas.
    const earlier = failedSendsRef.current.find(
      (entry) =>
        entry.conversationId === failedSend.conversationId &&
        entry.messageId !== failedSend.messageId,
    );
    const isFirst =
      failedSendsRef.current.find(
        (entry) => entry.conversationId === failedSend.conversationId,
      )?.messageId === failedSend.messageId;
    if (earlier && !isFirst) return;
    if (!conversations.some((chat) => chat.id === failedSend.conversationId)) {
      removeFailedSend(failedSend.messageId);
      showError("Não consegui responder", "Essa conversa não existe mais.");
      return;
    }
    setError(null);
    setErrorTitle(null);
    setSecondaryError(null);
    secondaryErrorForRef.current = null;
    const transitionsAtSendStart = onlineTransitionsRef.current;
    const queuedBefore = failedSend.queuedBeforeMessageIds
      ? new Set(failedSend.queuedBeforeMessageIds)
      : queuedMessageIds(failedSend.conversationId);
    const retryChat = conversations.find(
      (chat) => chat.id === failedSend.conversationId,
    );
    // Item ainda na fila (falha recuperável na drenagem): o retry
    // manual assume ele — sai da fila para não enviar em dobro.
    const ownQueued = listPendingBinoMessages(userId).find(
      (item) =>
        item.conversationId === failedSend.conversationId &&
        (item.messageId ?? item.queueId) === failedSend.messageId,
    );
    // Bolha dona: retry legado guarda o id da fila, que não é a
    // bolha — resolve a primeira pendente correspondente para não
    // deixar "Aguardando envio" preso depois da resposta.
    const bubbleId =
      failedSend.bubbleId ??
      (failedSend.messageId &&
      retryChat?.messages.some((message) => message.id === failedSend.messageId)
        ? failedSend.messageId
        : retryChat?.messages.find(
            (message) =>
              message.pending &&
              (failedSend.audio
                ? Boolean(message.audioUrl)
                : failedSend.image || failedSend.imageAttached
                  ? Boolean(message.imageAttached)
                  : message.text === failedSend.text),
          )?.id);
    if (ownQueued) {
      // Sem confirmar a remoção gravada, NÃO envia: a entrada
      // continuaria na fila e a drenagem enviaria de novo no
      // mesmo clique (resposta e cota em dobro).
      if (!removePendingBinoMessage(userId, ownQueued)) {
        refreshPendingQueue(userId);
        upsertFailedSend({
          ...failedSend,
          error:
            "Não consegui tirar essa pergunta da fila neste celular. Libera espaço e tenta de novo.",
        });
        return false;
      }
      refreshPendingQueue(userId);
      setMessagePending(failedSend.conversationId, bubbleId, false);
    }
    // Entrada persistida assumida pelo retry: se falhar de novo,
    // ela volta para a fila na posição original (com o bloqueio
    // só-manual quando for limite diário) — senão reabrir o app
    // perde a pergunta/áudio e quem estava atrás drena sem ela.
    const restorePersistedEntry = (manualOnly: boolean) => {
      if (!ownQueued) return;
      queueBinoMessageForChat(
        userId,
        failedSend.conversationId,
        failedSend.text,
        failedSend.audio,
        ownQueued.messageId,
        {
          queuedBeforeMessageIds: queuedBefore,
          manualOnly,
          queueId: ownQueued.queueId,
          ...(failedSend.image ? { image: failedSend.image } : {}),
          ...(failedSend.imageAttached ? { imageAttached: true } : {}),
        },
      );
      refreshPendingQueue(userId);
    };
    const olderQueued = listPendingBinoMessages(userId).filter((item) => {
      const identity = item.messageId ?? item.queueId;
      return (
        item.conversationId === failedSend.conversationId &&
        identity !== failedSend.messageId &&
        (!failedSend.queuedBeforeMessageIds ||
          (identity !== undefined && queuedBefore.has(identity)))
      );
    });
    if (olderQueued.length > 0) {
      // Retry não fura pergunta mais antiga ainda na fila: entra
      // atrás dela (se couber agora) e a drenagem sai em ordem.
      const queued = queueBinoMessageForChat(
        userId,
        failedSend.conversationId,
        failedSend.text,
        failedSend.audio,
        failedSend.messageId,
        {
          queuedBeforeMessageIds: queuedBefore,
          ...(failedSend.image ? { image: failedSend.image } : {}),
          ...(failedSend.imageAttached ? { imageAttached: true } : {}),
        },
      );
      refreshPendingQueue(userId);
      if (queued) {
        setMessagePending(failedSend.conversationId, bubbleId, true);
        removeFailedSend(failedSend.messageId);
        // Posição dela entra no snapshot dos retries mais novos.
        if (failedSend.messageId) {
          const ownId = failedSend.messageId;
          setFailedSends((current) =>
            current.map((entry) =>
              entry.conversationId === failedSend.conversationId
                ? {
                    ...entry,
                    queuedBeforeMessageIds: [
                      ...new Set([
                        ...(entry.queuedBeforeMessageIds ?? []),
                        ownId,
                      ]),
                    ],
                  }
                : entry,
            ),
          );
        }
      } else {
        upsertFailedSend({ ...failedSend, bubbleId, error: QUEUE_FULL_NOTICE });
      }
      if (typeof navigator !== "undefined" && navigator.onLine) {
        void flushPending();
      }
      return;
    }
    if (!failedSend.image && !failedSend.audio && failedSend.imageAttached) {
      // Foto real cujos bytes se perderam: reenviar "[Foto]"/legenda
      // como texto fingiria que eu olhei. Avisa, limpa o retry e
      // libera quem estava atrás na fila.
      showError(
        "Não consegui responder",
        "Não consegui olhar essa foto que ficou guardada. Manda ela de novo pra mim.",
      );
      removeFailedSend(failedSend.messageId);
      setMessagePending(failedSend.conversationId, bubbleId, false);
      if (typeof navigator !== "undefined" && navigator.onLine) {
        void flushPending();
      }
      return;
    }
    // Histórico recalculado na hora do retry, sem a própria bolha,
    // sem pendentes e sem bolhas de outros retries aguardando.
    const otherFailedIds = new Set(
      failedSendsRef.current
        .map((entry) => entry.messageId)
        .filter((id): id is string => Boolean(id)),
    );
    const retryHistory = historyForBino(
      (retryChat?.messages ?? []).filter(
        (message) =>
          message.id !== failedSend.messageId &&
          message.id !== bubbleId &&
          !otherFailedIds.has(message.id) &&
          !message.pending,
      ),
    );
    beginDirectSending();
    try {
      let seed: DeliveredSeed;
      if (failedSend.image) {
        const { reply, proposal, skillProposal, batchProposal, summary } =
          await callBinoImage(
          failedSend.image,
          failedSend.text === "[Foto]" ? undefined : failedSend.text,
          retryHistory,
        );
        setMessagePending(failedSend.conversationId, bubbleId, false);
        const replyId = appendReply(failedSend.conversationId, reply, {
          proposal,
          skillProposal,
          batchProposal,
          summary,
        });
        seed = {
          conversationId: failedSend.conversationId,
          userText: failedSend.text,
          userMessageId: bubbleId ?? failedSend.messageId,
          replyText: reply,
          replyId,
        };
      } else if (failedSend.audio) {
        const result = await callBinoAudio(failedSend.audio, retryHistory);
        applyTranscript(failedSend.conversationId, bubbleId, result.transcript);
        setMessagePending(failedSend.conversationId, bubbleId, false);
        const replyId = appendReply(failedSend.conversationId, result.reply, {
          proposal: result.proposal,
          skillProposal: result.skillProposal,
          batchProposal: result.batchProposal,
          summary: result.summary,
          voiceAudio: result.voiceAudio,
          voiceFallback: result.voiceFallback,
          voiceFallbackReasonCode: result.voiceFallbackReasonCode,
        });
        seed = {
          conversationId: failedSend.conversationId,
          userText: result.transcript || failedSend.text,
          userMessageId: bubbleId ?? failedSend.messageId,
          replyText: result.reply,
          replyId,
        };
      } else {
        const { reply, proposal, skillProposal, batchProposal, summary } =
          await callBinoChatWithProposal(
          failedSend.text,
          retryHistory,
        );
        setMessagePending(failedSend.conversationId, bubbleId, false);
        const replyId = appendReply(failedSend.conversationId, reply, {
          proposal,
          skillProposal,
          batchProposal,
          summary,
        });
        seed = {
          conversationId: failedSend.conversationId,
          userText: failedSend.text,
          userMessageId: bubbleId ?? failedSend.messageId,
          replyText: reply,
          replyId,
        };
      }
      removeFailedSend(failedSend.messageId);
      if (typeof navigator !== "undefined" && navigator.onLine) {
        void flushPending(seed);
      }
    } catch (error_) {
      const friendly = friendlyBinoError(error_);
      if (deletedConversationIdsRef.current.has(failedSend.conversationId)) {
        removeFailedSend(failedSend.messageId);
      } else if (friendly === BINO_PENDING_NOTICE) {
        // Perda de sinal no retry: vai para a fila offline de
        // verdade, na posição original, e entra no snapshot dos
        // retries mais novos antes de liberar a drenagem.
        const queued = queueBinoMessageForChat(
          userId,
          failedSend.conversationId,
          failedSend.text,
          failedSend.audio,
          failedSend.messageId,
          {
            queuedBeforeMessageIds: queuedBefore,
            ...(failedSend.image ? { image: failedSend.image } : {}),
            ...(failedSend.imageAttached ? { imageAttached: true } : {}),
          },
        );
        refreshPendingQueue(userId);
        if (!queued) {
          upsertFailedSend({ ...failedSend, bubbleId, error: QUEUE_FULL_NOTICE });
          flushDeferredRef.current = {
            excludeConversationId: failedSend.conversationId,
            queuedBeforeMessageIds: [...queuedBefore],
          };
          return;
        }
        setMessagePending(failedSend.conversationId, failedSend.messageId, true);
        removeFailedSend(failedSend.messageId);
        if (failedSend.messageId) {
          const ownId = failedSend.messageId;
          setFailedSends((current) =>
            current.map((entry) =>
              entry.conversationId === failedSend.conversationId
                ? {
                    ...entry,
                    queuedBeforeMessageIds: [
                      ...new Set([
                        ...(entry.queuedBeforeMessageIds ?? []),
                        ownId,
                      ]),
                    ],
                  }
                : entry,
            ),
          );
        }
        if (onlineTransitionsRef.current === transitionsAtSendStart) {
          flushDeferredRef.current = {
            excludeConversationId: failedSend.conversationId,
            queuedBeforeMessageIds: [...queuedBefore],
          };
        }
        flushQueueIfOnline(transitionsAtSendStart);
      } else if (isTerminalAttachmentError(error_)) {
        // Definitivo: sem "Tentar de novo" do mesmo arquivo; o que
        // estava atrás drena no fim, respeitando outros retries.
        removeFailedSend(failedSend.messageId);
        setMessagePending(failedSend.conversationId, failedSend.messageId, false);
        showError("Não consegui responder", friendly);
        flushDeferredRef.current = {};
      } else {
        // Recuperável (incl. limite diário): o retry DESTA
        // mensagem continua, com o aviso novo, sem apagar nem ser
        // apagado pelo retry de outra gravação.
        restorePersistedEntry(
          isDailyLimitError(error_) || Boolean(failedSend.manualOnly),
        );
        upsertFailedSend({
          ...failedSend,
          bubbleId,
          error: friendly,
          manualOnly: isDailyLimitError(error_) || failedSend.manualOnly,
        });
        setMessagePending(failedSend.conversationId, failedSend.messageId, false);
        flushDeferredRef.current = {
          excludeConversationId: failedSend.conversationId,
          queuedBeforeMessageIds: [...queuedBefore],
        };
      }
    } finally {
      endDirectSending();
    }
  };

  const handleSubmit = (event?: React.FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    const attached =
      attachedImage && active && attachedImage.conversationId === active.id
        ? attachedImage.image
        : undefined;
    void sendMessage(input, attached);
  };

  // Escolheu/tir ou a foto: comprime neste celular e mostra a
  // prévia no composer. Nada é enviado ainda — só no toque de
  // enviar, com a legenda que estiver no campo.
  const handleImageFile = async (file: File | undefined) => {
    if (!file || !userId) return;
    const targetConversationId = attachTargetRef.current;
    const ownerId = userId;
    setAttachMenuFor(null);
    setImageProcessing(true);
    let originalUrl: string | undefined;
    try {
      originalUrl = URL.createObjectURL(file);
    } catch {
      originalUrl = undefined;
    }
    try {
      const image = await compressBinoImage(file);
      // Trocou de conta ou apagou a conversa enquanto comprimia:
      // a foto não aparece na conta/conversa errada.
      if (userIdRef.current !== ownerId) {
        if (originalUrl) URL.revokeObjectURL(originalUrl);
        return;
      }
      if (deletedConversationIdsRef.current.has(targetConversationId)) {
        if (originalUrl) URL.revokeObjectURL(originalUrl);
        return;
      }
      revokeAttachedOriginal();
      attachedOriginalRef.current = originalUrl ?? null;
      setAttachedImage({
        image,
        conversationId: targetConversationId,
        ...(originalUrl ? { originalUrl } : {}),
      });
      clearError();
    } catch (error_) {
      if (originalUrl) URL.revokeObjectURL(originalUrl);
      if (userIdRef.current !== ownerId) return;
      showError("Não consegui abrir essa foto", friendlyBinoError(error_));
    } finally {
      setImageProcessing(false);
    }
  };

  const openAttachMenu = (surfaceKind: "chat" | "mini", conversationId: string) => {
    attachTargetRef.current = conversationId;
    setAttachMenuFor((current) => (current === surfaceKind ? null : surfaceKind));
  };

  const stopWarmStream = useCallback(() => {
    warmGenerationRef.current += 1;
    if (warmTimerRef.current !== null) window.clearTimeout(warmTimerRef.current);
    warmTimerRef.current = null;
    warmStreamRef.current?.getTracks().forEach((track) => track.stop());
    warmStreamRef.current = null;
    warmPromiseRef.current = null;
  }, []);
  const keepWarmStream = useCallback((stream: MediaStream) => {
    if (!(stream.getAudioTracks?.() ?? stream.getTracks()).some((track) => track.readyState === "live" && !track.muted)) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    if (warmStreamRef.current && warmStreamRef.current !== stream) {
      warmStreamRef.current.getTracks().forEach((track) => track.stop());
    }
    warmStreamRef.current = stream;
    if (warmTimerRef.current !== null) window.clearTimeout(warmTimerRef.current);
    warmTimerRef.current = window.setTimeout(stopWarmStream, 90000);
  }, [stopWarmStream]);
  const prewarmMic = useCallback(() => {
    if (!userId) return;
    if (warmStreamRef.current !== null || warmPromiseRef.current !== null || mediaStreamRef.current !== null) return;
    if (!navigator.mediaDevices?.getUserMedia || !navigator.permissions?.query) return;
    const generation = warmGenerationRef.current;
    const promise = (async (): Promise<MediaStream | null> => {
      try {
        const permission = await navigator.permissions.query({ name: "microphone" as PermissionName });
        if (permission.state !== "granted" || warmGenerationRef.current !== generation) return null;
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (warmGenerationRef.current !== generation) {
          stream.getTracks().forEach((track) => track.stop());
          return null;
        }
        keepWarmStream(stream);
        return stream;
      } catch {
        return null;
      } finally {
        if (warmPromiseRef.current === promise) warmPromiseRef.current = null;
      }
    })();
    warmPromiseRef.current = promise;
  }, [keepWarmStream, userId]);
  const takeWarmStream = useCallback(async (): Promise<MediaStream | null> => {
    const warm = warmStreamRef.current;
    if ((warm?.getAudioTracks?.() ?? warm?.getTracks() ?? []).some((track) => track.readyState === "live" && !track.muted)) {
      warmStreamRef.current = null;
      if (warmTimerRef.current !== null) window.clearTimeout(warmTimerRef.current);
      warmTimerRef.current = null;
      return warm;
    }
    // Stream quente rejeitada (mutada/encerrada) encerra as
    // trilhas: abandonar a referência deixava o mic aberto sem
    // dono (Codex, PR #381).
    warm?.getTracks().forEach((track) => track.stop());
    warmStreamRef.current = null;
    const pending = warmPromiseRef.current;
    if (pending !== null) {
      // Pré-aquecimento travado não trava o apertar: passado o
      // prazo, quem chamou abre o microfone direto.
      const stream = await Promise.race([
        pending,
        new Promise<null>((resolve) => window.setTimeout(() => {
          // Invalida o pré-aquecimento tardio: quando ele resolver,
          // encerra as próprias trilhas em vez de guardar uma
          // segunda captura aberta (cubic/PR-Agent, PR #381).
          warmGenerationRef.current += 1;
          if (warmPromiseRef.current === pending) warmPromiseRef.current = null;
          resolve(null);
        }, 1500)),
      ]);
      if ((stream?.getAudioTracks?.() ?? stream?.getTracks() ?? []).some((track) => track.readyState === "live" && !track.muted)) {
        if (warmStreamRef.current === stream) warmStreamRef.current = null;
        if (warmTimerRef.current !== null) window.clearTimeout(warmTimerRef.current);
        warmTimerRef.current = null;
        return stream;
      }
      stream?.getTracks().forEach((track) => track.stop());
      if (stream && warmStreamRef.current === stream) warmStreamRef.current = null;
    }
    return null;
  }, []);

  // Caixa/miniatura/chat abertos = intenção de falar: pré-aquece
  // (só com permissão já concedida) pra apertar gravar na hora.
  useEffect(() => {
    if (open || composerOpen) prewarmMic();
  }, [open, composerOpen, prewarmMic]);

  const stopRecordingTracks = useCallback((keepWarm = false) => {
    if (levelRafRef.current !== null) {
      window.cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = null;
    }
    void audioContextRef.current?.close().catch(() => undefined);
    audioContextRef.current = null;
    setRecordingLevels([]);
    setRecordingSilent(false);
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    const stream = mediaStreamRef.current;
    mediaStreamRef.current = null;
    mediaRecorderRef.current = null;
    // Fim da gravação: stream volta quente pra próxima fala sair
    // instantânea; desmontar/trocar de conta para de verdade.
    if (stream && keepWarm) keepWarmStream(stream);
    else stream?.getTracks().forEach((track) => track.stop());
    if (!keepWarm) stopWarmStream();
  }, [keepWarmStream, stopWarmStream]);

  // Para de gravar quando o componente some, para o microfone não ficar
  // aberto sem ninguém ver.
  useEffect(
    () => () => {
      userIdRef.current = null;
      recordingRequestRef.current += 1;
      recordingCancelledRef.current = true;
      stopRecordingTracks(false);
    },
    [stopRecordingTracks],
  );

  // Manda o áudio para o Bino ouvir: a função transcreve, a
  // transcrição entra na bolha e a resposta vem logo abaixo. Sem
  // sinal, o áudio fica na fila offline como uma pergunta de texto.
  const sendAudioMessage = useCallback(
    async (
      conversationId: string,
      messageId: string,
      audio: BinoAudioPayload,
      history: Array<{ role: "user" | "bino"; text: string }>,
    ) => {
      if (!userId) return;
      // O envio vale para a conta que gravou e autorizou: se a conta
      // trocou (ou o componente desmontou) antes de a leitura do
      // arquivo terminar, o áudio não vai com a sessão da outra
      // conta. Fechar só a janela do chat não troca a conta, então
      // o envio já escolhido continua.
      if (userIdRef.current !== userId) return;
      // Conversa apagada (ou tudo apagado) com a leitura pendente:
      // o áudio não é enviado nem enfileirado depois da exclusão.
      if (deletedConversationIdsRef.current.has(conversationId)) return;
      // Gravação nova NÃO apaga o "Tentar de novo" de outra
      // mensagem: retry só sai quando a própria mensagem é
      // entregue, enfileirada, terminal ou descartada.
      setError(null);
      setErrorTitle(null);
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        queueAudioOrFail(conversationId, messageId, audio, history, true);
        return;
      }
      if (
        flushingRef.current ||
        sendingCountRef.current > 0 ||
        failedSendsRef.current.some(
          (entry) =>
            entry.conversationId === conversationId &&
            entry.messageId !== messageId,
        ) ||
        listPendingBinoMessages(userId).some(
          (item) => item.conversationId === conversationId,
        )
      ) {
        // Envio/drenagem em andamento ou fila esperando: o áudio
        // entra atrás e sai em ordem, com a transcrição e a
        // resposta anteriores já no histórico — enviar direto
        // inverteria respostas e perderia o contexto do anterior.
        const queuedBehind = queueAudioOrFail(
          conversationId,
          messageId,
          audio,
          history,
          true,
        );
        // Fila parada por falha anterior, sem envio em andamento:
        // gravar é ação explícita, drena em ordem. Com envio em
        // andamento, quem drena é o fim dele (serialização).
        if (
          queuedBehind &&
          !flushingRef.current &&
          sendingCountRef.current === 0 &&
          typeof navigator !== "undefined" &&
          navigator.onLine
        ) {
          void flushPending();
        }
        return;
      }
      const transitionsAtSendStart = onlineTransitionsRef.current;
      const queuedBefore = queuedMessageIds(conversationId);
      beginDirectSending();
      try {
        const result = await callBinoAudio(audio, history);
        applyTranscript(conversationId, messageId, result.transcript);
        setMessagePending(conversationId, messageId, false);
        const replyId = appendReply(conversationId, result.reply, {
          proposal: result.proposal,
          skillProposal: result.skillProposal,
          batchProposal: result.batchProposal,
          summary: result.summary,
          voiceAudio: result.voiceAudio,
          voiceFallback: result.voiceFallback,
          voiceFallbackReasonCode: result.voiceFallbackReasonCode,
        });
        // Áudio guardado atrás deste sai agora, em ordem e com o
        // contexto desta entrega, mesmo sem salvar ainda.
        if (typeof navigator !== "undefined" && navigator.onLine) {
          void flushPending({
            conversationId,
            userText: result.transcript || "[Áudio]",
            userMessageId: messageId,
            replyText: result.reply,
            replyId,
          });
        }
      } catch (error_) {
        // Apagou a conversa (ou trocou de conta) durante a chamada:
        // nada volta para a fila nem vira retry depois da exclusão.
        if (
          deletedConversationIdsRef.current.has(conversationId) ||
          userIdRef.current !== userId
        ) {
          return;
        }
        const friendly = friendlyBinoError(error_);
        if (friendly === BINO_PENDING_NOTICE) {
          const queued = queueAudioOrFail(
            conversationId,
            messageId,
            audio,
            history,
            true,
            queuedBefore,
          );
          if (queued) {
            // Entra no snapshot dos retries mais novos.
            setFailedSends((current) =>
              current.map((entry) =>
                entry.conversationId === conversationId
                  ? {
                      ...entry,
                      queuedBeforeMessageIds: [
                        ...new Set([
                          ...(entry.queuedBeforeMessageIds ?? []),
                          messageId,
                        ]),
                      ],
                    }
                  : entry,
              ),
            );
          }
          if (!queued || onlineTransitionsRef.current === transitionsAtSendStart) {
            flushDeferredRef.current = {
              excludeConversationId: conversationId,
              queuedBeforeMessageIds: [...queuedBefore],
            };
          }
          if (
            queued &&
            typeof navigator !== "undefined" &&
            navigator.onLine &&
            onlineTransitionsRef.current > transitionsAtSendStart
          ) {
            void flushPending();
          }
        } else if (isTerminalAudioError(error_)) {
          showError("Não consegui responder", friendly);
          setMessagePending(conversationId, messageId, false);
          removeFailedSend(messageId);
          flushDeferredRef.current = {};
        } else {
          // Recuperável (incl. limite diário): retry desta
          // gravação, sem enfileirar automático e sem tocar no
          // retry de outra.
          setMessagePending(conversationId, messageId, false);
          upsertFailedSend({
            conversationId,
            text: "[Áudio]",
            history,
            audio,
            messageId,
            queuedBeforeMessageIds: [...queuedBefore],
            error: friendly,
          });
          flushDeferredRef.current = {
            excludeConversationId: conversationId,
            queuedBeforeMessageIds: [...queuedBefore],
          };
        }
      } finally {
        endDirectSending();
      }
    },
    [
      userId,
      appendReply,
      applyTranscript,
      queueAudioOrFail,
      setMessagePending,
      flushPending,
      beginDirectSending,
      endDirectSending,
      queuedMessageIds,
      setFailedSends,
      upsertFailedSend,
      removeFailedSend,
    ],
  );

  const finishRecording = useCallback(
    (
      chunks: Blob[],
      recordedMimeType: string,
      conversationId: string,
      ownerId: string,
    ) => {
      const mimeType =
        recordedMimeType.split(";")[0] ||
        chunks[0]?.type.split(";")[0] ||
        "audio/webm";
      const blob = new Blob(chunks, { type: mimeType });
      const seconds = Math.max(
        recordingSecondsRef.current,
        recordingStartedAtRef.current
          ? Math.round((Date.now() - recordingStartedAtRef.current) / 1000)
          : 0,
      );
      if (seconds >= 2 && analyserActiveRef.current && analyserSampledRef.current && !analyserGapRef.current && recordingPeakRef.current === 0) {
        if (
          userIdRef.current === ownerId &&
          !deletedConversationIdsRef.current.has(conversationId)
        ) {
          showError(
            "Não ouvi fala nesse áudio",
            "O microfone não captou sua voz e eu não enviei. Grave de novo mais perto ou escreva sua pergunta.",
          );
        }
        return;
      }
      if (blob.size === 0) {
        if (
          userIdRef.current === ownerId &&
          !deletedConversationIdsRef.current.has(conversationId)
        ) {
          showError(
            "Não consegui gravar o áudio",
            "A gravação veio vazia e não foi enviada. Grave de novo ou escreva sua pergunta.",
          );
        }
        return;
      }
      if (
        userIdRef.current !== ownerId ||
        deletedConversationIdsRef.current.has(conversationId)
      ) {
        return;
      }
      // A posição na conversa é reservada JÁ, quando a gravação
      // para: a bolha entra agora e as leituras rodam em série na
      // mesma ordem — FileReader da gravação nova terminar antes
      // não inverte ordem nem histórico.
      const audioMessage: BinoChatMessage = {
        ...newMessage("user", "[Áudio]"),
        audioDurationSeconds: seconds,
      };
      updateConversation(conversationId, (entry) => ({
        ...entry,
        title: entry.messages.some((message) => message.role === "user")
          ? entry.title
          : "Áudio",
        messages: [...entry.messages, audioMessage],
      }));
      const removeBubble = () =>
        updateConversation(conversationId, (entry) => ({
          ...entry,
          messages: entry.messages.filter(
            (message) => message.id !== audioMessage.id,
          ),
        }));
      const readAndSend = () =>
        new Promise<void>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            try {
              if (userIdRef.current !== ownerId) return;
              if (deletedConversationIdsRef.current.has(conversationId)) return;
              if (typeof reader.result !== "string") return;
              const dataUrl = reader.result;
              const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
              const localUrl =
                blob.size <= MAX_AUDIO_DATA_URL_BYTES
                  ? dataUrl
                  : URL.createObjectURL(blob);
              if (localUrl.startsWith("blob:")) {
                const urls =
                  objectUrlsRef.current.get(conversationId) ?? new Set();
                urls.add(localUrl);
                objectUrlsRef.current.set(conversationId, urls);
              }
              const chat = conversationsRef.current.find(
                (entry) => entry.id === conversationId,
              );
              const history = historyForBino(chat?.messages ?? []);
              updateConversation(conversationId, (entry) => ({
                ...entry,
                messages: entry.messages.map((message) =>
                  message.id === audioMessage.id
                    ? { ...message, audioUrl: localUrl }
                    : message,
                ),
              }));
              // Inicia (sem esperar a resposta): a serialização de
              // envio/fila dentro de sendAudioMessage mantém a
              // ordem, e a próxima leitura só começa depois desta
              // iniciação.
              void sendAudioMessage(
                conversationId,
                audioMessage.id,
                { data: base64, mimeType },
                history,
              );
            } finally {
              resolve();
            }
          };
          reader.onerror = () => {
            try {
              if (userIdRef.current !== ownerId) return;
              if (deletedConversationIdsRef.current.has(conversationId)) return;
              removeBubble();
              showError(
                "Não consegui gravar o áudio",
                "Não consegui ler a gravação neste celular. Grave de novo ou escreva sua pergunta.",
              );
            } finally {
              resolve();
            }
          };
          reader.onabort = reader.onerror;
          reader.readAsDataURL(blob);
        });
      const task =
        audioReadPendingRef.current === 0
          ? readAndSend()
          : audioReadChainRef.current.then(readAndSend);
      audioReadPendingRef.current += 1;
      audioReadChainRef.current = task
        .catch(() => undefined)
        .finally(() => {
          audioReadPendingRef.current -= 1;
        });
    },
    [sendAudioMessage, updateConversation],
  );

  // "Parar e enviar": só este caminho envia a gravação.
  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      // Já parou sozinho: nada para enviar, e a autorização não pode
      // ficar presa para a próxima gravação.
      authorizedRecorderRef.current = null;
      stopRecordingTracks(true);
      setRecording(false);
      setPending(false);
      return;
    }
    authorizedRecorderRef.current = recorder;
    authorizedAtRef.current = Date.now();
    setRecordingLocked(false);
    recorder.stop();
    stopRecordingTracks(true);
    setRecording(false);
    setPending(false);
  }, [stopRecordingTracks, setPending]);

  // Descartar: invalida pedido de permissão pendente e joga fora o
  // que já gravou — nada é enviado nem guardado na conversa.
  const cancelRecording = useCallback(() => {
    // Envio já escolhido ("Parar e enviar") não é cancelado por
    // fechar o chat logo depois, antes do evento stop chegar.
    if (authorizedRecorderRef.current !== null) return;
    setRecordingLocked(false);
    recordingRequestRef.current += 1;
    recordingCancelledRef.current = true;
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    stopRecordingTracks();
    setRecording(false);
    setPending(false);
  }, [stopRecordingTracks, setPending]);

  // Sair da tela da conversa (fechar o chat, voltar para a lista ou
  // abrir as configurações) DESCARTA a gravação: o usuário não
  // escolheu enviar, então o áudio não vai ao Google nem fica na
  // fila. Também invalida a permissão do microfone ainda pendente,
  // para a gravação não começar depois, fora da tela. Fica nos
  // handlers que trocam de tela, não num efeito — setState síncrono
  // dentro de useEffect é o que a Codacy aponta como performance.
  const stopRecordingOnLeave = () => {
    cancelRecording();
    stopWarmStream();
  };

  // Trocar de conta (ou sair) durante a gravação cancela o gravador,
  // o timer e a permissão ainda pendente: sem isso, voltar para a
  // lista escondia os controles mas o microfone continuava
  // capturando invisível até o teto de 60 s, na conta de quem
  // entrou depois. O cleanup roda para a conta anterior, antes de
  // qualquer gravação da conta nova. Envio já escolhido ("Parar e
  // enviar") não é cancelado aqui — cancelRecording preserva a
  // autorização, e a guarda de conta na leitura descarta o áudio
  // em vez de enviar com a sessão da outra conta.
  useEffect(() => {
    return () => {
      holdMicRef.current?.cleanup();
      holdMicRef.current = null;
      setHoldMicRecording(false);
      holdSlideArmedRef.current = false;
      setHoldSlide({ dx: 0, dy: 0, cancelArmed: false, lockArmed: false });
      holdLockArmedRef.current = false;
      cancelRecording();
      stopWarmStream();
    };
  }, [userId, cancelRecording, stopWarmStream]);

  const closeChat = () => {
    setFormFocused(false);
    stopRecordingOnLeave();
    stopWarmStream();
    setOpen(false);
  };

  // Sem conversa alvo, grava na ativa (chat cheio). Com alvo, grava
  // na conversa da miniatura — mesmo gravador, mesma transcrição,
  // sem abrir a tela cheia (Daniel, 2026-12-14).
  const startRecording = async (targetConversationId?: string) => {
    if (!mediaLegalSeen()) {
      guardMediaLegal(() => void startRecording(targetConversationId));
      return;
    }
    // Envio escolhido ainda esperando o evento stop: começar outra
    // gravação agora apagaria a autorização e derrubaria o envio.
    // Autorização velha sem evento stop (gravador morreu) não pode
    // travar o microfone pra sempre em silêncio: destrava.
    if (
      authorizedRecorderRef.current !== null &&
      Date.now() - authorizedAtRef.current > 5000 &&
      !recording
    ) {
      authorizedRecorderRef.current = null;
    }
    if (recording || recordingPendingRef.current || authorizedRecorderRef.current !== null || !userId) return;
    if (!targetConversationId && !active) return;
    fecharGlossario();
    const MediaRecorderCtor =
      typeof window !== "undefined" ? window.MediaRecorder : undefined;
    if (!MediaRecorderCtor || !navigator.mediaDevices?.getUserMedia) {
      // Erro de microfone não é erro de envio: sem "Tentar de novo" e
      // sem o título "Não consegui responder".
      showError("Não consegui gravar o áudio", "Este aparelho não grava áudio aqui. Escreve sua pergunta que eu respondo.");
      return;
    }
    const conversationId = targetConversationId ?? (active as BinoConversation).id;
    const ownerId = userId;
    // Gravando, minha voz tocando cala: senão o microfone capta
    // o próprio Bino e a transcrição vem com eco da resposta.
    stopActiveBinoVoice?.();
    clearError();
    // Barra já no apertar: microfone abrindo não é tela vazia.
    setPending(true);
    const requestId = recordingRequestRef.current + 1;
    recordingRequestRef.current = requestId;
    let stream: MediaStream | null = null;
    try {
      // Sem stream quente nem pré-aquecimento em andamento, chama
      // getUserMedia já neste tick — nenhum atraso extra.
      if (warmStreamRef.current !== null || warmPromiseRef.current !== null) {
        stream = await takeWarmStream();
        // Cancelou/saiu enquanto pré-aquecia: não reabre o mic
        // fora de vista (Codex, PR #377).
        if (!stream && recordingRequestRef.current !== requestId) return;
      }
      stream ??= await navigator.mediaDevices.getUserMedia({ audio: true });
      if (recordingRequestRef.current !== requestId) {
        // Saiu da conversa enquanto a permissão estava pendente:
        // solta o microfone e não começa a gravar fora de vista.
        stream.getTracks().forEach((track) => track.stop());
        // Pedido velho não apaga o pending de um pedido novo.
        return;
      }
      const chunks: Blob[] = [];
      const recorder = new MediaRecorderCtor(stream);
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        const authorized = authorizedRecorderRef.current === recorder;
        if (authorized) authorizedRecorderRef.current = null;
        // Evento atrasado de uma gravação cancelada, já com outra
        // gravação em andamento: não é dono dos controles, então
        // não para a gravação nova nem mostra erro nela. (No envio
        // autorizado o ref já foi limpo pelo "Parar e enviar", por
        // isso a exceção do authorized.)
        if (!authorized && mediaRecorderRef.current !== recorder) return;
        if (authorized && !recordingCancelledRef.current) {
          finishRecording(
            chunks,
            recorder.mimeType || "",
            conversationId,
            ownerId,
          );
          return;
        }
        // Parou sem escolha de enviar (trilhas terminaram): limpa a
        // tela e avisa, em vez de fingir que continua gravando.
        stopRecordingTracks();
        setRecording(false);
        setRecordingLocked(false);
        if (!recordingCancelledRef.current) {
          showError(
            "Não consegui gravar o áudio",
            "A gravação parou sozinha e não foi enviada. Grave de novo ou escreva sua pergunta.",
          );
        }
      };
      // Erro do gravador ou trilha encerrada pelo sistema (ligação,
      // mic desconectado): sem handler a barra ficava "gravando"
      // até o teto, sem captar nada (auditoria 2026-12-19).
      let mutedTimer: number | null = null;
      const failRecording = (
        message = "A gravação parou sozinha e não foi enviada. Grave de novo ou escreva sua pergunta.",
      ) => {
        if (mediaRecorderRef.current !== recorder && authorizedRecorderRef.current !== recorder) return;
        if (mutedTimer !== null) window.clearTimeout(mutedTimer);
        mutedTimer = null;
        if (authorizedRecorderRef.current === recorder) authorizedRecorderRef.current = null;
        recordingCancelledRef.current = true;
        holdMicRef.current?.cleanup();
        holdMicRef.current = null;
        setHoldMicRecording(false);
        holdSlideArmedRef.current = false;
        setHoldSlide({ dx: 0, dy: 0, cancelArmed: false, lockArmed: false });
        holdLockArmedRef.current = false;
        stopRecordingTracks();
        setRecording(false);
        setPending(false);
        setRecordingLocked(false);
        showError("Não consegui gravar o áudio", message);
      };
      recorder.onerror = () => failRecording();
      const audioTracks = stream.getAudioTracks?.() ?? stream.getTracks();
      const hasLiveUnmutedTrack = () =>
        audioTracks.some((track) => track.readyState !== "ended" && !track.muted);
      // Trilha mutada pelo sistema grava silêncio de verdade, mesmo
      // com a barra andando (Daniel, 2026-12-19). Uma folga curta
      // cobre troca de rota/Bluetooth; se não voltar, fecha e avisa
      // em vez de fingir que está captando a voz.
      const scheduleMutedFailure = () => {
        if (mutedTimer !== null || hasLiveUnmutedTrack()) return;
        mutedTimer = window.setTimeout(() => {
          mutedTimer = null;
          if (
            mediaRecorderRef.current === recorder &&
            authorizedRecorderRef.current !== recorder &&
            !hasLiveUnmutedTrack()
          ) {
            failRecording(
              "O microfone foi silenciado pelo aparelho e eu não enviei. Fecha o app que estiver usando o microfone e grava de novo.",
            );
          }
        }, 1500);
      };
      audioTracks.forEach((track) => {
        track.onended = () => {
          // Trilha quente encerrada fora de gravação: só solta.
          if (mediaRecorderRef.current !== recorder && authorizedRecorderRef.current !== recorder) {
            if (warmStreamRef.current === stream) stopWarmStream();
            return;
          }
          failRecording();
        };
        track.onmute = () => {
          if (mediaRecorderRef.current !== recorder) return;
          // Invalida já no evento: parar antes do próximo RAF não
          // pode descartar a fala com prova de silêncio velha.
          if (!hasLiveUnmutedTrack()) {
            analyserActiveRef.current = false;
            analyserSampledRef.current = false;
            analyserGapRef.current = true;
            setRecordingSilent(false);
          }
          scheduleMutedFailure();
        };
        track.onunmute = () => {
          if (hasLiveUnmutedTrack() && mutedTimer !== null) {
            window.clearTimeout(mutedTimer);
            mutedTimer = null;
          }
        };
      });
      scheduleMutedFailure();
      mediaRecorderRef.current = recorder;
      mediaStreamRef.current = stream;
      recordingCancelledRef.current = false;
      authorizedRecorderRef.current = null;
      recordingSecondsRef.current = 0;
      setRecordingSeconds(0);
      recordingStartedAtRef.current = Date.now();
      recordingPeakRef.current = 0;
      analyserActiveRef.current = false;
      analyserSampledRef.current = false;
      analyserGapRef.current = false;
      setRecordingSilent(false);
      setRecordingLocked(false);
      // Captura PRIMEIRO, onda depois: montar o analisador antes
      // atrasava o começo da fala (Daniel, 2026-12-19).
      recorder.start(100);
      setPending(false);
      setRecording(true);
      if (micPressAtRef.current) {
        console.debug("[bino] mic press->recording ms", Math.round(performance.now() - micPressAtRef.current));
        micPressAtRef.current = 0;
      }
      // Onda ligada ao microfone de verdade: sem isso a barrinha
      // dançava igual com silêncio e o motorista só descobria
      // depois de enviar (vídeo 15/12).
      try {
        const AudioCtor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtor) {
          const context = new AudioCtor();
          audioContextRef.current = context;
          const source = context.createMediaStreamSource(stream);
          const analyser = context.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          // O analisador só prova silêncio com o contexto rodando e
          // uma trilha viva sem mute. Contexto suspenso/interrompido
          // devolve zeros mesmo com o MediaRecorder captando a fala:
          // acusar silêncio ou descartar por isso era o bug do print
          // de 2026-12-19 (barra em 0:07, aviso ligado, áudio perdido).
          let reliableSince = 0;
          const invalidateAnalyser = () => {
            analyserActiveRef.current = false;
            analyserSampledRef.current = false;
            analyserGapRef.current = true;
            reliableSince = 0;
            setRecordingSilent(false);
          };
          context.onstatechange = () => {
            if (audioContextRef.current !== context) return;
            if (context.state === "running") {
              analyserActiveRef.current = hasLiveUnmutedTrack();
            } else {
              invalidateAnalyser();
            }
          };
          void context
            .resume()
            .then(() => {
              if (audioContextRef.current !== context) return;
              if (context.state === "running" && hasLiveUnmutedTrack()) {
                analyserActiveRef.current = true;
              } else {
                invalidateAnalyser();
              }
            })
            .catch(() => {
              if (audioContextRef.current === context) invalidateAnalyser();
            });
          // Time-domain usa fftSize amostras; frequencyBinCount é
          // metade disso e lia só parte da janela.
          const data = new Uint8Array(analyser.fftSize);
          let lastPaint = 0;
          let lastResumeAttempt = 0;
          let lastSampleAt = 0;
          const paint = (now: number) => {
            // Loop de gravação anterior não pinta na nova nem
            // segue rodando depois do parar.
            if (audioContextRef.current !== context) return;
            if (context.state !== "running" || !hasLiveUnmutedTrack()) {
              invalidateAnalyser();
              // Tenta religar o analisador sem travar a captura: se
              // o sistema liberar, a onda volta; se não, o áudio do
              // MediaRecorder continua valendo e é enviado.
              if (context.state !== "running" && now - lastResumeAttempt > 500) {
                lastResumeAttempt = now;
                void context.resume().catch(() => undefined);
              }
              levelRafRef.current = window.requestAnimationFrame(paint);
              return;
            }
            // Lacuna entre amostras: fala pode ter passado sem o
            // analisador ver, mesmo com o contexto ainda running.
            // Qualquer buraco invalida a prova desta gravação —
            // enviar silêncio é recuperável, perder fala não.
            if (lastSampleAt && now - lastSampleAt > 250) {
              analyserGapRef.current = true;
              reliableSince = 0;
              setRecordingSilent(false);
            }
            lastSampleAt = now;
            analyserActiveRef.current = true;
            analyserSampledRef.current = !analyserGapRef.current;
            if (!reliableSince) reliableSince = Date.now();
            analyser.getByteTimeDomainData(data);
            let sum = 0;
            let framePeak = 0;
            for (const value of data) {
              const centered = (value - 128) / 128;
              sum += centered * centered;
              framePeak = Math.max(framePeak, Math.abs(centered));
            }
            const rms = Math.sqrt(sum / data.length);
            // Pico da amostra, não só RMS da janela: fala baixa tem
            // RMS pequeno, mas o pico passa do ruído digital.
            recordingPeakRef.current = Math.max(recordingPeakRef.current, framePeak);
            if (now - lastPaint > 90) {
              lastPaint = now;
              const level = Math.min(1, rms * 4);
              setRecordingLevels((current) =>
                [...current.slice(-15), Math.max(0.08, level)],
              );
              setRecordingSilent(
                !analyserGapRef.current &&
                  Date.now() - reliableSince > 2500 &&
                  recordingPeakRef.current < 0.012,
              );
            }
            levelRafRef.current = window.requestAnimationFrame(paint);
          };
          levelRafRef.current = window.requestAnimationFrame(paint);
        }
      } catch {
        // Sem analisador a gravação continua; a onda vira decorativa
        // e nada é descartado como silêncio.
        analyserActiveRef.current = false;
        analyserSampledRef.current = false;
        analyserGapRef.current = true;
        setRecordingSilent(false);
      }
      // Pelo relógio, não contando ticks: timer estrangulado em
      // segundo plano atrasava o teto e a gravação passava de 1 min.
      recordingTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordingStartedAtRef.current) / 1000);
        if (elapsed !== recordingSecondsRef.current) {
          recordingSecondsRef.current = elapsed;
          setRecordingSeconds(elapsed);
        }
        if (elapsed >= MAX_AUDIO_SECONDS) {
          // Teto de 1 minuto respeita o cancelar armado: segurando
          // deslizado, descarta em vez de enviar (Codex, PR #373).
          if (holdSlideArmedRef.current) cancelRecording();
          else stopRecording();
        }
      }, 250);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (recordingRequestRef.current !== requestId) return;
      setPending(false);
      // Recorder nem começou: não deixa o analisador rodando sozinho.
      if (levelRafRef.current !== null) {
        window.cancelAnimationFrame(levelRafRef.current);
        levelRafRef.current = null;
      }
      void audioContextRef.current?.close().catch(() => undefined);
      audioContextRef.current = null;
      analyserActiveRef.current = false;
      // Gravador que nem começou não deixa ref morta travando o
      // pré-aquecimento nem a próxima gravação.
      mediaRecorderRef.current = null;
      mediaStreamRef.current = null;
      if (recordingTimerRef.current !== null) {
        window.clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      setRecording(false);
      showError("Não consegui gravar o áudio", "Não consegui acessar o microfone. Libera o microfone para o app e tenta de novo.");
    }
  };

  const revokeObjectUrls = useCallback((urls: Iterable<string>) => {
    for (const url of urls) {
      if (!url.startsWith("blob:")) continue;
      URL.revokeObjectURL(url);
      for (const registered of objectUrlsRef.current.values()) {
        registered.delete(url);
      }
    }
  }, []);
  const allObjectUrls = useCallback(
    () => [...objectUrlsRef.current.values()].flatMap((urls) => [...urls]),
    [],
  );

  // Trocar de conta/desmontar: players blob: da sessão anterior não
  // sobrevivem no armazenamento, então revoga todos os criados aqui.
  useEffect(
    () => () => {
      revokeObjectUrls(allObjectUrls());
    },
    [userId, revokeObjectUrls, allObjectUrls],
  );

  const handleDelete = (conversationId: string) => {
    revokeObjectUrls([
      ...(objectUrlsRef.current.get(conversationId) ?? []),
      ...(conversations
        .find((chat) => chat.id === conversationId)
        ?.messages.map((message) => message.audioUrl ?? "") ?? []),
    ]);
    objectUrlsRef.current.delete(conversationId);
    // Antes de apagar: leitura de áudio ainda pendente desta
    // conversa fica invalidada e não envia/enfileira depois.
    deletedConversationIdsRef.current.add(conversationId);
    deleteBinoConversation(userId, conversationId);
    setConversations((current) => current.filter((chat) => chat.id !== conversationId));
    setConfirmDeleteId(null);
    // A fila dela saiu junto (foto inclusa): contador e prévia
    // anexada acompanham, sem foto órfã esperando envio.
    refreshPendingQueue(userId);
    if (attachedImage?.conversationId === conversationId) {
      clearAttachedImage();
    }
    if (miniId === conversationId) setMiniId(null);
    // A conversa apagada leva os retries dela junto.
    setFailedSends((current) =>
      current.filter((entry) => entry.conversationId !== conversationId),
    );
    // E os envios compactos ainda na fila dela, com os placeholders.
    const keptIndexes = pendingSendsRef.current
      .map((item, index) => (item.conversationId === conversationId ? -1 : index))
      .filter((index) => index >= 0);
    pendingSendsRef.current = pendingSendsRef.current.filter(
      (item) => item.conversationId !== conversationId,
    );
    setMiniOutgoing((current) =>
      current.filter((_, index) => keptIndexes.includes(index)),
    );
    if (activeId === conversationId) {
      setActiveId(null);
      // Apagando pela memória (configurações), continua lá vendo a
      // lista atualizada; apagando a conversa aberta, volta à lista.
      if (view === "chat") setView("list");
    }
  };

  const handleClearAll = () => {
    revokeObjectUrls(allObjectUrls());
    // Idem para todas: nenhuma leitura pendente envia depois de
    // apagar tudo.
    conversations.forEach((chat) =>
      deletedConversationIdsRef.current.add(chat.id),
    );
    clearAllBinoConversations(userId);
    setConversations([]);
    setActiveId(null);
    setPendingQueue([]);
    setMiniId(null);
    setConfirmClearAll(false);
    setConfirmDeleteId(null);
    setRenamingId(null);
    setMenuChatId(null);
    clearAttachedImage();
    setImageViewer(null);
    setAttachMenuFor(null);
    setInput("");
    setComposerText("");
    setSearch("");
    // Apagar tudo leva os retries em memória junto (inclusive os
    // áudios guardados neles).
    setFailedSends([]);
    pendingSendsRef.current = [];
    setMiniOutgoing([]);
    clearError();
    // Fica onde estava (memória nas configurações mostra o vazio
    // honesto); a lista de recentes também já nasce vazia.
  };

  // Caixa de digitar (deslizar pro lado): enviar envia de verdade na
  // conversa compacta, SEM abrir a tela cheia — assim que a conversa
  // nova estiver ativa. Expandir depois também não perde o envio.
  useEffect(() => {
    if (pendingSendsRef.current.length === 0 || view !== "chat" || !active) return;
    // Ocupado (enviando/esvaziando fila): segura os textos e tenta de
    // novo quando liberar, senão a mensagem some sem enviar.
    if (sending || flushing || flushingRef.current) return;
    // Cada item é preso à conversa e à conta de origem. Envia o
    // primeiro item DESTA conversa (ordem preservada dentro dela);
    // item de outra conversa espera voltar pra ela sem travar os
    // seguintes, e item de outra conta é descartado (isolamento).
    const index = pendingSendsRef.current.findIndex(
      (item) => item.userId === userId && item.conversationId === active.id,
    );
    if (index < 0) return;
    const [item] = pendingSendsRef.current.splice(index, 1);
    setMiniOutgoing((current) => current.filter((_, at) => at !== index));
    void sendMessage(item.text, item.image, { fromComposer: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, active, sending, flushing, miniSendTick]);

  const miniChat = miniId
    ? (conversations.find((chat) => chat.id === miniId) ?? null)
    : null;
  const miniFirstUser = miniChat?.messages.findIndex(
    (message) => message.role === "user",
  ) ?? -1;
  const miniMessages =
    miniChat && miniFirstUser >= 0
      ? miniChat.messages.slice(miniFirstUser)
      : [];
  const miniLast = miniMessages[miniMessages.length - 1];
  const miniEndRef = useRef<HTMLDivElement | null>(null);
  const miniScrollKey = `${miniMessages.length}-${miniOutgoing.length}-${sending}`;
  useEffect(() => {
    const anchor = miniEndRef.current;
    if (miniOpen && anchor && typeof anchor.scrollIntoView === "function") {
      anchor.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "end" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [miniOpen, miniScrollKey]);
  const miniFailed = miniId
    ? failedSends.find((entry) => entry.conversationId === miniId)
    : undefined;
  // Sessão do gesto: fechar é só esconder, nunca descartar
  // (Daniel, 2026-12-21). Texto, foto e conversa compacta ficam
  // guardados; só enviar, remover a foto, apagar ou trocar de
  // conta descarta. Conversa só com saudação não conta.
  const hasMiniConversation =
    miniMessages.length > 0 || miniOutgoing.length > 0 || Boolean(miniFailed);
  const attachedInGesture = Boolean(
    attachedImage &&
      (attachedImage.conversationId === "mini" ||
        attachedImage.conversationId === miniId),
  );
  const hasGestureSession =
    Boolean(composerText.trim()) ||
    attachedInGesture ||
    hasMiniConversation ||
    Boolean(input.trim() && miniId && activeId === miniId);
  const closeMini = () => {
    // Fechar a miniatura gravando descarta a gravação: microfone
    // nunca fica capturando fora de vista. Envio já escolhido
    // ("Parar e enviar") é preservado pelo cancelRecording.
    // O resto (texto, foto, conversa) fica guardado na sessão.
    cancelRecording();
    setAttachMenuFor(null);
    surfaceEvent("dismiss");
  };
  // Deslizar pro lado com a bolinha fechada reabre onde parou:
  // conversa compacta volta como miniatura; só rascunho/foto volta
  // como caixinha. Rascunho que ficou no campo do chat cheio
  // volta pra caixinha — um rascunho só, nunca dois.
  const restoreGestureSurface = () => {
    if (input.trim() && miniId && activeId === miniId) {
      setComposerText((current) =>
        current.trim() ? `${current}\n${input}` : input,
      );
      setInput("");
    }
    surfaceEvent(hasMiniConversation ? "restore-mini" : "restore-composer");
  };
  // Microfone da caixinha/miniatura: grava ali mesmo, na conversa
  // compacta, sem abrir a tela cheia. Primeira gravação abre uma
  // conversa nova; continuar grava na mesma miniatura.
  const startMiniRecording = () => {
    // Autorização velha sem evento stop destrava aqui também,
    // senão a miniatura nunca alcança a recuperação do
    // startRecording (Codex, PR #381).
    if (
      authorizedRecorderRef.current !== null &&
      Date.now() - authorizedAtRef.current > 5000 &&
      !recording
    ) {
      authorizedRecorderRef.current = null;
    }
    if (recording || recordingPendingRef.current || authorizedRecorderRef.current !== null) return;
    (document.getElementById("bino-composer") as HTMLInputElement | null)?.blur();
    clearError();
    let targetId = miniId;
    if (!miniOpen || !miniId || activeId !== miniId) {
      const chat = startNewChat();
      targetId = chat.id;
      setMiniId(chat.id);
    }
    surfaceEvent("send");
    void startRecording(targetId as string);
  };
  // Segurar pra gravar nos dois botões de microfone (caixinha da
  // miniatura e chat expandido — Daniel, 2026-12-18): apertar já
  // começa a gravar; segurar >= 400 ms e soltar envia; toque
  // rápido mantém a barra com parar/cancelar. Deslizar pra
  // esquerda segurando arma o cancelar: soltar descarta, voltar
  // com o dedo desarma (Daniel, 2026-12-19). O botão some quando
  // a barra entra, então o dedo é ouvido na janela.
  const micHoldProps = (start: () => void) => ({
    onPointerEnter: () => prewarmMic(),
    onFocus: () => prewarmMic(),
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      if (event.button !== undefined && event.button !== 0) return;
      if (recording || recordingPendingRef.current) return;
      // Toque anterior sem soltar ouvido (diálogo do sistema,
      // gesto da borda): não trava o segurar pra sempre.
      if (holdMicRef.current) {
        holdMicRef.current.cleanup();
        holdMicRef.current = null;
        setHoldMicRecording(false);
      }
      // O botão sai da tela quando a barra entra. Capturar o dedo
      // num elemento estável (body) evita o Android cancelar o
      // gesto quando o botão desmonta — segurar parado, sem mexer
      // o dedo, cancelava e não gravava (Daniel, 2026-12-19).
      try { document.body.setPointerCapture(event.pointerId); } catch {
        try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* sem captura */ }
      }
      const pointerId = event.pointerId;
      const pressedAt = Date.now();
      const startX = event.clientX;
      const startY = event.clientY;
      const SLIDE_CANCEL_PX = 72;
      const SLIDE_LOCK_PX = 64;
      // A barra segue o dedo: dx/dy agrupados num frame só, pra
      // pointer de alta frequência não renderizar a tela inteira
      // a cada movimento (cubic, PR #383).
      let moveFrame: number | null = null;
      let latest: { dx: number; dy: number } | null = null;
      const applyMove = () => {
        moveFrame = null;
        if (!latest) return;
        const { dx, dy } = latest;
        // Direção dominante decide: esquerda cancela, cima trava.
        const cancelArmed = dx >= SLIDE_CANCEL_PX && dx >= dy;
        const lockArmed = dy >= SLIDE_LOCK_PX && dy > dx;
        if ((cancelArmed && !holdSlideArmedRef.current) || (lockArmed && !holdLockArmedRef.current)) {
          try { navigator.vibrate?.(15); } catch { /* sem vibração */ }
        }
        holdSlideArmedRef.current = cancelArmed;
        holdLockArmedRef.current = lockArmed;
        setHoldSlide({ dx, dy, cancelArmed, lockArmed });
      };
      const onMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        latest = {
          dx: Math.max(0, startX - moveEvent.clientX),
          dy: Math.max(0, startY - moveEvent.clientY),
        };
        // Armado atualiza na hora, não só no frame: o teto de 60s
        // lê o ref e não pode enviar com cancelar já armado
        // (cubic, PR #383). O frame só cuida do desenho.
        holdSlideArmedRef.current =
          latest.dx >= SLIDE_CANCEL_PX && latest.dx >= latest.dy;
        holdLockArmedRef.current =
          latest.dy >= SLIDE_LOCK_PX && latest.dy > latest.dx;
        if (moveFrame === null) moveFrame = window.requestAnimationFrame(applyMove);
      };
      const finish = (cancelled: boolean) => (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== pointerId) return;
        // Movimento ainda no frame pendente conta no soltar.
        if (moveFrame !== null) {
          window.cancelAnimationFrame(moveFrame);
          applyMove();
        }
        const slideArmed = holdSlideArmedRef.current;
        const lockArmed = holdLockArmedRef.current;
        cleanup();
        holdMicRef.current = null;
        setHoldMicRecording(false);
        holdSlideArmedRef.current = false;
        holdLockArmedRef.current = false;
        setHoldSlide({ dx: 0, dy: 0, cancelArmed: false, lockArmed: false });
        suppressMicClickRef.current = Date.now();
        const heldMs = Date.now() - pressedAt;
        // Deslizou até armar e soltou: cancela na hora, sem aviso
        // de áudio curto — foi escolha, não erro.
        if (slideArmed && !cancelled) {
          cancelRecording();
          return;
        }
        // Deslizou pra cima até travar e soltou: gravação continua
        // sem segurar, barra volta com mola e mostra o cadeado.
        if (lockArmed && !cancelled) {
          setRecordingLocked(true);
          return;
        }
        // Microfone ainda abrindo ao soltar (permissão demorou ou
        // o diálogo do sistema interrompeu o toque): não descarta
        // em silêncio — vira barra de toque, ele fala e toca em
        // enviar. Deslizar pra cancelar continua descartando.
        if (recordingPendingRef.current && !slideArmed) return;
        const recorder = mediaRecorderRef.current;
        const recordedMs = recordingStartedAtRef.current
          ? Date.now() - recordingStartedAtRef.current
          : 0;
        const recorderActive = Boolean(recorder && recorder.state !== "inactive");
        // Cancelamento tardio segurando parado (long-press do
        // Android / botão que desmontou): não é escolha de
        // cancelar — vira barra de toque e a gravação continua,
        // sem precisar mexer o dedo pra gravar (Daniel,
        // 2026-12-19). Cancelamento imediato continua descartando.
        if (cancelled && heldMs >= 400 && recorderActive && !slideArmed) return;
        if (!cancelled && heldMs < 400) return; // toque: barra decide
        // Soltar só envia com fala captada de verdade. Microfone
        // que abriu tarde (permissão/aparelho) fazia soltar enviar
        // áudio de 0:00 sem gravar nada (vídeo do Daniel,
        // 2026-12-19): nesse caso vira barra de toque — ele fala
        // com a barra na tela e toca em enviar.
        if (!cancelled && recorderActive && recordedMs < 600) return;
        if (!cancelled && recorderActive) {
          stopRecording();
        } else {
          // Cancelamento: descarta, sem gravar invisível.
          cancelRecording();
        }
      };
      const onUp = finish(false);
      const onCancel = finish(true);
      const cleanup = () => {
        if (moveFrame !== null) window.cancelAnimationFrame(moveFrame);
        moveFrame = null;
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("lostpointercapture", onCancel);
        window.removeEventListener("pointermove", onMove);
      };
      holdMicRef.current = { pointerId, pressedAt, cleanup };
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      // Captura perdida sem up/cancel não deixa o segurar preso.
      window.addEventListener("lostpointercapture", onCancel);
      window.addEventListener("pointermove", onMove);
      try { navigator.vibrate?.(10); } catch { /* sem vibração */ }
      micPressAtRef.current = performance.now();
      setHoldMicRecording(true);
      start();
    },
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
      // Clique do toque que já gravou pelo pointerdown não reinicia;
      // clique de teclado (detail 0, sem pointer) grava como sempre.
      if (event.detail !== 0 && Date.now() - suppressMicClickRef.current < 700) return;
      if (!recording) start();
    },
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
  });

  const expandMini = () => {
    if (!miniId) return;
    surfaceEvent("expand");
    // Rascunho da miniatura vai junto pro campo do chat cheio —
    // expandir pra consultar o histórico não apaga o que ele digitava.
    const parked =
      parkedInputRef.current?.conversationId === miniId
        ? parkedInputRef.current.text
        : null;
    if (parked !== null) parkedInputRef.current = null;
    const baseInput = parked ?? (activeId === miniId ? input : "");
    if (input.trim() && activeId !== miniId && parked === null) {
      parkedInputRef.current = { conversationId: activeId, text: input };
    }
    let nextInput = baseInput;
    if (composerText.trim()) {
      nextInput = baseInput.trim()
        ? `${baseInput}\n${composerText}`
        : composerText;
    }
    setInput(nextInput);
    setComposerText("");
    setAttachedImage((current) =>
      current &&
      (current.conversationId === "mini" || current.conversationId === miniId)
        ? { ...current, conversationId: miniId }
        : current,
    );
    setAttachMenuFor(null);
    setActiveId(miniId);
    setView("chat");
    setOpen(true);
    if (online) void flushPending();
  };

  // Clicar no medalhão com sessão guardada abre direto na conversa,
  // sem cair na lista (Daniel, 2026-12-21). Só rascunho/foto, sem
  // conversa ainda: abre o chat cheio já com legenda e foto no
  // campo, prontas pra enviar.
  const openGestureSessionFull = () => {
    if (miniId && miniChat) {
      expandMini();
      return;
    }
    // Rascunho que estava no campo do chat cheio é de outra
    // conversa: estaciona nele e leva só o texto da caixinha.
    if (input.trim()) {
      parkedInputRef.current = { conversationId: activeId, text: input };
    }
    const chat = startNewChat();
    setMiniId(chat.id);
    setInput(composerText);
    setComposerText("");
    setAttachedImage((current) =>
      current?.conversationId === "mini"
        ? { ...current, conversationId: chat.id }
        : current,
    );
    setAttachMenuFor(null);
    surfaceEvent("open-full");
    setOpen(true);
    if (online) void flushPending();
  };

  // Menu do anexo (padrão Gemini): tirar foto agora ou escolher da
  // galeria. Fica no fluxo, acima do composer — sem avatar novo,
  // o cabeçalho continua sendo o único Bino da tela.
  const renderAttachMenu = (surfaceKind: "chat" | "mini") =>
    attachMenuFor === surfaceKind ? (
      <div
        role="menu"
        aria-label="Anexar foto"
        data-testid="bino-attach-menu"
        className="bino-pop-in overflow-hidden rounded-[1.5rem] border border-border/60 bg-card p-1.5 shadow-2xl"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            setAttachMenuFor(null);
          }
        }}
      >
        <button
          type="button"
          role="menuitem"
          data-testid="bino-attach-camera"
          onClick={() => guardMediaLegal(() => cameraInputRef.current?.click())}
          className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm font-bold text-foreground transition hover:bg-foreground/[0.06] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <FontAwesomeIcon icon={iconCamera} className="h-5 w-5 text-muted-foreground" />
          Tirar foto
        </button>
        <button
          type="button"
          role="menuitem"
          data-testid="bino-attach-gallery"
          onClick={() => guardMediaLegal(() => galleryInputRef.current?.click())}
          className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm font-bold text-foreground transition hover:bg-foreground/[0.06] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <FontAwesomeIcon icon={iconImage} className="h-5 w-5 text-muted-foreground" />
          Escolher da galeria
        </button>
      </div>
    ) : null;

  // Prévia da foto anexada, com remover e o aviso de privacidade
  // igual ao do áudio — antes de enviar, nunca depois.
  const renderImagePreview = (conversationIds: string[]) => {
    if (imageProcessing) {
      return (
        <p
          role="status"
          data-testid="bino-image-processing"
          className="flex items-center gap-2 px-2 py-1 text-xs font-semibold text-muted-foreground"
        >
          <FontAwesomeIcon icon={iconLoader2} className="h-4 w-4 animate-spin" aria-hidden="true" />
          Preparando sua foto…
        </p>
      );
    }
    if (!attachedImage || !conversationIds.includes(attachedImage.conversationId)) {
      return null;
    }
    return (
      <div
        data-testid="bino-image-preview"
        className="rounded-[1.5rem] border border-[#81F16C]/25 bg-card/95 p-2.5 shadow-2xl"
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            data-testid="bino-image-preview-open"
            aria-label="Ampliar a foto pra conferir antes de enviar"
            onClick={() =>
              setImageViewer({
                src: attachedImage.originalUrl ?? attachedImage.image.dataUrl,
                fallbackSrc: attachedImage.image.dataUrl,
                alt: "Foto que você vai me mandar",
              })
            }
            className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl ring-1 ring-border transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <img
              src={attachedImage.image.dataUrl}
              alt="Foto que você vai me mandar"
              className="h-full w-full object-cover"
            />
            <span className="absolute inset-x-0 bottom-0 bg-black/65 py-0.5 text-[10px] font-black text-white">
              Ampliar
            </span>
          </button>
          <p className="min-w-0 flex-1 text-xs font-semibold leading-snug text-muted-foreground">
            Foto pronta. Toca na foto pra ampliar e conferir, escreve uma
            legenda se quiser e toca em enviar.
            <span className="mt-0.5 block font-normal">
              Evita foto com CPF, placa ou banco. Mando a foto pro Google analisar.
            </span>
          </p>
          <button
            type="button"
            data-testid="bino-image-remove"
            aria-label="Remover a foto anexada"
            onClick={clearAttachedImage}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <FontAwesomeIcon icon={iconX} className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  };

  const attachedForActive =
    attachedImage && active && attachedImage.conversationId === active.id
      ? attachedImage.image
      : undefined;

  // Dica permanente de deslize: a setinha do lado aponta pro centro da
  // tela, conforme o lado onde o medalhão está parado.
  const medallionOnLeft = Boolean(medallionPos && medallionPos.x < window.innerWidth / 2);

  // Situação do medalhão: na caixinha compacta (sem cabeçalho
  // próprio) ele reage ao estado real; fora dela, repouso/sem sinal.
  let medallionSituation: BinoSituation = online ? "repouso" : "sem-sinal";
  if (composerOpen && !miniOpen) {
    if (recording || recordingPending) medallionSituation = "ouvindo";
    else if (sending) medallionSituation = "pensando";
  }
  // Anel do medalhão: arrastando engrossa, offline fica âmbar,
  // trabalhando pulsa o brilho neon.
  let medallionRingClass =
    "shadow-[0_10px_28px_rgba(0,0,0,0.4)] ring-2 ring-[#81F16C] active:scale-[0.97]";
  if (!online) {
    medallionRingClass =
      "shadow-[0_10px_28px_rgba(0,0,0,0.4)] ring-2 ring-amber-500/70 active:scale-[0.97]";
  }
  if (dragMode) {
    medallionRingClass =
      "cursor-grabbing shadow-[0_18px_40px_rgba(0,0,0,0.55)] ring-4 ring-[#81F16C]";
    if (!reducedMotion) medallionRingClass += " scale-110";
  }

  return (
    <>
      {imageViewer && (
        <BinoImageViewer
          src={imageViewer.src}
          fallbackSrc={imageViewer.fallbackSrc}
          alt={imageViewer.alt}
          onClose={() => setImageViewer(null)}
        />
      )}
      {showMediaLegalNotice && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="bino-media-legal-title">
          <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl">
            <h2 id="bino-media-legal-title" className="text-lg font-black text-foreground">{LEGAL_MICRO.binoMidiaTitulo}</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{LEGAL_MICRO.binoMidiaTexto}</p>
            <button type="button" autoFocus onClick={confirmMediaLegal} className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 text-base font-black text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
              {LEGAL_MICRO.binoMidiaBotao}
            </button>
          </div>
        </div>
      )}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        data-testid="bino-image-gallery-input"
        aria-label="Escolher uma foto da galeria"
        tabIndex={-1}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void handleImageFile(file);
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        data-testid="bino-image-camera-input"
        aria-label="Tirar uma foto agora"
        tabIndex={-1}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void handleImageFile(file);
        }}
      />
      {!open && !formFocused && (medallionExpanded || composerOpen || miniOpen) && (
        <button
          type="button"
          aria-label="Fechar as opções do Bino"
          data-testid="bino-dismiss"
          onClick={closeMini}
          className="fixed inset-0 z-30 cursor-default bg-black/25 transition-opacity"
        />
      )}
      {!open && !formFocused && (
        <div
          ref={wrapRef}
          data-testid="bino-medallion-wrap"
          data-side={medallionOnLeft ? "left" : "right"}
          className={`bino-motion-scope fixed z-40 flex flex-col gap-2 ${medallionPos && medallionPos.x < window.innerWidth / 2 ? "items-start" : "items-end"}`}
          style={{
            right: medallionPos ? Math.max(8, window.innerWidth - medallionPos.x - MEDALLION_SIZE) : 16,
            bottom: medallionPos
              ? `max(var(--bino-min-bottom, 84px), ${window.innerHeight - medallionPos.y - MEDALLION_SIZE}px)`
              : "var(--bino-min-bottom, 84px)",
            willChange: "transform",
          }}
        >
          {medallionExpanded && (() => {
            const ctx = binoScreenContext(pathname);
            return (
              <section style={{ maxWidth: "calc(100vw - 32px)" }} className="w-[320px] bino-pop-in rounded-[1.5rem] border border-[#81F16C]/25 bg-card/95 p-4 shadow-2xl" aria-label="Opções rápidas do Bino nesta tela">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-bold text-foreground">{ctx.title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{ctx.insight}</p>
                  </div>
                  <button type="button" aria-label="Fechar opções rápidas"
                    onClick={() => surfaceEvent("dismiss")}
                    className="-mr-1 -mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground active:scale-95">
                    <FontAwesomeIcon icon={iconX} className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-3 flex flex-col gap-2">
                  {ctx.actions.map((action) => (
                    <button key={action.label} type="button"
                      onClick={() => { surfaceEvent("open-full"); openChat(); if (conversations.length > 0) startNewChat(); setInput(action.prompt); }}
                      className="min-h-[52px] rounded-2xl bg-muted/70 px-4 text-left text-sm font-semibold text-foreground transition hover:bg-muted active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                      {action.label}
                    </button>
                  ))}
                </div>
              </section>
            );
          })()}
          {miniOpen && (
            <div
              style={{ maxWidth: "calc(100vw - 32px)" }}
              className="w-[340px] bino-mini-in rounded-[1.5rem] border border-[#81F16C]/25 bg-card/95 p-4 shadow-2xl"
              role="group"
              aria-label="Conversa rápida com o Bino"
              data-testid="bino-mini"
            >
              <div className="flex items-center gap-2">
                <span className="inline-flex"><BinoAvatar size="lg" situation={headerSituation({ recording, speaking: speakingCount > 0, sending, thinkingLong, error: Boolean(miniFailed || error), reaction, online })} /></span>
                <p className="min-w-0 flex-1 truncate text-[15px] font-bold text-foreground">
                  Tô aqui <span className="font-bold text-muted-foreground">· {online ? "na escuta" : "sem sinal"}</span>
                </p>
                <button type="button" onClick={expandMini}
                  className="min-h-[40px] shrink-0 rounded-full bg-muted/70 px-3.5 text-xs font-bold text-foreground transition hover:bg-muted active:scale-95">
                  Abrir conversa
                </button>
                <button type="button" aria-label="Fechar a conversa rápida"
                  onClick={closeMini}
                  className="-mr-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground active:scale-95">
                  <FontAwesomeIcon icon={iconX} className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2 flex max-h-[46vh] flex-col gap-2 overflow-y-auto pr-0.5" aria-live="polite">
                {miniMessages.map((message) =>
                  message.role === "user" ? (
                    <div key={message.id} className="bino-bubble-user max-w-[88%] self-end rounded-[1.25rem] rounded-br-md bg-muted px-3.5 py-2 text-sm text-foreground">
                      {message.imageUrl ? (
                        <button
                          type="button"
                          aria-label="Ampliar a foto que você me mandou"
                          onClick={() =>
                            setImageViewer({
                              src: message.imageUrl as string,
                              alt: "Foto que você me mandou",
                            })
                          }
                          className="mb-1.5 block w-full overflow-hidden rounded-2xl transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          <img
                            src={message.imageUrl}
                            alt="Foto que você me mandou"
                            data-testid="bino-chat-image"
                            className="max-h-44 w-full object-cover"
                          />
                        </button>
                      ) : message.imageAttached ? (
                        <span className="mb-1 flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
                          <FontAwesomeIcon icon={iconImage} className="h-4 w-4" aria-hidden="true" />
                          Foto enviada
                        </span>
                      ) : null}
                      {!(
                        message.text === "[Foto]" &&
                        (message.imageAttached || message.imageUrl)
                      ) && (
                        <p className="whitespace-pre-wrap break-words">{message.text}</p>
                      )}
                      {message.pending && (
                        <span className="mt-0.5 block text-[11px] font-bold opacity-70">{online ? "Aguardando envio" : "Aguardando sinal"}</span>
                      )}
                    </div>
                  ) : (
                    <div key={message.id} className="flex w-full flex-col items-start">
                      {message.voiceAudioUrl && (
                        <span className="mb-1 block w-[92%] rounded-[1.25rem] rounded-bl-md bg-muted px-3.5 py-2.5">
                          <BinoAudioBubble
                            src={message.voiceAudioUrl}
                            durationSeconds={message.voiceDurationSeconds ?? 0}
                            transcript=""
                            voiceLabel="Minha voz"
                            onPlayingChange={handleSpeakingChange}
                          />
                        </span>
                      )}
                      {message.voiceFallback && (
                        <output className="mb-1 block px-1 text-[11px] text-muted-foreground">
                          {voiceFallbackNotice(message)}
                        </output>
                      )}
                      <button type="button" onClick={expandMini}
                        aria-label="Abrir a conversa inteira com o Bino"
                        className="max-w-[95%] self-start px-1 py-1 text-left text-sm leading-relaxed text-foreground transition active:scale-[0.99]">
                        <span className="line-clamp-6 whitespace-pre-wrap">{stripBinoMarkdown(message.text)}</span>
                        <span className="mt-1.5 block text-[11px] font-semibold text-muted-foreground">Toca pra abrir a conversa</span>
                      </button>
                      {message.proposal && miniId && (
                        <div className="w-[92%]">
                          <BinoProposalCard
                            message={message}
                            undoing={undoingProposalIds.has(message.id)}
                            onConfirm={(fullTank, km) => void confirmCard(miniId, message, fullTank, km)}
                            onCancel={() => cancelCard(miniId, message)}
                            onUndo={() => void undoCard(miniId, message)}
                          />
                        </div>
                      )}
                      {message.batchProposal && miniId && (
                        <div className="w-[92%]">
                          <BinoBatchProposalCard
                            message={message}
                            undoing={undoingProposalIds.has(message.id)}
                            onConfirm={(batch) => void confirmCard(miniId, message, undefined, undefined, batch)}
                            onCancel={() => cancelCard(miniId, message)}
                            onUndo={() => void undoCard(miniId, message)}
                            onDraftsChange={(drafts) =>
                              patchBatchDrafts(miniId, message, drafts)
                            }
                          />
                        </div>
                      )}
                      {message.skillProposal && miniId && (
                        <div className="w-[92%]">
                          <BinoSkillCard
                            message={message}
                            undoing={undoingProposalIds.has(message.id)}
                            onConfirm={() => void confirmCard(miniId, message)}
                            onCancel={() => cancelCard(miniId, message)}
                            onUndo={() => void undoCard(miniId, message)}
                            onOpenTrip={onOpenTrip ? (tripId) => { closeMini(); onOpenTrip(tripId); } : undefined}
                          />
                        </div>
                      )}
                      {message.summary && (
                        <div className="w-[92%]">
                          <BinoSummaryCard summary={message.summary} />
                        </div>
                      )}
                    </div>
                  ),
                )}
                {miniOutgoing.map((text, index) => (
                  <p key={`${index}-${text}`} className="bino-bubble-user max-w-[88%] self-end rounded-[1.25rem] rounded-br-md bg-muted px-3.5 py-2 text-sm text-foreground">{text}</p>
                ))}
                {online && (sending || miniOutgoing.length > 0) && !miniFailed && miniLast?.role !== "bino" && (
                  <BinoStatusIndicator phase={thinkingLong ? "thinking-long" : "thinking"} />
                )}
                {!online && miniLast?.role === "user" && miniLast.pending && (
                  <p className="text-xs font-bold text-muted-foreground">Guardei aqui. Envio quando o sinal voltar.</p>
                )}
                <div ref={miniEndRef} aria-hidden="true" />
                {miniFailed && (
                  <div className="rounded-2xl bg-warning/10 p-3">
                    <div className="flex items-center gap-2.5">
                      <p className="text-xs font-bold text-foreground">{miniFailed.error ?? "Não consegui responder agora."}</p>
                    </div>
                    <span className="mt-2 flex gap-2">
                      <button type="button" onClick={() => void retrySend(miniFailed)}
                        className="min-h-[44px] rounded-full bg-lime-400 px-4 text-sm font-bold text-black transition hover:bg-lime-300 active:scale-95">
                        Tentar de novo
                      </button>
                      <button type="button" onClick={() => discardFailedSend(miniFailed)}
                        className="min-h-[44px] rounded-full bg-muted px-4 text-sm font-bold text-foreground transition hover:bg-muted/80 active:scale-95">
                        Apagar
                      </button>
                    </span>
                  </div>
                )}
                {error && (!miniFailed || errorTitle === "Não consegui gravar o áudio" || errorTitle === "Não consegui descartar") && (
                  <div className="flex items-center gap-2.5 rounded-2xl bg-warning/10 p-3" role="alert">
                    <div className="min-w-0">
                      <p className="text-xs font-black text-foreground">{errorTitle ?? "Não consegui responder"}</p>
                      <p className="mt-0.5 text-xs font-semibold text-muted-foreground">{error}</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
          {composerOpen && (recording || recordingPending) && (
            <div style={{ maxWidth: "calc(100vw - 32px)" }} className="w-[340px]">
              <BinoRecordingBar
                seconds={recordingSeconds}
                levels={recordingLevels}
                silent={recordingSilent}
                onSend={stopRecording}
                onCancel={cancelRecording}
                holdToSend={holdMicRecording}
                slideDx={holdSlide.dx}
                slideDy={holdSlide.dy}
                slideCancelArmed={holdSlide.cancelArmed}
                slideLockArmed={holdSlide.lockArmed}
                locked={recordingLocked}
                pending={recordingPending}
                compact
                showAvatar={!miniOpen}
              />
            </div>
          )}
          {composerOpen && !recording && !recordingPending && (
            <div style={{ maxWidth: "calc(100vw - 32px)" }} className="flex w-[340px] flex-col gap-2">
              {!miniOpen && error && (
                <div className="rounded-2xl border border-border/60 bg-card p-3 shadow-2xl" role="alert">
                  <p className="text-xs font-black text-foreground">{errorTitle ?? "Não consegui responder"}</p>
                  <p className="mt-0.5 text-xs font-semibold text-muted-foreground">{error}</p>
                </div>
              )}
              {renderAttachMenu("mini")}
              {renderImagePreview([miniId ?? "mini", "mini"])}
            <form
              className="flex w-full bino-composer-in items-center gap-1 rounded-[1.75rem] border border-[#81F16C]/25 bg-card/95 p-1.5 shadow-2xl"
              onSubmit={(event) => {
                event.preventDefault();
                const text = composerText.trim();
                const attached =
                  attachedImage &&
                  (attachedImage.conversationId === "mini" ||
                    attachedImage.conversationId === miniId)
                    ? attachedImage.image
                    : undefined;
                if (!text && !attached) return;
                setComposerText("");
                // Ao enviar, o teclado fecha (caixinha e miniatura).
                (document.getElementById("bino-composer") as HTMLInputElement | null)?.blur();
                // Continuar na mesma conversa compacta; primeira
                // mensagem abre uma nova — sem tela cheia. O item da
                // fila nasce preso a essa conversa e a esta conta.
                let targetId = miniId;
                if (!miniOpen || !miniId || activeId !== miniId) {
                  const chat = startNewChat();
                  targetId = chat.id;
                  setMiniId(chat.id);
                }
                pendingSendsRef.current.push({
                  text,
                  conversationId: targetId as string,
                  userId,
                  ...(attached ? { image: attached } : {}),
                });
                // A foto já entrou na fila da miniatura: a prévia
                // sai para não parecer que ainda dá pra remover.
                if (attached) clearAttachedImage();
                setAttachMenuFor(null);
                setMiniOutgoing((current) => [
                  ...current,
                  text || "Foto",
                ]);
                setMiniSendTick((tick) => tick + 1);
                surfaceEvent("send");
              }}
            >
              <button type="button" aria-label="Fechar a caixa de digitar"
                onClick={closeMini}
                className="flex h-11 w-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground active:scale-95">
                <FontAwesomeIcon icon={iconX} className="h-4 w-4" />
              </button>
              <button type="button" data-testid="bino-mini-attach" aria-label="Anexar uma foto pra mim"
                aria-haspopup="menu" aria-expanded={attachMenuFor === "mini"}
                disabled={!userId || imageProcessing}
                onClick={() => openAttachMenu("mini", miniId ?? "mini")}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground transition hover:bg-foreground/[0.06] active:scale-95 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                <FontAwesomeIcon icon={imageProcessing ? iconLoader2 : iconPlus} className={`h-5 w-5 ${imageProcessing ? "animate-spin" : ""}`} />
              </button>
              <label htmlFor="bino-composer" className="sr-only">Fala ou digita pra mim</label>
              <input
                id="bino-composer"
                value={composerText}
                onChange={(event) => setComposerText(event.target.value)}
                placeholder={
                  attachedImage &&
                  (attachedImage.conversationId === "mini" ||
                    attachedImage.conversationId === miniId)
                    ? "Legenda (opcional)…"
                    : "Fala ou digita…"
                }
                className="h-11 min-w-0 flex-1 rounded-full bg-muted/70 px-4 text-[15px] text-foreground outline-none transition focus:bg-muted placeholder:text-muted-foreground"
              />
              <button type="button" data-testid="bino-mini-mic" aria-label="Gravar áudio pro Bino: segure para gravar e solte para enviar, deslize para a esquerda para cancelar, ou toque para gravar com parar e cancelar"
                {...micHoldProps(startMiniRecording)}
                className="flex h-11 w-11 shrink-0 touch-none select-none items-center justify-center rounded-full text-foreground transition [-webkit-touch-callout:none] hover:bg-foreground/[0.06] active:scale-95">
                <FontAwesomeIcon icon={iconMic} className="pointer-events-none h-5 w-5" />
              </button>
              <button type="submit" aria-label="Enviar pro Bino"
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-lime-400 text-black transition active:scale-90 ${composerText.trim() || (attachedImage && (attachedImage.conversationId === "mini" || attachedImage.conversationId === miniId)) ? "bino-send-ready" : "opacity-70"}`}>
                <FontAwesomeIcon icon={iconSend} className="h-5 w-5" />
              </button>
            </form>
            </div>
          )}
          {gestureHint && (
            <p aria-live="polite" className="bino-hint-pill-in relative overflow-hidden rounded-full bg-card px-3 py-1.5 text-xs font-bold text-foreground shadow-lg">
              <span ref={hintBarRef} aria-hidden="true" className="absolute inset-y-0 left-0 bg-lime-400/30" style={{ width: "0%" }} />
              <span className="relative">
              {gestureHint === "up" ? (medallionExpanded ? "↑ Solta pra fechar as opções" : "↑ Solta pra ver as opções rápidas") : gestureHint === "down" ? (medallionExpanded || composerOpen || miniOpen ? "↓ Solta pra fechar" : "↓ Nada aberto pra fechar") : (composerOpen || miniOpen ? "↔ Solta pra fechar a caixa" : "↔ Solta pra digitar ou gravar")}
              </span>
            </p>
          )}
          <button
            ref={medallionRef}
            type="button"
            data-testid="bino-chat-button"
            aria-label="Abrir o chat do Bino: clique para abrir, deslize para cima para opções rápidas, deslize para o lado para digitar ou gravar, deslize para baixo para fechar, segure para arrastar e reposicionar, setas do teclado também reposicionam"
            aria-expanded={medallionExpanded || composerOpen || miniOpen}
            onClick={() => {
              if (gestureHandledRef.current) { gestureHandledRef.current = false; return; }
              // Gravando na miniatura, clicar abre a conversa com os
              // controles visíveis — nunca a lista com o microfone
              // capturando escondido (Codex, PR #307).
              if (recording && miniOpen) { expandMini(); return; }
              // Sessão guardada: direto na conversa, sem lista e
              // sem apagar rascunho/foto (Daniel, 2026-12-21).
              if (hasGestureSession) { openGestureSessionFull(); return; }
              surfaceEvent("open-full");
              openChat();
            }}
            onContextMenu={(event) => event.preventDefault()}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 48 : 16;
              const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
              if (!delta) return;
              event.preventDefault();
              const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
              const base = medallionPos ?? { x: rect.left, y: rect.top };
              const next = {
                x: Math.min(Math.max(8, base.x + delta[0]), window.innerWidth - MEDALLION_SIZE - 8),
                y: Math.min(Math.max(8, base.y + delta[1]), window.innerHeight - MEDALLION_SIZE - 84),
              };
              setMedallionPos(next);
              try { window.localStorage.setItem("bino-medallion-pos", JSON.stringify(next)); } catch { /* sem salvar */ }
            }}
            onPointerDown={(event) => {
              if (dragRef.current) return; // segundo dedo não rouba o gesto
              try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* sem captura */ }
              const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
              dragPosRef.current = null;
              dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, curDx: 0, curDy: 0, baseX: rect.left, baseY: rect.top, moved: false, holdDrag: false, prevPos: medallionPos, startedAt: performance.now(), lockedSwipe: null };
              gestureHandledRef.current = false;
              // Segurar parado entra em modo arrastar (Daniel,
              // 2026-12-14). Andar antes disso cancela: era deslize.
              holdTimerRef.current = window.setTimeout(() => {
                const drag = dragRef.current;
                if (!drag || drag.lockedSwipe || drag.moved) return;
                if (!shouldEnterDragMode({ dx: drag.curDx, dy: drag.curDy, elapsedMs: performance.now() - drag.startedAt })) return;
                drag.holdDrag = true;
                drag.moved = true;
                gestureHandledRef.current = true;
                setDragMode(true);
                setGestureHint(null);
                resetSwipeFollow();
                try { navigator.vibrate?.(15); } catch { /* sem vibração */ }
              }, HOLD_TO_DRAG_MS);
            }}
            onPointerMove={(event) => {
              const drag = dragRef.current;
              if (!drag || event.pointerId !== drag.pointerId) return;
              const dx = event.clientX - drag.startX;
              const dy = event.clientY - drag.startY;
              drag.curDx = dx;
              drag.curDy = dy;
              if (drag.holdDrag) {
                // Modo arrastar 60fps: medalhão segue o dedo, preso
                // na tela e acima da navegação, escrito direto no
                // DOM (translate3d) — estado só no soltar.
                const x = Math.min(Math.max(8, drag.baseX + dx), window.innerWidth - MEDALLION_SIZE - 8);
                const y = Math.min(Math.max(8, drag.baseY + dy), window.innerHeight - MEDALLION_SIZE - 84);
                dragPosRef.current = { x, y };
                const wrap = wrapRef.current;
                if (wrap) {
                  wrap.style.transition = "none";
                  wrap.style.transform = `translate3d(${x - drag.baseX}px, ${y - drag.baseY}px, 0)`;
                }
                return;
              }
              const sample = { dx, dy, elapsedMs: performance.now() - drag.startedAt };
              if (Math.hypot(dx, dy) >= 10 && holdTimerRef.current) {
                window.clearTimeout(holdTimerRef.current);
                holdTimerRef.current = null;
              }
              const dir = swipeDirection(dx, dy);
              if (dir && sample.elapsedMs <= 400) drag.lockedSwipe = dir;
              setGestureHint(drag.lockedSwipe ?? dir);
              // Acompanha o dedo amortecido e acende conforme
              // chega no limiar — direto no DOM, sem re-render.
              if (drag.lockedSwipe ?? dir) applySwipeFollow(dx, dy);
            }}
            onPointerUp={(event) => {
              const drag = dragRef.current;
              // Segundo dedo soltando não mexe no gesto do primeiro.
              if (!drag || event.pointerId !== drag.pointerId) return;
              dragRef.current = null;
              if (holdTimerRef.current) { window.clearTimeout(holdTimerRef.current); holdTimerRef.current = null; }
              setGestureHint(null);
              if (drag.holdDrag) {
                // Commit único do arrasto 60fps: limpa o transform
                // direto no DOM e só agora vira estado.
                const wrap = wrapRef.current;
                if (wrap) {
                  wrap.style.transition = "none";
                  wrap.style.transform = "";
                }
              }
              resetSwipeFollow();
              const gesture = drag.holdDrag
                ? "drag"
                : drag.lockedSwipe
                ? (drag.lockedSwipe === "up" ? "swipe-up" : drag.lockedSwipe === "down" ? "swipe-down" : "swipe-side")
                : classifyGesture(
                { dx: event.clientX - drag.startX, dy: event.clientY - drag.startY, elapsedMs: performance.now() - drag.startedAt },
                { dragging: drag.moved },
                );
              if (gesture === "drag") {
                gestureHandledRef.current = true;
                const finalPos = dragPosRef.current ?? drag.prevPos;
                dragPosRef.current = null;
                setMedallionPos(finalPos);
                // Só salva se arrastou de verdade: segurar e soltar
                // parado não fixa o medalhão onde ele nem estava.
                const movedPx = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
                if (movedPx >= 10 && finalPos) {
                  try { window.localStorage.setItem("bino-medallion-pos", JSON.stringify(finalPos)); } catch { /* sem salvar */ }
                }
              } else if (gesture === "swipe-up") {
                // Repetir o gesto fecha o painel (cancelar óbvio).
                // Deslizar gravando descarta: nada captura escondido.
                gestureHandledRef.current = true;
                cancelRecording();
                surfaceEvent("swipe-up");
              } else if (gesture === "swipe-side") {
                // Repetir pro lado fecha caixa + conversa compacta
                // (só esconde). Com a bolinha fechada, reabre
                // exatamente onde parou.
                gestureHandledRef.current = true;
                cancelRecording();
                if (surface === "idle") restoreGestureSurface();
                else surfaceEvent("swipe-side");
              } else if (gesture === "swipe-down") {
                // Gesto reverso: deslizar pra baixo fecha o que abriu.
                gestureHandledRef.current = true;
                cancelRecording();
                surfaceEvent("swipe-down");
              } else if (gesture === "none") {
                gestureHandledRef.current = true;
              }
              setDragMode(false);
            }}
            onPointerCancel={(event) => {
              if (dragRef.current && event.pointerId !== dragRef.current.pointerId) return;
              gestureHandledRef.current = false;
              if (holdTimerRef.current) { window.clearTimeout(holdTimerRef.current); holdTimerRef.current = null; }
              // Cancelou no meio do arrasto: limpa o transform do
              // DOM e volta pra onde estava.
              if (dragRef.current?.holdDrag) {
                const wrap = wrapRef.current;
                if (wrap) {
                  wrap.style.transition = "none";
                  wrap.style.transform = "";
                }
                setMedallionPos(dragRef.current.prevPos);
              }
              dragPosRef.current = null;
              dragRef.current = null;
              setDragMode(false);
              setGestureHint(null);
              resetSwipeFollow();
            }}
            data-dragging={dragMode || undefined}
            className={`relative flex h-[70px] w-[70px] touch-none select-none items-center justify-center rounded-full bg-[#040F09] transition-transform ${medallionRingClass}`}
          >
            {/* Medalhão vivo: na caixinha compacta (sem cabeçalho
                próprio) ele reage ao estado real — ouvindo,
                pensando, repouso, sem sinal. */}
            {online && !dragMode && (recording || recordingPending || sending) && (
              <span aria-hidden="true" className="bino-ring-active pointer-events-none absolute inset-0 rounded-full ring-2 ring-[#81F16C]/60" />
            )}
            <BinoAvatar
              size="full"
              animated={!miniOpen && !medallionExpanded}
              situation={medallionSituation}
            />
            {dragMode && (
              <span aria-live="polite" data-testid="bino-drag-hint" className={`bino-hint-pill-in pointer-events-none absolute -top-10 z-10 whitespace-nowrap rounded-full bg-lime-400 px-3 py-1.5 text-xs font-black text-black shadow-lg ${medallionOnLeft ? "left-0" : "right-0"}`}>
                Arrasta pra onde quiser — solta pra deixar aqui
              </span>
            )}
            {!online && (
              <span aria-hidden="true" className="absolute bottom-1 right-1 h-3.5 w-3.5 rounded-full border-2 border-card bg-amber-500" />
            )}
            {/* Dica permanente de deslize, só no estado bolinha: setinha
                ^ subindo em loop (opções rápidas) e uma discretinha pro
                lado (digitar/gravar). Nunca somem; o aria-label do botão
                já explica os gestos pra leitor de tela. */}
            {!dragMode && (medallionExpanded || composerOpen || miniOpen) && (
              <span aria-hidden="true" className="pointer-events-none absolute -bottom-[22px] left-1/2 -translate-x-1/2">
                <span data-testid="bino-hint-down" className="bino-hint-down flex items-center justify-center text-[#81F16C] opacity-65">
                  <FontAwesomeIcon icon={iconChevronDown} className="h-4 w-4" />
                </span>
              </span>
            )}
            {!dragMode && !medallionExpanded && !composerOpen && !miniOpen && (
              <>
                <span aria-hidden="true" className="pointer-events-none absolute -top-[22px] left-1/2 -translate-x-1/2">
                  <span data-testid="bino-hint-up" className="bino-hint-up flex items-center justify-center text-[#81F16C] opacity-65">
                    <FontAwesomeIcon icon={iconChevronUp} className="h-4 w-4" />
                  </span>
                </span>
                <span aria-hidden="true" className={`pointer-events-none absolute top-1/2 -translate-y-1/2 ${medallionOnLeft ? "-right-[22px]" : "-left-[22px]"}`}>
                  <span data-testid="bino-hint-side" className={`${medallionOnLeft ? "bino-hint-side-right" : "bino-hint-side-left"} flex items-center justify-center text-[#81F16C] opacity-65`}>
                    <FontAwesomeIcon icon={medallionOnLeft ? iconChevronRight : iconChevronLeft} className="h-4 w-4" />
                  </span>
                </span>
              </>
            )}
          </button>
        </div>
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
          <div className="absolute inset-x-2 bottom-2 flex max-h-[92vh] flex-col overflow-hidden rounded-[1.75rem] border border-border/60 bg-background shadow-2xl">
            {view === "list" && (
            <div className="px-5 pb-2 pt-5">
              <div className="flex items-center gap-3">
                <BinoAvatar size="lg" situation={!online ? "sem-sinal" : visibleConversations.length === 0 ? (searching ? "procurando" : "recepcao") : "repouso"} />
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl font-bold leading-tight text-foreground">Bino</h2>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-muted-foreground">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 rounded-full ${online ? "bg-green-500" : "bg-amber-500"}`}
                    />
                    {online ? "Na escuta" : "Sem sinal"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeChat}
                  aria-label="Fechar o chat do Bino"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <FontAwesomeIcon icon={iconX} className="h-5 w-5" />
                </button>
              </div>
            </div>

            )}
            {view === "list" && (
              <div className="flex min-h-0 flex-1 flex-col px-3 pb-3">
                {/* Pesquisa: pequena, cinza e com lupa — visivelmente uma
                    pesquisa, nunca um campo de pergunta. O campo de pergunta
                    é grande, verde e fica só dentro da conversa. */}
                <div className="mx-2 flex items-center gap-2.5 rounded-full bg-muted/70 px-4 transition focus-within:bg-muted">
                  <FontAwesomeIcon
                    icon={iconSearch}
                    className="h-4 w-4 shrink-0 text-muted-foreground"
                  />
                  <label htmlFor="bino-chat-search" className="sr-only">
                    Buscar conversa
                  </label>
                  <input
                    id="bino-chat-search"
                    data-testid="bino-chat-search"
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar conversa"
                    className="h-12 min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground"
                  />
                  {searching && (
                    <button
                      type="button"
                      data-testid="bino-chat-search-clear"
                      onClick={() => setSearch("")}
                      aria-label="Limpar busca"
                      className="flex h-8 min-w-8 items-center justify-center rounded-full bg-muted text-foreground"
                    >
                      <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {searching && (
                  <p className="mt-2 flex items-center justify-between px-1 text-xs text-muted-foreground">
                    <span>
                      {visibleConversations.length === 0
                        ? "Nada com esse texto."
                        : `${visibleConversations.length} conversa${visibleConversations.length === 1 ? "" : "s"} encontrada${visibleConversations.length === 1 ? "" : "s"}.`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      className="font-bold text-primary-text"
                    >
                      Limpar busca
                    </button>
                  </p>
                )}

                <div className="mx-2 mt-3 flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="bino-chat-new"
                    onClick={startNewChat}
                    className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-lime-400 px-4 text-[15px] font-bold text-black transition hover:bg-lime-300 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  >
                    <FontAwesomeIcon icon={iconPlus} className="h-5 w-5" />
                    <span>Nova conversa</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setView("settings")}
                    aria-label="Configurações do Bino"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <FontAwesomeIcon icon={iconSettings} className="h-5 w-5" />
                  </button>
                </div>

                <p className="mt-5 px-4 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Recentes
                </p>
                <div
                  data-testid="bino-chat-list"
                  onScroll={() => setMenuChatId(null)}
                  className="mt-1 min-h-0 flex-1 overflow-y-auto pb-2"
                >
                  {visibleConversations.length === 0 && (
                    <div className="flex flex-col items-center px-6 py-10 text-center">
                      <p className="text-sm font-bold text-foreground">
                        {searching ? "Nenhuma conversa com esse texto." : "Nenhuma conversa ainda."}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {searching
                          ? "Tenta outra palavra — a busca é por palavra, não pela frase inteira."
                          : "Toca em Nova conversa pra falar comigo."}
                      </p>
                      {searching && (
                        <button
                          type="button"
                          onClick={() => setSearch("")}
                          className="mt-4 inline-flex h-11 items-center rounded-full bg-muted px-5 text-sm font-bold text-foreground transition hover:bg-muted/80 active:scale-[0.98]"
                        >
                          Ver todas as conversas
                        </button>
                      )}
                    </div>
                  )}

                  {visibleConversations.map((chat) => {
                    const displayTitle = displayBinoTitle(chat);
                    const lastMessage = chat.messages[chat.messages.length - 1];
                    const hasPending = chat.messages.some((message) => message.pending);
                    return (
                      <div key={chat.id} className="relative">
                        <div className="group flex items-center gap-1 rounded-2xl px-2 py-1 transition hover:bg-foreground/[0.04]">
                          <button
                            type="button"
                            onClick={() => openConversation(chat.id)}
                            className="min-w-0 flex-1 rounded-xl px-2 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <span className="flex items-baseline justify-between gap-3">
                              <span className="truncate text-[15px] font-semibold text-foreground">
                                {displayTitle}
                              </span>
                              <span className="shrink-0 text-xs text-muted-foreground">
                                {formatBinoListDate(chat.updatedAt)}
                              </span>
                            </span>
                            <span className="mt-0.5 flex items-center gap-2">
                              <span className="block truncate text-[13px] text-muted-foreground">
                                {lastMessage
                                  ? stripBinoMarkdown(lastMessage.text)
                                  : "Conversa vazia"}
                              </span>
                              {hasPending && (
                                <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                  Guardada
                                </span>
                              )}
                            </span>
                          </button>
                          {renamingId !== chat.id && confirmDeleteId !== chat.id && (
                            <button
                              type="button"
                              aria-label={`Opções da conversa ${displayTitle}`}
                              aria-haspopup="menu"
                              aria-expanded={menuChatId === chat.id}
                              onClick={() =>
                                setMenuChatId((current) =>
                                  current === chat.id ? null : chat.id,
                                )
                              }
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                              <FontAwesomeIcon icon={iconMoreVertical} className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                        {menuChatId === chat.id && (
                          <>
                          <button
                            type="button"
                            aria-hidden="true"
                            tabIndex={-1}
                            data-testid="bino-chat-menu-backdrop"
                            className="fixed inset-0 z-10 cursor-default"
                            onClick={() => setMenuChatId(null)}
                          />
                          <div
                            role="menu"
                            tabIndex={-1}
                            ref={(el) => {
                            if (el && !el.dataset.focused) {
                              el.dataset.focused = "1";
                              el.focus();
                            }
                          }}
                            aria-label={`Opções da conversa ${displayTitle}`}
                            className="absolute right-3 top-12 z-20 w-52 overflow-hidden rounded-2xl border border-border/60 bg-card py-1.5 shadow-xl outline-none"
                            onKeyDown={(event) => {
                              if (event.key === "Escape") {
                                event.stopPropagation();
                                setMenuChatId(null);
                              }
                              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                                event.preventDefault();
                                const items = Array.from(
                                  event.currentTarget.querySelectorAll<HTMLButtonElement>(
                                    '[role="menuitem"]',
                                  ),
                                );
                                const index = items.indexOf(
                                  document.activeElement as HTMLButtonElement,
                                );
                                const next =
                                  event.key === "ArrowDown"
                                    ? items[(index + 1) % items.length]
                                    : items[(index - 1 + items.length) % items.length];
                                next?.focus();
                              }
                            }}
                          >
                            <button
                              type="button"
                              role="menuitem"
                              aria-label={`Renomear conversa ${displayTitle}`}
                              onClick={() => {
                                setMenuChatId(null);
                                setRenamingId(chat.id);
                                setRenameValue(displayTitle);
                              }}
                              className="flex h-11 w-full items-center gap-3 px-4 text-left text-sm font-medium text-foreground transition hover:bg-foreground/[0.06]"
                            >
                              <FontAwesomeIcon icon={iconPencil} className="h-4 w-4 text-muted-foreground" />
                              Renomear
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              aria-label={`Excluir conversa ${displayTitle}`}
                              onClick={() => {
                                setMenuChatId(null);
                                setConfirmDeleteId(chat.id);
                              }}
                              className="flex h-11 w-full items-center gap-3 px-4 text-left text-sm font-medium text-destructive transition hover:bg-destructive/10"
                            >
                              <FontAwesomeIcon icon={iconTrash2} className="h-4 w-4" />
                              Excluir
                            </button>
                          </div>
                          </>
                        )}
                        {renamingId === chat.id && (
                          <div className="flex items-center gap-2 px-4 pb-3 pt-1">
                            <input
                              data-testid="bino-chat-rename-input"
                              value={renameValue}
                              onChange={(event) => setRenameValue(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === "Escape") {
                                  event.stopPropagation();
                                  setRenamingId(null);
                                }
                              }}
                              aria-label="Novo nome da conversa"
                              autoFocus
                              className="h-11 min-w-0 flex-1 rounded-full bg-muted/70 px-4 text-[15px] text-foreground outline-none transition focus:bg-muted focus:ring-2 focus:ring-primary"
                            />
                            <button
                              type="button"
                              aria-label="Salvar novo nome"
                              onClick={() => {
                                renameBinoConversation(userId, chat.id, renameValue);
                                setConversations(listBinoConversations(userId));
                                setRenamingId(null);
                              }}
                              className="flex h-11 shrink-0 items-center justify-center rounded-full bg-lime-400 px-5 text-sm font-bold text-black transition hover:bg-lime-300 active:scale-95"
                            >
                              Salvar
                            </button>
                            <button
                              type="button"
                              aria-label="Cancelar renomear"
                              onClick={() => setRenamingId(null)}
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] active:scale-95"
                            >
                              <FontAwesomeIcon icon={iconX} className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                        {confirmDeleteId === chat.id && (
                          <div className="flex items-center gap-2 px-4 pb-3 pt-1">
                            <p className="min-w-0 flex-1 text-sm text-muted-foreground">
                              Excluir esta conversa?
                            </p>
                            <button
                              type="button"
                              aria-label="Confirmar exclusão da conversa"
                              onClick={() => handleDelete(chat.id)}
                              className="flex h-11 shrink-0 items-center justify-center rounded-full bg-destructive px-5 text-sm font-bold text-destructive-foreground transition active:scale-95"
                            >
                              Excluir
                            </button>
                            <button
                              type="button"
                              aria-label="Cancelar exclusão"
                              onClick={() => setConfirmDeleteId(null)}
                              className="flex h-11 shrink-0 items-center justify-center rounded-full bg-muted px-5 text-sm font-bold text-foreground transition hover:bg-muted/80 active:scale-95"
                            >
                              Cancelar
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {view === "settings" && (
              <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-3">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setView("list")}
                    className="-ml-2 flex h-11 items-center gap-2 rounded-full px-3 text-sm font-semibold text-foreground transition hover:bg-foreground/[0.06] active:scale-[0.98]"
                  >
                    <FontAwesomeIcon icon={iconArrowLeft} className="h-4 w-4" />
                    Voltar para as conversas
                  </button>
                  <button
                    type="button"
                    onClick={closeChat}
                    aria-label="Fechar o chat do Bino"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <FontAwesomeIcon icon={iconX} className="h-5 w-5" />
                  </button>
                </div>

                <section className="mt-2" aria-label="O que eu guardo de ti">
                  <h3 className="text-base font-bold text-foreground">
                    O que eu guardo de ti
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    Hoje eu guardo nossas conversas só neste celular — é daqui
                    que eu lembro do que a gente conversou. Ainda não tenho
                    memória no servidor: se você trocar de celular ou apagar
                    aqui, eu não consigo recuperar. Fotos e áudios que
                    couberam ficam junto da conversa, também só neste celular.
                  </p>
                  {pendingCount > 0 && (
                    <p className="mt-2 text-xs font-semibold text-muted-foreground">
                      {pendingCount === 1
                        ? "Tem 1 pergunta guardada esperando sinal pra eu enviar."
                        : `Tem ${pendingCount} perguntas guardadas esperando sinal pra eu enviar.`}
                    </p>
                  )}

                  {conversations.length === 0 ? (
                    <p
                      data-testid="bino-memory-empty"
                      className="mt-4 rounded-2xl bg-muted/60 px-4 py-3 text-sm font-semibold text-muted-foreground"
                    >
                      Ainda não guardei nenhuma conversa neste celular.
                    </p>
                  ) : (
                    <ul className="mt-2 divide-y divide-border/60">
                      {conversations.map((chat) => {
                        const memoryTitle = displayBinoTitle(chat);
                        const messageCount = chat.messages.length;
                        const hasPending = chat.messages.some(
                          (message) => message.pending,
                        );
                        return (
                          <li key={chat.id} data-testid="bino-memory-item" className="py-2">
                            <div className="flex items-center gap-1">
                              <div className="min-w-0 flex-1 px-1 py-1">
                                <p className="truncate text-[15px] font-semibold text-foreground">
                                  {memoryTitle}
                                </p>
                                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs tabular-nums text-muted-foreground">
                                  <span>{formatMemoryDate(chat.updatedAt)}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {messageCount === 1
                                      ? "1 mensagem"
                                      : `${messageCount} mensagens`}
                                  </span>
                                  {hasPending && (
                                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                      Guardada sem sinal
                                    </span>
                                  )}
                                </p>
                              </div>
                              {renamingId !== chat.id && confirmDeleteId !== chat.id && (
                                <>
                                  <button
                                    type="button"
                                    data-testid="bino-memory-rename"
                                    aria-label={`Renomear conversa guardada ${memoryTitle}`}
                                    onClick={() => {
                                      setConfirmDeleteId(null);
                                      setRenamingId(chat.id);
                                      setRenameValue(memoryTitle);
                                    }}
                                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                  >
                                    <FontAwesomeIcon icon={iconPencil} className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    data-testid="bino-memory-delete"
                                    aria-label={`Apagar conversa guardada ${memoryTitle}`}
                                    onClick={() => {
                                      setRenamingId(null);
                                      setConfirmDeleteId(chat.id);
                                    }}
                                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                  >
                                    <FontAwesomeIcon icon={iconTrash2} className="h-4 w-4" />
                                  </button>
                                </>
                              )}
                            </div>
                            {renamingId === chat.id && (
                              <div className="flex items-center gap-2 px-1 pb-2 pt-1">
                                <input
                                  data-testid="bino-memory-rename-input"
                                  value={renameValue}
                                  onChange={(event) => setRenameValue(event.target.value)}
                                  onKeyDown={(event) => {
                                    if (event.key === "Escape") {
                                      event.stopPropagation();
                                      setRenamingId(null);
                                    }
                                  }}
                                  aria-label="Novo nome da conversa guardada"
                                  autoFocus
                                  className="h-11 min-w-0 flex-1 rounded-full bg-muted/70 px-4 text-[15px] text-foreground outline-none transition focus:bg-muted focus:ring-2 focus:ring-primary"
                                />
                                <button
                                  type="button"
                                  aria-label="Salvar novo nome da conversa guardada"
                                  onClick={() => {
                                    const clean = renameValue
                                      .replace(/\s+/g, " ")
                                      .trim()
                                      .slice(0, 60);
                                    if (clean) {
                                      renameBinoConversation(userId, chat.id, clean);
                                      setConversations((current) =>
                                        current.map((entry) =>
                                          entry.id === chat.id
                                            ? {
                                                ...entry,
                                                title: clean,
                                                updatedAt: new Date().toISOString(),
                                              }
                                            : entry,
                                        ),
                                      );
                                    }
                                    setRenamingId(null);
                                  }}
                                  className="flex h-11 shrink-0 items-center justify-center rounded-full bg-lime-400 px-5 text-sm font-bold text-black transition hover:bg-lime-300 active:scale-95"
                                >
                                  Salvar
                                </button>
                                <button
                                  type="button"
                                  aria-label="Cancelar renomear conversa guardada"
                                  onClick={() => setRenamingId(null)}
                                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] active:scale-95"
                                >
                                  <FontAwesomeIcon icon={iconX} className="h-4 w-4" />
                                </button>
                              </div>
                            )}
                            {confirmDeleteId === chat.id && (
                              <div className="flex items-center gap-2 px-1 pb-2 pt-1">
                                <p className="min-w-0 flex-1 text-sm text-muted-foreground">
                                  Apagar esta conversa deste celular? Não dá pra desfazer.
                                </p>
                                <button
                                  type="button"
                                  data-testid="bino-memory-delete-confirm"
                                  aria-label={`Confirmar apagar conversa guardada ${memoryTitle}`}
                                  onClick={() => handleDelete(chat.id)}
                                  className="flex h-11 shrink-0 items-center justify-center rounded-full bg-destructive px-5 text-sm font-bold text-destructive-foreground transition active:scale-95"
                                >
                                  Apagar
                                </button>
                                <button
                                  type="button"
                                  aria-label="Cancelar apagar conversa guardada"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="flex h-11 shrink-0 items-center justify-center rounded-full bg-muted px-5 text-sm font-bold text-foreground transition hover:bg-muted/80 active:scale-95"
                                >
                                  Cancelar
                                </button>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {conversations.length > 0 &&
                    (confirmClearAll ? (
                      <span className="mt-4 flex gap-2">
                        <button
                          type="button"
                          data-testid="bino-chat-clear-confirm"
                          onClick={handleClearAll}
                          className="flex h-12 flex-1 items-center justify-center rounded-full bg-destructive px-4 text-sm font-bold text-destructive-foreground transition active:scale-[0.98]"
                        >
                          Apagar tudo
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAll(false)}
                          className="flex h-12 flex-1 items-center justify-center rounded-full bg-muted px-4 text-sm font-bold text-foreground transition hover:bg-muted/80 active:scale-[0.98]"
                        >
                          Cancelar
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        data-testid="bino-chat-clear"
                        onClick={() => setConfirmClearAll(true)}
                        className="mt-4 flex h-12 w-full items-center justify-center rounded-full bg-destructive/10 px-4 text-sm font-bold text-destructive transition hover:bg-destructive/15 active:scale-[0.98]"
                      >
                        Apagar tudo que eu guardo de ti
                      </button>
                    ))}
                  {confirmClearAll && conversations.length > 0 && (
                    <p className="mt-2 text-xs font-semibold text-muted-foreground">
                      Isso apaga todas as conversas, fotos, áudios e perguntas
                      guardadas neste celular. Não dá pra desfazer.
                    </p>
                  )}
                </section>

                <section className="mt-8 border-t border-border/60 pt-6">
                  <h3 className="text-base font-bold text-foreground">IA offline</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    A IA offline ainda não chegou. Quando chegar, você escolhe uma vez se quer
                    baixar ou continuar só com a versão online. As opções vão ser:
                  </p>
                  <ul className="mt-2 divide-y divide-border/60">
                    {OFFLINE_OPTIONS.map((option) => (
                      <li
                        key={option.name}
                        className="flex items-center justify-between gap-3 py-3"
                      >
                        <span className="text-sm font-bold text-foreground">
                          {option.name} — {option.model}
                          <span className="block text-xs font-normal text-muted-foreground">
                            {option.hint}
                          </span>
                        </span>
                        <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">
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
              </div>
            )}

            {view === "chat" && (
              <>
                <div className="flex items-center gap-1 px-3 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      stopRecordingOnLeave();
                      setView("list");
                    }}
                    aria-label="Voltar para as conversas"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <FontAwesomeIcon icon={iconArrowLeft} className="h-4 w-4" />
                  </button>
                  <BinoAvatar size="lg" situation={headerSituation({ recording, speaking: speakingCount > 0, sending, thinkingLong, typing: Boolean(typingMessageId), error: Boolean(error) || failedSends.some((entry) => entry.conversationId === active.id), reaction, online })} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-semibold leading-tight text-foreground">
                      Bino
                    </p>
                    <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full ${online ? "bg-green-500" : "bg-amber-500"}`}
                      />
                      {online ? "Na escuta" : "Sem sinal"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      stopRecordingOnLeave();
                      setView("settings");
                    }}
                    aria-label="Configurações do Bino"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <FontAwesomeIcon icon={iconSettings} className="h-4 w-4" />
                  </button>
                <button
                    type="button"
                    onClick={closeChat}
                    aria-label="Fechar o chat do Bino"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <FontAwesomeIcon icon={iconX} className="h-5 w-5" />
                  </button>
                </div>

                <div
                  data-testid="bino-chat-messages"
                  className="max-h-[55vh] flex-1 space-y-5 overflow-y-auto px-5 py-4"
                >
                  {!online && !sending && (
                    <div
                      data-testid="bino-chat-offline"
                      role="status"
                      className="flex items-center gap-3 rounded-2xl bg-amber-500/10 px-4 py-3"
                    >
                      <p className="text-sm font-semibold text-foreground">
                        Sem sinal agora. Pode mandar que eu salvo e envio quando voltar.
                      </p>
                    </div>
                  )}

                  {!userId && (
                    <div role="alert" className="rounded-2xl bg-warning/10 px-4 py-3 text-sm font-medium text-foreground">
                      Entre na sua conta pra falar comigo.
                    </div>
                  )}

                  {messages.map((message) => (
                    <div
                      key={message.id}
                      className={`flex gap-2 ${message.role === "user" ? "justify-end" : "justify-start"}`}
                    >
                      <div className={`flex flex-col ${message.role === "user" ? "max-w-[85%]" : "w-full"}`}>
                      <div
                        className={`text-[15px] leading-relaxed ${
                          message.role === "user"
                            ? "rounded-[1.4rem] rounded-br-md bg-muted px-4 py-2.5 text-foreground"
                            : "text-foreground"
                        }`}
                      >
                        {message.role === "bino" ? (
                          <>
                            {message.voiceAudioUrl && (
                              <span className="mb-2 block max-w-sm rounded-[1.4rem] rounded-bl-md bg-muted px-4 py-3">
                                <BinoAudioBubble
                                  src={message.voiceAudioUrl}
                                  durationSeconds={message.voiceDurationSeconds ?? 0}
                                  transcript=""
                                  voiceLabel="Minha voz"
                                  onPlayingChange={handleSpeakingChange}
                                />
                              </span>
                            )}
                            {message.voiceFallback && (
                              <span role="status" className="mb-2 block text-[12px] text-muted-foreground">
                                {voiceFallbackNotice(message)}
                              </span>
                            )}
                          <BinoMessage
                            fecharGlossarioSinal={fecharGlossarioSinal}
                            text={message.text}
                            animate={message.id === typingMessageId}
                            onTypingDone={() =>
                              setTypingMessageId((current) =>
                                current === message.id ? null : current,
                              )
                            }
                          />
                          </>
                        ) : message.imageAttached ? (
                          <span className="block">
                            {message.imageUrl ? (
                              <button
                                type="button"
                                aria-label="Ampliar a foto que você me mandou"
                                onClick={() =>
                                  setImageViewer({
                                    src: message.imageUrl as string,
                                    alt: "Foto que você me mandou",
                                  })
                                }
                                className="block w-full overflow-hidden rounded-[1.1rem] transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                              >
                                <img
                                  src={message.imageUrl}
                                  alt="Foto que você me mandou"
                                  data-testid="bino-chat-image"
                                  className="max-h-72 w-full object-cover"
                                />
                              </button>
                            ) : (
                              <span className="flex items-center gap-2 text-sm font-bold text-muted-foreground">
                                <FontAwesomeIcon icon={iconImage} className="h-5 w-5" aria-hidden="true" />
                                Foto enviada
                                <span className="text-[11px] font-medium">
                                  (não coube guardar neste celular)
                                </span>
                              </span>
                            )}
                            {message.text !== "[Foto]" && (
                              <span className="mt-1.5 block whitespace-pre-wrap break-words">
                                {message.text}
                              </span>
                            )}
                          </span>
                        ) : message.audioUrl ? (
                          <BinoAudioBubble
                            src={message.audioUrl}
                            durationSeconds={message.audioDurationSeconds ?? 0}
                            transcript={message.text}
                          />
                        ) : (
                          <p className="whitespace-pre-wrap break-words">{message.text}</p>
                        )}
                        {message.role === "user" && message.pending && (
                          <span className="mt-1 flex items-center justify-end gap-2">
                            <span className="text-[11px] text-muted-foreground">
                              {deliveringMessageId === message.id
                                ? "Enviando…"
                                : online
                                  ? "Aguardando envio"
                                  : "Aguardando sinal"}
                            </span>
                            {deliveringMessageId !== message.id &&
                              pendingQueue.some(
                                (item) =>
                                  item.conversationId === active.id &&
                                  (item.messageId ?? item.queueId) ===
                                    message.id,
                              ) && (
                                <button
                                  type="button"
                                  data-testid="bino-chat-cancel-queued"
                                  onClick={() =>
                                    cancelQueuedMessage(active.id, message.id)
                                  }
                                  className="flex min-h-11 items-center rounded-full bg-muted px-3 text-[11px] font-bold text-foreground transition hover:bg-muted/80 active:scale-95"
                                >
                                  Cancelar envio
                                </button>
                              )}
                          </span>
                        )}
                      </div>
                      {message.role === "user" &&
                        failedSends
                          .filter(
                            (entry) =>
                              entry.conversationId === active.id &&
                              (entry.messageId === message.id ||
                                entry.bubbleId === message.id),
                          )
                          .map((entry) => {
                            const index = failedSends
                              .filter((item) => item.conversationId === active.id)
                              .indexOf(entry);
                            return (
                              <div
                                key={entry.messageId ?? message.id}
                                role="alert"
                                data-testid="bino-chat-error"
                                className="mt-2 rounded-2xl bg-warning/10 px-3.5 py-3"
                              >
                                <p className="text-sm font-semibold text-foreground">
                                  {entry.error ?? error ?? "Não consegui responder agora."}
                                </p>
                                <span className="mt-2 flex gap-2">
                                  <button
                                    type="button"
                                    data-testid="bino-chat-retry"
                                    disabled={index > 0 || sending}
                                    onClick={() => void retrySend(entry)}
                                    className="flex min-h-11 flex-1 items-center justify-center rounded-full bg-lime-400 px-4 text-sm font-bold text-black transition hover:bg-lime-300 active:scale-[0.98] disabled:opacity-50"
                                  >
                                    {index > 0
                                      ? "Tentar de novo (depois da anterior)"
                                      : "Tentar de novo"}
                                  </button>
                                  <button
                                    type="button"
                                    data-testid="bino-chat-discard-failed"
                                    onClick={() => discardFailedSend(entry)}
                                    className="flex min-h-11 items-center justify-center rounded-full bg-muted px-4 text-sm font-bold text-foreground transition hover:bg-muted/80 active:scale-[0.98]"
                                  >
                                    Apagar
                                  </button>
                                </span>
                              </div>
                            );
                          })}
                      {message.role === "bino" && message.proposal && (
                        <BinoProposalCard
                          message={message}
                          undoing={undoingProposalIds.has(message.id)}
                          onConfirm={(fullTank, km) => void confirmCard(active.id, message, fullTank, km)}
                          onCancel={() => cancelCard(active.id, message)}
                          onUndo={() => void undoCard(active.id, message)}
                        />
                      )}
                      {message.role === "bino" && message.batchProposal && (
                        <BinoBatchProposalCard
                          message={message}
                          undoing={undoingProposalIds.has(message.id)}
                          onConfirm={(batch) => void confirmCard(active.id, message, undefined, undefined, batch)}
                          onCancel={() => cancelCard(active.id, message)}
                          onUndo={() => void undoCard(active.id, message)}
                          onDraftsChange={(drafts) =>
                            patchBatchDrafts(active.id, message, drafts)
                          }
                        />
                      )}
                      {message.role === "bino" && message.skillProposal && (
                        <BinoSkillCard
                          message={message}
                          undoing={undoingProposalIds.has(message.id)}
                          onConfirm={() => void confirmCard(active.id, message)}
                          onCancel={() => cancelCard(active.id, message)}
                          onUndo={() => void undoCard(active.id, message)}
                          onOpenTrip={onOpenTrip ? (tripId) => { setOpen(false); onOpenTrip(tripId); } : undefined}
                        />
                      )}
                      {message.role === "bino" && message.summary && (
                        <BinoSummaryCard summary={message.summary} />
                      )}
                      {message.role === "bino" && (
                        <BinoReplyActions
                          message={message}
                          copied={copiedMessageId === message.id}
                          redoDisabled={
                            sending ||
                            !online ||
                            message.proposalStatus === "salvando"
                          }
                          onCopy={() => void copyReply(message)}
                          onRate={(feedback) => rateReply(message.id, feedback)}
                          onRegenerate={(mode) => void regenerateReply(message, mode)}
                          onSpeakingChange={handleSpeakingChange}
                        />
                      )}
                      </div>
                    </div>
                  ))}

                  <div ref={messagesEndRef} />
                </div>

                {/* Indicador do Bino respondendo: fica fora da lista, sem
                    bloquear o campo de pergunta. "Pensando…" enquanto a
                    resposta não volta, "Digitando…" enquanto ela aparece
                    letra por letra na bolha. */}
                {((sending && (online || canStop)) || typingMessageId) && (
                  <div className="flex items-center gap-2 px-4 pb-1" role="status" aria-live="polite">
                    {!(sending && !online) && (
                      <BinoStatusIndicator
                        phase={
                          sending
                            ? thinkingLong
                              ? "thinking-long"
                              : "thinking"
                            : "typing"
                        }
                      />
                    )}
                    {sending && canStop && (
                      <button
                        type="button"
                        data-testid="bino-action-stop"
                        onClick={stopGenerating}
                        aria-label="Parar de responder"
                        className="ml-auto flex h-11 items-center gap-2 rounded-full bg-muted/70 px-3.5 text-[13px] font-semibold text-foreground transition-all duration-150 hover:bg-muted active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <span className="h-2.5 w-2.5 rounded-[3px] bg-foreground" aria-hidden="true" />
                        Parar
                      </button>
                    )}
                  </div>
                )}

                {!error && secondaryError && (
                  <div
                    role="alert"
                    data-testid="bino-chat-secondary-error"
                    className="mx-5 mb-3 flex items-center gap-3 rounded-2xl bg-warning/10 px-4 py-3"
                  >
                    <p className="text-sm font-semibold text-foreground">
                      {secondaryError}
                    </p>
                  </div>
                )}

                {/* Erro com bolha mora na bolha (inline). Aqui só o
                    erro sem bolha (microfone, copiar) e o retry
                    legado que não casa com nenhuma bolha. */}
                {((error &&
                  !failedSends.some(
                    (entry) =>
                      entry.conversationId === active.id &&
                      entry.error === error,
                  )) ||
                  failedSends.some(
                    (entry) =>
                      entry.conversationId === active.id &&
                      !active.messages.some(
                        (message) =>
                          message.id === entry.messageId ||
                          message.id === entry.bubbleId,
                      ),
                  )) && (
                  <div
                    role="alert"
                    data-testid="bino-chat-error"
                    className="mx-5 mb-3 rounded-2xl bg-warning/10 px-4 py-3"
                  >
                    <p className="text-sm font-black text-foreground">
                      {errorTitle ?? "Não consegui responder"}
                    </p>
                    {error && (
                      <p className="mt-0.5 text-sm font-semibold text-foreground">{error}</p>
                    )}
                    {failedSends
                      .filter(
                        (entry) =>
                          entry.conversationId === active.id &&
                          !active.messages.some(
                            (message) =>
                              message.id === entry.messageId ||
                              message.id === entry.bubbleId,
                          ),
                      )
                      .map((entry, index) => (
                        <span key={entry.messageId ?? index} className="mt-2 block">
                          {entry.error && entry.error !== error && (
                            <p className="text-sm font-semibold text-foreground">{entry.error}</p>
                          )}
                          <span className="mt-2 flex gap-2">
                          <button
                            type="button"
                            data-testid="bino-chat-retry"
                            disabled={index > 0 || sending}
                            onClick={() => void retrySend(entry)}
                            className="flex min-h-11 flex-1 items-center justify-center rounded-full bg-lime-400 px-4 text-sm font-bold text-black transition hover:bg-lime-300 active:scale-[0.98] disabled:opacity-50"
                          >
                            Tentar de novo
                          </button>
                          <button
                            type="button"
                            data-testid="bino-chat-discard-failed"
                            onClick={() => discardFailedSend(entry)}
                            className="flex min-h-11 items-center justify-center rounded-full bg-muted px-4 text-sm font-bold text-foreground transition hover:bg-muted/80 active:scale-[0.98]"
                          >
                            Apagar
                          </button>
                          </span>
                        </span>
                      ))}
                    <button
                      type="button"
                      aria-label="Fechar erro"
                      onClick={() => {
                        if (
                          failedSends
                          .filter(
                            (entry) =>
                              entry.conversationId === active.id &&
                              !active.messages.some(
                                (message) =>
                                  message.id === entry.messageId ||
                                  message.id === entry.bubbleId,
                              ),
                          )
                          .every((entry) => discardFailedSend(entry))
                        ) {
                          clearError();
                        }
                      }}
                      className="mt-2 flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground active:scale-95"
                    >
                      <FontAwesomeIcon icon={iconX} className="h-4 w-4" />
                    </button>
                  </div>
                )}

                {storageFullNotice && (
                  <div
                    role="alert"
                    data-testid="bino-chat-storage-full"
                    className="mx-5 mb-3 rounded-2xl bg-warning/10 px-4 py-3"
                  >
                    <div className="flex items-center gap-3">
                      <p className="text-sm font-black text-foreground">
                        Não consegui salvar a conversa neste celular
                      </p>
                    </div>
                    <p className="mt-0.5 text-sm font-semibold text-foreground">
                      O celular está sem espaço — o que você escrever agora pode
                      se perder ao fechar o app. Libera espaço e tenta de novo.
                    </p>
                    <button
                      type="button"
                      aria-label="Entendi, fechar aviso"
                      onClick={() => setStorageFullNotice(false)}
                      className="mt-2 flex h-11 items-center justify-center rounded-full bg-muted px-5 text-sm font-bold text-foreground transition hover:bg-muted/80 active:scale-[0.98]"
                    >
                      Entendi
                    </button>
                  </div>
                )}

                {audioDroppedNotice && (
                  <div
                    role="status"
                    data-testid="bino-chat-audio-dropped"
                    className="mx-5 mb-3 rounded-2xl bg-warning/10 px-4 py-3"
                  >
                    <div className="flex items-center gap-3">
                      <p className="text-sm font-black text-foreground">
                        O áudio não coube no celular
                      </p>
                    </div>
                    <p className="mt-0.5 text-sm font-semibold text-foreground">
                      Apaguei o áudio para o resto da conversa não se perder. O
                      texto continua salvo.
                    </p>
                    <button
                      type="button"
                      aria-label="Entendi, fechar aviso"
                      onClick={() => setAudioDroppedNotice(false)}
                      className="mt-2 flex h-11 items-center justify-center rounded-full bg-muted px-5 text-sm font-bold text-foreground transition hover:bg-muted/80 active:scale-[0.98]"
                    >
                      Entendi
                    </button>
                  </div>
                )}

                {imageDroppedNotice && (
                  <div
                    role="status"
                    data-testid="bino-chat-image-dropped"
                    className="mx-5 mb-3 rounded-2xl bg-warning/10 px-4 py-3"
                  >
                    <div className="flex items-center gap-3">
                      <p className="text-sm font-black text-foreground">
                        A foto não coube no celular
                      </p>
                    </div>
                    <p className="mt-0.5 text-sm font-semibold text-foreground">
                      Soltei a foto para o resto da conversa não se perder. A
                      legenda e a minha resposta continuam salvas.
                    </p>
                    <button
                      type="button"
                      aria-label="Entendi, fechar aviso"
                      onClick={() => setImageDroppedNotice(false)}
                      className="mt-2 flex h-11 items-center justify-center rounded-full bg-muted px-5 text-sm font-bold text-foreground transition hover:bg-muted/80 active:scale-[0.98]"
                    >
                      Entendi
                    </button>
                  </div>
                )}

                {pendingCount > 0 && (
                  <div
                    data-testid="bino-chat-pending-notice"
                    role="status"
                    aria-live="polite"
                    className="mx-5 mb-3 flex items-center gap-3 rounded-2xl bg-muted/60 px-4 py-3 text-xs font-medium text-muted-foreground"
                  >
                    <span>{flushing
                      ? "Enviando suas perguntas guardadas…"
                      : online
                        ? `Pergunta guardada — envio assim que der. (${pendingCount} guardada${pendingCount === 1 ? "" : "s"})`
                        : `${BINO_PENDING_NOTICE} (${pendingCount} guardada${pendingCount === 1 ? "" : "s"})`}</span>
                  </div>
                )}

                {/* Sugestões sorteadas: 3 por vez, sem repetir as 3
                    anteriores. Tocar manda a pergunta e sorteia outras 3. */}
                {!messages.some((message) => message.role === "user") && !sending && !recording && !attachedForActive && (
                <div
                  data-testid="bino-chat-suggestions"
                  className="flex flex-wrap items-center gap-2 px-5 pb-1 pt-2"
                >
                  {suggestions.map((suggestion) => (
                    <button
                      key={suggestion.label}
                      type="button"
                      onClick={() => {
                        setSuggestions((current) =>
                          drawBinoSuggestions(
                            current.map((item) => item.label),
                          ),
                        );
                        void sendMessage(suggestion.prompt);
                      }}
                      className="h-11 shrink-0 rounded-full bg-muted/70 px-4 text-[13px] font-medium text-foreground transition hover:bg-muted active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      {suggestion.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    data-testid="bino-chat-more-suggestions"
                    aria-label="Mais sugestões"
                    onClick={() =>
                      setSuggestions((current) =>
                        drawBinoSuggestions(
                          current.map((item) => item.label),
                        ),
                      )
                    }
                    className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-muted/70 px-4 text-[13px] font-medium text-foreground transition hover:bg-muted active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <FontAwesomeIcon icon={iconRefreshCw} className="h-3.5 w-3.5" />
                    Mais
                  </button>
                </div>
                )}

                <form onSubmit={handleSubmit} className="bg-background px-4 pb-4 pt-2">
                  <label htmlFor="bino-chat-input" className="sr-only">
                    Escreva sua pergunta pra mim
                  </label>
                  {recording || recordingPending ? (
                    <BinoRecordingBar
                      seconds={recordingSeconds}
                      levels={recordingLevels}
                      silent={recordingSilent}
                      onSend={stopRecording}
                      onCancel={cancelRecording}
                      holdToSend={holdMicRecording}
                slideDx={holdSlide.dx}
                slideDy={holdSlide.dy}
                slideCancelArmed={holdSlide.cancelArmed}
                slideLockArmed={holdSlide.lockArmed}
                locked={recordingLocked}
                      pending={recordingPending}
                    />
                  ) : (
                  <>
                  {renderAttachMenu("chat")}
                  {renderImagePreview(active ? [active.id] : [])}
                  {/* Mesmo padrão da caixinha do gesto (Daniel,
                      2026-12-18): cartão elevado com borda e sombra,
                      campo interno em pílula, microfone à direita do
                      campo e enviar limão de 48px. */}
                  <div data-testid="bino-chat-composer" className="flex items-center gap-1 rounded-[1.75rem] border border-border/60 bg-card p-1.5 shadow-2xl transition focus-within:ring-2 focus-within:ring-primary/50">
                    <button
                      type="button"
                      data-testid="bino-chat-attach"
                      aria-label="Anexar uma foto pra mim"
                      aria-haspopup="menu"
                      aria-expanded={attachMenuFor === "chat"}
                      disabled={!userId || imageProcessing}
                      onClick={() => active && openAttachMenu("chat", active.id)}
                      className="flex h-11 min-w-11 items-center justify-center rounded-full text-foreground transition hover:bg-foreground/[0.06] active:scale-[0.97] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <FontAwesomeIcon icon={imageProcessing ? iconLoader2 : iconPlus} className={`h-5 w-5 ${imageProcessing ? "animate-spin" : ""}`} />
                    </button>
                    <textarea
                      ref={inputRef}
                      id="bino-chat-input"
                      data-testid="bino-chat-input"
                      value={input}
                      onChange={(event) => setInput(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault();
                          void sendMessage(input, attachedForActive);
                        }
                      }}
                      placeholder={
                        attachedForActive
                          ? "Legenda (opcional)…"
                          : "Fala ou digita…"
                      }
                      rows={1}
                      // O campo nunca trava enquanto o Bino responde: dá
                      // para ir digitando a próxima pergunta. Só sem login
                      // ele fica bloqueado.
                      disabled={!userId}
                      className="max-h-28 min-h-11 min-w-0 flex-1 resize-none rounded-[1.375rem] bg-muted/70 px-4 py-2.5 text-base leading-6 text-foreground outline-none transition focus:bg-muted placeholder:text-muted-foreground"
                    />
                    <button
                      type="button"
                      data-testid="bino-chat-mic"
                      {...micHoldProps(() => void startRecording())}
                      disabled={!userId}
                      aria-label="Gravar áudio: segure para gravar e solte para enviar, deslize para a esquerda para cancelar, ou toque para gravar com parar e cancelar"
                      className="flex h-11 w-11 shrink-0 touch-none select-none items-center justify-center rounded-full text-foreground transition [-webkit-touch-callout:none] hover:bg-foreground/[0.06] active:scale-95 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <FontAwesomeIcon icon={iconMic} className="pointer-events-none h-5 w-5" />
                    </button>
                    <button
                      type="submit"
                      data-testid="bino-chat-send"
                      disabled={
                        sending ||
                        imageProcessing ||
                        !userId ||
                        (input.trim().length === 0 && !attachedForActive)
                      }
                      aria-label="Enviar pergunta pra mim"
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-lime-400 text-black transition hover:bg-lime-300 active:scale-90 disabled:cursor-not-allowed ${input.trim().length > 0 || attachedForActive ? "bino-send-ready" : "opacity-70"}`}
                    >
                      <FontAwesomeIcon icon={iconSend} className="h-5 w-5" />
                    </button>
                  </div>
                  </>
                  )}
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

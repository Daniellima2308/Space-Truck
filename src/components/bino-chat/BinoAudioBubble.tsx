// Bolha de áudio do Bino (extraída de BinoChat.tsx).
import {
  claimBinoVoice,
  formatAudioTime,
  releaseBinoVoice,
} from "./binoAudioShared";
import {
  FontAwesomeIcon,
  iconPause,
  iconPlay,
} from "@/lib/icons";
import {
  useEffect,
  useRef,
  useState,
} from "react";

/**
 * Player de áudio da bolha, nosso: tocar/pausar, progresso e
 * duração. O <audio controls> nativo trazia menu genérico de
 * player (Baixar, Velocidade…) que não tem nada a ver com o app.
 */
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

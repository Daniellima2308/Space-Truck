import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "@/lib/useReducedMotion";
import {
  BINO_POSTER_SRC,
  binoVideoSrc,
  type BinoSituation,
} from "@/lib/binoAnimations";

// Autoplay bloqueado pelo navegador não é erro do avatar: o pôster
// por baixo segura o visual e o próximo play tenta de novo.
function ignorePlayError() {
  // intencionalmente vazio — ver comentário acima
}

const SIZES = {
  sm: "h-9 w-9",
  md: "h-12 w-12",
  lg: "h-14 w-14",
  full: "h-full w-full",
} as const;

type VideoSlotProps = Readonly<{
  slot: number;
  src: string;
  active: boolean;
  registerVideo: (slot: number, element: HTMLVideoElement | null) => void;
  onPromote: (slot: number) => void;
  onCanPlay: (slot: number, src: string) => void;
  onError: (src: string) => void;
}>;

/** Um slot do crossfade. Memoizado e sem handler inline: o pai
 * re-renderiza a cada troca de situação sem remontar os vídeos. */
const VideoSlot = memo(function VideoSlot({
  slot,
  src,
  active,
  registerVideo,
  onPromote,
  onCanPlay,
  onError,
}: VideoSlotProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    registerVideo(slot, video);
    const handlePlaying = () => onPromote(slot);
    const handleCanPlay = () => onCanPlay(slot, src);
    const handleError = () => onError(src);
    video.addEventListener("playing", handlePlaying);
    video.addEventListener("canplay", handleCanPlay);
    video.addEventListener("error", handleError);
    return () => {
      video.removeEventListener("playing", handlePlaying);
      video.removeEventListener("canplay", handleCanPlay);
      video.removeEventListener("error", handleError);
      registerVideo(slot, null);
    };
  }, [slot, src, registerVideo, onPromote, onCanPlay, onError]);

  return (
    <video
      ref={videoRef}
      src={src}
      autoPlay={active}
      loop
      muted
      playsInline
      preload={active ? "auto" : "none"}
      disablePictureInPicture
      disableRemotePlayback
      aria-hidden="true"
      tabIndex={-1}
      className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${active ? "opacity-100" : "opacity-0"}`}
    />
  );
});

/**
 * Avatar do Bino 3D em MP4 (24fps). Quem chama diz a SITUAÇÃO
 * (repouso, pensando, ouvindo, erro…), não o arquivo.
 *
 * O pôster neutro fica sempre por baixo: antes do 1º frame, em
 * movimento reduzido, avatar parado ou erro de playback, nunca
 * aparece flash preto. A troca de clipe usa dois <video>
 * empilhados (dual-video crossfade): o próximo carrega no slot
 * invisível e só vira visível quando está tocando — sem desmontar
 * elemento (nada de `key` trocando o <video>).
 */
export function BinoAvatar({
  size = "md",
  situation = "repouso",
  animated = true,
  className = "",
}: Readonly<{
  size?: "sm" | "md" | "lg" | "full";
  situation?: BinoSituation;
  // Um Bino animado por vez por tela: quem não é o protagonista do
  // momento mostra o pôster parado.
  animated?: boolean;
  className?: string;
}>) {
  const reducedMotion = useReducedMotion();
  const src = binoVideoSrc(situation);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showVideo = animated && !reducedMotion && failedSrc !== src;

  // Slots do crossfade: `active` é o visível; o outro carrega o
  // próximo clipe escondido e é promovido quando começa a tocar.
  const [slots, setSlots] = useState<[string, string]>(() => [src, src]);
  const [active, setActive] = useState(0);
  const videoRefs = useRef<Array<HTMLVideoElement | null>>([null, null]);
  const timersRef = useRef<number[]>([]);
  const activeRef = useRef(active);
  const srcRef = useRef(src);
  const slotsRef = useRef(slots);
  // Refs espelham o estado pros handlers/timers sem escrever no render.
  useEffect(() => {
    activeRef.current = active;
    srcRef.current = src;
    slotsRef.current = slots;
  }, [active, src, slots]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, []);

  const registerVideo = useCallback(
    (slot: number, element: HTMLVideoElement | null) => {
      videoRefs.current[slot] = element;
    },
    [],
  );

  const promote = useCallback((slot: number) => {
    if (slot === activeRef.current) return;
    if (slotsRef.current[slot] !== srcRef.current) return;
    // Sem transição pendente (slot reserva com o mesmo clipe): não promove.
    if (slotsRef.current[activeRef.current] === srcRef.current) return;
    const previous = activeRef.current;
    setActive(slot);
    // Pausa o anterior só depois do crossfade (200ms), pra não
    // congelar no meio da transição.
    timersRef.current.push(
      window.setTimeout(() => {
        // Se a situação voltou e este slot é o visível de novo,
        // não pausa: pausaria o avatar em cena e congelaria.
        if (activeRef.current !== previous) {
          videoRefs.current[previous]?.pause();
        }
      }, 200),
    );
  }, []);

  const handleCanPlay = useCallback((slot: number, slotSrc: string) => {
    if (
      slot !== activeRef.current &&
      slotSrc === srcRef.current &&
      slotsRef.current[activeRef.current] !== srcRef.current
    ) {
      videoRefs.current[slot]?.play().catch(ignorePlayError);
    }
  }, []);

  const handleError = useCallback((slotSrc: string) => {
    if (slotSrc === srcRef.current) setFailedSrc(slotSrc);
  }, []);

  // Situação trocou (ou voltou a animar): carrega o clipe novo no
  // slot invisível. Se o visível já é esse clipe, só garante play.
  useEffect(() => {
    if (!showVideo) {
      for (const video of videoRefs.current) video?.pause();
      return;
    }
    if (slots[active] === src) {
      videoRefs.current[active]?.play().catch(ignorePlayError);
      return;
    }
    const next = 1 - active;
    if (slots[next] !== src) {
      setSlots((current) => {
        const copy: [string, string] = [...current];
        copy[next] = src;
        return copy;
      });
      return;
    }
    const video = videoRefs.current[next];
    if (!video) return;
    video.load();
    video.play().catch(ignorePlayError);
    // Fallback curto: se playing/canplay não vierem (rede lenta,
    // codec), promove mesmo assim — o pôster por baixo segura o
    // visual até o 1º frame chegar.
    const timer = window.setTimeout(() => promote(next), 250);
    timersRef.current.push(timer);
    return () => window.clearTimeout(timer);
  }, [showVideo, slots, active, src, promote]);

  return (
    <span
      data-bino-situation={situation}
      data-bino-animated={showVideo ? "true" : "false"}
      className={`relative block shrink-0 overflow-hidden rounded-full bg-[#040F09] ${size === "full" ? "" : "ring-1 ring-[#81F16C]/50"} ${SIZES[size]} ${className}`}
    >
      <img
        src={BINO_POSTER_SRC}
        alt=""
        aria-hidden="true"
        width={480}
        height={480}
        decoding="async"
        className="h-full w-full object-cover"
      />
      {showVideo &&
        slots.map((slotSrc, slot) => (
          <VideoSlot
            key={slot === 0 ? "slot-a" : "slot-b"}
            slot={slot}
            src={slotSrc}
            active={slot === active}
            registerVideo={registerVideo}
            onPromote={promote}
            onCanPlay={handleCanPlay}
            onError={handleError}
          />
        ))}
    </span>
  );
}

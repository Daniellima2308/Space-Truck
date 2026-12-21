import { useEffect, useRef, useState } from "react";
import {
  BINO_POSTER_SRC,
  binoVideoSrc,
  type BinoSituation,
} from "@/lib/binoAnimations";

/** Preferência de movimento reduzido, reativa: ligou no sistema, o
 * vídeo troca pelo pôster sem esperar outro render. */
// Uma assinatura só pra todos os avatares: cada BinoAvatar ouvindo o
// sistema por conta própria multiplicava listeners à toa.
const reducedMotionListeners = new Set<(reduced: boolean) => void>();
let reducedMotionQuery: MediaQueryList | null = null;
function onReducedMotionChange(event: MediaQueryListEvent) {
  reducedMotionListeners.forEach((listener) => listener(event.matches));
}
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    if (!reducedMotionQuery) {
      reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      reducedMotionQuery.addEventListener("change", onReducedMotionChange);
    }
    reducedMotionListeners.add(setReduced);
    return () => {
      reducedMotionListeners.delete(setReduced);
      if (reducedMotionListeners.size === 0 && reducedMotionQuery) {
        reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
        reducedMotionQuery = null;
      }
    };
  }, []);
  return reduced;
}

const SIZES = {
  sm: "h-9 w-9",
  md: "h-12 w-12",
  lg: "h-14 w-14",
  full: "h-full w-full",
} as const;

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
  activeRef.current = active;
  const srcRef = useRef(src);
  srcRef.current = src;

  const clearTimers = () => {
    timersRef.current.forEach((timer) => window.clearTimeout(timer));
    timersRef.current = [];
  };
  useEffect(() => clearTimers, []);

  const promote = (slot: number) => {
    if (slot === activeRef.current) return;
    if (slots[slot] !== srcRef.current) return;
    // Sem transição pendente (slot reserva com o mesmo clipe): não promove.
    if (slots[activeRef.current] === srcRef.current) return;
    const previous = activeRef.current;
    setActive(slot);
    // Pausa o anterior só depois do crossfade (200ms), pra não
    // congelar no meio da transição.
    timersRef.current.push(
      window.setTimeout(() => videoRefs.current[previous]?.pause(), 200),
    );
  };

  // Situação trocou (ou voltou a animar): carrega o clipe novo no
  // slot invisível. Se o visível já é esse clipe, só garante play.
  useEffect(() => {
    if (!showVideo) {
      videoRefs.current.forEach((video) => video?.pause());
      return;
    }
    if (slots[active] === src) {
      videoRefs.current[active]?.play().catch(() => {});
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
    video.play().catch(() => {});
    // Fallback curto: se onPlaying/onCanPlay não vierem (rede lenta,
    // codec), promove mesmo assim — o pôster por baixo segura o
    // visual até o 1º frame chegar.
    const timer = window.setTimeout(() => promote(next), 250);
    timersRef.current.push(timer);
    return () => window.clearTimeout(timer);
    // promote lê refs/estado atuais; slots/active/src são o gatilho.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showVideo, slots, active, src]);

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
        className="h-full w-full object-cover"
      />
      {showVideo &&
        slots.map((slotSrc, slot) => (
          <video
            key={slot}
            ref={(element) => {
              videoRefs.current[slot] = element;
              if (element) element.muted = true;
            }}
            src={slotSrc}
            autoPlay={slot === active}
            loop
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            aria-hidden="true"
            tabIndex={-1}
            onPlaying={() => promote(slot)}
            onCanPlay={() => {
              if (
                slot !== activeRef.current &&
                slotSrc === srcRef.current &&
                slots[activeRef.current] !== srcRef.current
              ) {
                videoRefs.current[slot]?.play().catch(() => {});
              }
            }}
            onError={() => {
              if (slotSrc === srcRef.current) setFailedSrc(slotSrc);
            }}
            className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${slot === active ? "opacity-100" : "opacity-0"}`}
          />
        ))}
    </span>
  );
}

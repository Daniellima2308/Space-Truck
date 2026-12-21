// Bino — visualizador de foto em tela cheia.
//
// Conferir a nota/cupom antes de enviar (Daniel, 2026-12-21): foto
// inteira, pinça pra zoom, arrastar pra mover, toque duplo alterna.
// Fechar fecha só o visualizador — a caixinha atrás continua intacta.

import { useEffect, useRef, useState } from "react";
import { FontAwesomeIcon, iconX } from "@/lib/icons";
import { useReducedMotion } from "@/lib/useReducedMotion";

const MIN_SCALE = 1;
const MAX_SCALE = 4;

const clampScale = (value: number) =>
  Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));

export function BinoImageViewer({
  src,
  fallbackSrc,
  alt,
  onClose,
}: Readonly<{
  src: string;
  fallbackSrc?: string;
  alt: string;
  onClose: () => void;
}>) {
  const reducedMotion = useReducedMotion();
  const [currentSrc, setCurrentSrc] = useState(src);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const rootRef = useRef<HTMLDialogElement | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<{
    startDistance: number;
    startScale: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    downAt: number;
  } | null>(null);
  const lastTapRef = useRef(0);

  // Foco entra no visualizador, fica preso nele (Tab não alcança
  // os controles atrás) e volta pra miniatura ao fechar.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = [
        ...(rootRef.current?.querySelectorAll<HTMLElement>("button") ?? []),
      ];
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables.at(-1) as HTMLElement;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      previous?.focus?.();
    };
  }, [onClose]);

  const clampOffset = (next: { x: number; y: number }, atScale: number) => {
    const limitX = ((atScale - 1) * window.innerWidth) / 2;
    const limitY = ((atScale - 1) * window.innerHeight) / 2;
    return {
      x: Math.min(limitX, Math.max(-limitX, next.x)),
      y: Math.min(limitY, Math.max(-limitY, next.y)),
    };
  };

  const applyScale = (nextScale: number) => {
    const clamped = clampScale(nextScale);
    setScale(clamped);
    setOffset((current) =>
      clamped === 1 ? { x: 0, y: 0 } : clampOffset(current, clamped),
    );
  };

  const reset = () => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  const toggleZoom = () => {
    if (scale > 1) reset();
    else applyScale(2.5);
  };

  const distance = () => {
    const points = [...pointersRef.current.values()];
    if (points.length < 2) return 0;
    return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    gestureRef.current = {
      startDistance: distance(),
      startScale: scale,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
      downAt: Date.now(),
    };
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || !pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    if (pointersRef.current.size >= 2 && gesture.startDistance > 0) {
      gesture.moved = true;
      applyScale(gesture.startScale * (distance() / gesture.startDistance));
      return;
    }
    const dx = event.clientX - gesture.lastX;
    const dy = event.clientY - gesture.lastY;
    if (Math.hypot(dx, dy) > 2) gesture.moved = true;
    gesture.lastX = event.clientX;
    gesture.lastY = event.clientY;
    if (scale > 1 && gesture.moved) {
      setOffset((current) =>
        clampOffset({ x: current.x + dx, y: current.y + dy }, scale),
      );
    }
  };

  const endPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size > 0) {
      // Pinça virou arrasto: rebaseia a origem no dedo que ficou,
      // senão a foto salta pela distância entre os dedos.
      const remaining = [...pointersRef.current.values()][0];
      if (gesture && remaining) {
        gesture.lastX = remaining.x;
        gesture.lastY = remaining.y;
        gesture.startDistance = 0;
        gesture.moved = true;
      }
      return;
    }
    gestureRef.current = null;
    if (!gesture || gesture.moved || Date.now() - gesture.downAt > 350) return;
    // Toque duplo alterna o zoom; toque simples fora da foto fecha.
    const now = Date.now();
    if (now - lastTapRef.current < 350) {
      lastTapRef.current = 0;
      toggleZoom();
      return;
    }
    lastTapRef.current = now;
    if (event.target === event.currentTarget) onClose();
  };

  const buttonClass =
    "flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-lg font-black text-white transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#81F16C]";

  return (
    <dialog
      ref={rootRef}
      open
      aria-modal="true"
      aria-label="Foto ampliada"
      data-testid="bino-image-viewer"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="fixed inset-0 z-[80] m-0 flex h-full max-h-none w-full max-w-none flex-col border-0 bg-black/95 p-0"
    >
      <div className="flex items-center justify-between gap-2 p-3">
        <p className="min-w-0 flex-1 truncate px-1 text-sm font-bold text-white">
          {alt}
        </p>
        <button
          type="button"
          data-testid="bino-image-viewer-zoom-out"
          aria-label="Diminuir o zoom da foto"
          onClick={() => applyScale(scale / 1.5)}
          className={buttonClass}
        >
          −
        </button>
        <button
          type="button"
          data-testid="bino-image-viewer-reset"
          aria-label="Voltar a foto ao tamanho normal"
          onClick={reset}
          className={`${buttonClass} w-auto px-4 text-sm`}
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          type="button"
          data-testid="bino-image-viewer-zoom-in"
          aria-label="Aumentar o zoom da foto"
          onClick={() => applyScale(scale * 1.5)}
          className={buttonClass}
        >
          +
        </button>
        <button
          ref={closeRef}
          type="button"
          data-testid="bino-image-viewer-close"
          aria-label="Fechar a foto ampliada"
          onClick={onClose}
          className={buttonClass}
        >
          <FontAwesomeIcon icon={iconX} className="h-5 w-5" />
        </button>
      </div>
      <div
        data-testid="bino-image-viewer-stage"
        className="relative flex min-h-0 flex-1 touch-none select-none items-center justify-center overflow-hidden"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
      >
        <img
          src={currentSrc}
          alt={alt}
          draggable={false}
          data-testid="bino-image-viewer-img"
          onError={() => {
            if (fallbackSrc && currentSrc !== fallbackSrc) {
              setCurrentSrc(fallbackSrc);
            }
          }}
          className="max-h-full max-w-full object-contain"
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
            transition: reducedMotion ? "none" : "transform 0.15s ease-out",
          }}
        />
      </div>
      <p className="px-4 pb-4 pt-1 text-center text-xs font-semibold text-white/70">
        Pinça pra ampliar, arrasta pra mover, toque duplo volta.
      </p>
    </dialog>
  );
}

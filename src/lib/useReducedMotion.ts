import { useEffect, useState } from "react";

/** Preferência de movimento reduzido, reativa: ligou no sistema, o
 * vídeo troca pelo pôster sem esperar outro render. */
// Uma assinatura só pra todos os avatares: cada BinoAvatar ouvindo o
// sistema por conta própria multiplicava listeners à toa.
const reducedMotionListeners = new Set<(reduced: boolean) => void>();
let reducedMotionQuery: MediaQueryList | null = null;
function onReducedMotionChange(event: MediaQueryListEvent) {
  for (const listener of reducedMotionListeners) listener(event.matches);
}
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (reducedMotionQuery) return reducedMotionQuery.matches;
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  });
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

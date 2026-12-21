// Bino — máquina de estados da superfície junto ao medalhão.
//
// Desenho em docs/bino-interacao-arquitetura.md. Esta camada é pura:
// não conhece DOM, rede nem mensagens. Um estado por vez — opções
// rápidas, caixinha e conversa compacta nunca se empilham. A conversa
// em si (envio, fila, retry) continua sendo a do chat existente; aqui
// só se decide o que está visível junto à bolinha.

export type BinoSurfaceMode = "idle" | "quick" | "composer" | "mini";

export type BinoSurfaceEvent =
  | "swipe-up"
  | "swipe-side"
  | "swipe-down"
  | "dismiss"
  | "send"
  | "expand"
  | "open-full"
  | "restore-mini"
  | "restore-composer";

export function reduceBinoSurface(
  mode: BinoSurfaceMode,
  event: BinoSurfaceEvent,
): BinoSurfaceMode {
  switch (event) {
    case "swipe-up":
      // Repetir o gesto que abriu fecha (cancelar óbvio).
      return mode === "quick" ? "idle" : "quick";
    case "swipe-side":
      return mode === "composer" || mode === "mini" ? "idle" : "composer";
    case "restore-mini":
      // Fechar é só esconder: deslizar de novo reabre a conversa
      // compacta onde parou (Daniel, 2026-12-21).
      return "mini";
    case "restore-composer":
      return "composer";
    case "send":
      // Enviar pela caixinha conversa em miniatura, sem tela cheia;
      // enviar de novo continua na mesma miniatura.
      return "mini";
    case "swipe-down":
    case "dismiss":
    case "expand":
    case "open-full":
      return "idle";
  }
}

/**
 * Deslocamento visual do medalhão acompanhando o dedo: amortecido
 * (35% do caminho, teto curto pra não fugir do canto) e progresso
 * 0–1 até o limiar do gesto, pra acender o brilho. Com redução de
 * movimento, nada se desloca — o gesto segue valendo.
 */
export function swipeFollow(
  dx: number,
  dy: number,
  reducedMotion: boolean,
): { x: number; y: number; progress: number } {
  if (reducedMotion) return { x: 0, y: 0, progress: 0 };
  const clamp = (value: number, limit: number) =>
    Math.min(limit, Math.max(-limit, value));
  return {
    x: clamp(dx * 0.35, 30),
    y: clamp(dy * 0.35, 30),
    progress: Math.min(1, Math.hypot(dx, dy) / 56),
  };
}

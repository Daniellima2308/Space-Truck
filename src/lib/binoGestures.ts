// Gestos do botão do Bino (ordem do Daniel, 2026-12-14):
// - clique: abre o chat completo;
// - clicar e deslizar pra cima: opções rápidas da tela;
// - clicar e deslizar pro lado: caixa pra digitar ou gravar áudio.
// Sem quebrar o que já existia: segurar parado fala (PX) e arrastar
// devagar reposiciona o medalhão. O que separa deslize de arrasto é
// velocidade + direção firme: deslize cruza o limiar rápido e reto;
// arrasto cruza devagar ou torto e aí o medalhão segue o dedo.

export const SWIPE_MIN_PX = 48;
export const SWIPE_MAX_MS = 400;
export const LONG_PRESS_MS = 500;
export const TAP_MAX_PX = 10;
// Direção firme: o eixo dominante precisa ser pelo menos 1,6x o outro.
export const AXIS_DOMINANCE = 1.6;

export type BinoGesture =
  | "tap"
  | "swipe-up"
  | "swipe-side"
  | "long-press"
  | "drag"
  | "none";

export interface GestureSample {
  dx: number;
  dy: number;
  elapsedMs: number;
}

/** Direção do deslize se o movimento já cruzou o limiar reto, senão null. */
export function swipeDirection(dx: number, dy: number): "up" | "side" | null {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (dy < 0 && ay >= SWIPE_MIN_PX && ay >= ax * AXIS_DOMINANCE) return "up";
  if (ax >= SWIPE_MIN_PX && ax >= ay * AXIS_DOMINANCE) return "side";
  return null;
}

/**
 * Classifica o gesto no soltar do dedo. `longPressed` e `dragging`
 * vêm da máquina de estados durante o toque: se o segurar já disparou
 * a voz ou o arrasto já assumiu, o soltar não vira outro gesto.
 */
export function classifyGesture(
  sample: GestureSample,
  state: { longPressed: boolean; dragging: boolean },
): BinoGesture {
  if (state.longPressed) return "long-press";
  if (state.dragging) return "drag";
  const { dx, dy, elapsedMs } = sample;
  if (Math.hypot(dx, dy) < SWIPE_MIN_PX) return "tap";
  if (elapsedMs <= SWIPE_MAX_MS) {
    const dir = swipeDirection(dx, dy);
    if (dir === "up") return "swipe-up";
    if (dir === "side") return "swipe-side";
  }
  return "none";
}

/**
 * Durante o movimento: o arrasto de reposicionar assume quando o dedo
 * anda sem ser deslize — devagar demais ou torto demais. Antes disso o
 * medalhão fica parado e só mostra a dica da direção.
 */
export function shouldStartDrag(sample: GestureSample): boolean {
  const { dx, dy, elapsedMs } = sample;
  if (Math.hypot(dx, dy) < TAP_MAX_PX) return false;
  if (elapsedMs > SWIPE_MAX_MS) return true;
  // Torto: andou bastante sem direção firme.
  return Math.hypot(dx, dy) >= SWIPE_MIN_PX && swipeDirection(dx, dy) === null;
}

export interface BinoQuickAction {
  label: string;
  prompt: string;
}

export interface BinoScreenContext {
  title: string;
  insight: string;
  actions: BinoQuickAction[];
}

/** Opções rápidas contextuais por tela (deslizar pra cima). */
export function binoScreenContext(pathname: string): BinoScreenContext {
  if (/\/trip\//.test(pathname)) {
    return {
      title: "Nesta viagem",
      insight: "Quer que eu olhe o km e o lucro desse trecho?",
      actions: [
        { label: "Lançar abastecimento", prompt: "Quero lançar um abastecimento nessa viagem" },
        { label: "Adicionar despesa", prompt: "Quero adicionar uma despesa nessa viagem" },
        { label: "Fechar conta do trecho", prompt: "Fecha a conta desse trecho pra mim: quanto sobrou?" },
      ],
    };
  }
  if (pathname.includes("/maintenance")) {
    return {
      title: "Manutenção",
      insight: "Revisão, média do caminhão e custo fora da curva.",
      actions: [
        { label: "Alertas de revisão", prompt: "Tem alguma revisão chegando ou vencida?" },
        { label: "Média do caminhão", prompt: "Como tá a média histórica do meu caminhão?" },
        { label: "Custos fora da curva", prompt: "Algum custo de manutenção fora da curva?" },
      ],
    };
  }
  if (pathname.includes("/history") || pathname.includes("/operation")) {
    return {
      title: "Relatórios",
      insight: "Resumo do período e comparativo de faturamento.",
      actions: [
        { label: "Resumo do mês", prompt: "Como tá meu mês até agora?" },
        { label: "Comparativo de faturamento", prompt: "Compara meu faturamento com o mês passado" },
        { label: "Custos fora da curva", prompt: "Algum custo fora da curva esse mês?" },
      ],
    };
  }
  if (pathname.includes("/px")) {
    return {
      title: "Space PX",
      insight: "Avisos da rota e Mercado, sem sair daqui.",
      actions: [
        { label: "Avisos da minha rota", prompt: "Tem aviso na minha rota agora?" },
        { label: "Anunciar no Mercado", prompt: "Quero anunciar no Mercado do Space PX" },
        { label: "Comunidades pra mim", prompt: "Quais comunidades combinam com a minha rota?" },
      ],
    };
  }
  return {
    title: "Início",
    insight: "Resumo geral e viagens em aberto.",
    actions: [
      { label: "Resumo geral", prompt: "Me dá o resumo geral: como tá meu mês?" },
      { label: "Viagens em aberto", prompt: "Quais viagens estão em aberto?" },
      { label: "Comparativo de faturamento", prompt: "Compara meu faturamento com o mês passado" },
    ],
  };
}

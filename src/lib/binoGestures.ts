// Gestos do botão do Bino (ordem do Daniel, 2026-12-14):
// - clique: abre o chat completo;
// - clicar e deslizar pra cima: opções rápidas da tela;
// - clicar e deslizar pro lado: caixa pra digitar ou gravar áudio;
// - deslizar pra baixo (ou repetir o gesto) fecha o que abriu.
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
  | "swipe-down"
  | "long-press"
  | "drag"
  | "none";

export interface GestureSample {
  dx: number;
  dy: number;
  elapsedMs: number;
}

/** Direção do deslize se o movimento já cruzou o limiar reto, senão null. */
export function swipeDirection(dx: number, dy: number): "up" | "side" | "down" | null {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (dy < 0 && ay >= SWIPE_MIN_PX && ay >= ax * AXIS_DOMINANCE) return "up";
  if (dy > 0 && ay >= SWIPE_MIN_PX && ay >= ax * AXIS_DOMINANCE) return "down";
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
    if (dir === "down") return "swipe-down";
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

type ContextRow = [RegExp | null, string, string, [string, string][]];

const SCREEN_CONTEXTS: ContextRow[] = [
  [/\/trip\//, "Nesta viagem", "Quer que eu olhe o km e o lucro desse trecho?", [
    ["Lançar abastecimento", "Quero lançar um abastecimento nessa viagem"],
    ["Adicionar despesa", "Quero adicionar uma despesa nessa viagem"],
    ["Fechar conta do trecho", "Fecha a conta desse trecho pra mim: quanto sobrou?"],
  ]],
  [/\/maintenance/, "Manutenção", "Revisão, média do caminhão e custo fora da curva.", [
    ["Alertas de revisão", "Tem alguma revisão chegando ou vencida?"],
    ["Média do caminhão", "Como tá a média histórica do meu caminhão?"],
    ["Custos fora da curva", "Algum custo de manutenção fora da curva?"],
  ]],
  [/\/(history|operation)/, "Relatórios", "Resumo do período e comparativo de faturamento.", [
    ["Resumo do mês", "Como tá meu mês até agora?"],
    ["Comparativo de faturamento", "Compara meu faturamento com o mês passado"],
    ["Custos fora da curva", "Algum custo fora da curva esse mês?"],
  ]],
  [/\/px/, "Space PX", "Avisos da rota e Mercado, sem sair daqui.", [
    ["Avisos da minha rota", "Tem aviso na minha rota agora?"],
    ["Anunciar no Mercado", "Quero anunciar no Mercado do Space PX"],
    ["Comunidades pra mim", "Quais comunidades combinam com a minha rota?"],
  ]],
  [null, "Início", "Resumo geral e viagens em aberto.", [
    ["Resumo geral", "Me dá o resumo geral: como tá meu mês?"],
    ["Viagens em aberto", "Quais viagens estão em aberto?"],
    ["Comparativo de faturamento", "Compara meu faturamento com o mês passado"],
  ]],
];

/** Opções rápidas contextuais por tela (deslizar pra cima). */
export function binoScreenContext(pathname: string): BinoScreenContext {
  const [, title, insight, rows] =
    SCREEN_CONTEXTS.find(([pattern]) => pattern === null || pattern.test(pathname)) ??
    SCREEN_CONTEXTS[SCREEN_CONTEXTS.length - 1];
  return { title, insight, actions: rows.map(([label, prompt]) => ({ label, prompt })) };
}

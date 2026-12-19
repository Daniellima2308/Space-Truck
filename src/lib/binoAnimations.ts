/**
 * Animações do Bino (pacote offline).
 *
 * Versão Chibi (cabeça grande, moletom preto neon, olho todo preto,
 * logo oficial no boné — decisão do Daniel em 2026-12-18): as 22
 * animações foram refeitas nas mesmas situações/gestos, pose inteira
 * animada em código (gesto uma vez, pausa, loop), WebP 192px. A fonte vive em base64 em
 * `.github/bino-animacoes-b64/` e o plugin do Vite decodifica no
 * build pra `/branding/bino/animacoes/`; o service worker (gerado
 * no build, cache versionado pelo hash do pacote) baixa tudo uma
 * vez e serve do cache depois — sem internet os GIFs continuam
 * aparecendo.
 *
 * Para crescer: gerar o GIF novo, normalizar com a mesma âncora,
 * salvar `<nome>.webp.b64` + `<nome>.png.b64` na pasta e adicionar
 * a entrada aqui (a lista do service worker é derivada da pasta).
 */

const BASE = "/branding/bino/animacoes";

export const BINO_ANIMATIONS = {
  "idle-close": "bino-01-idle-piscando-close",
  "idle-close-v2": "bino-02-idle-piscando-close-v2",
  idle: "bino-03-idle-piscando",
  "virando-cabeca": "bino-04-virando-cabeca-lado",
  "inclinando-cabeca": "bino-05-inclinando-cabeca",
  "piscando-lento": "bino-06-piscando-lento",
  piscando: "bino-07-piscando",
  "inclinando-piscando": "bino-08-inclinando-piscando",
  "idle-neutro": "bino-09-idle-neutro",
  "inclinando-cabeca-v2": "bino-10-inclinando-cabeca-v2",
  "apontando-tempora": "bino-11-apontando-tempora",
  "dedo-pra-cima": "bino-12-dedo-pra-cima",
  pensando: "bino-13-pensando-mao-cabeca",
  joinha: "bino-14-joinha-piscando",
  acenando: "bino-15-acenando-falando",
  comemorando: "bino-16-comemorando",
  rindo: "bino-17-rindo",
  surpreso: "bino-18-surpreso",
  concordando: "bino-19-concordando",
  negando: "bino-20-negando",
  digitando: "bino-21-digitando",
  ouvindo: "bino-22-ouvindo",
} as const;

export type BinoAnimationState = keyof typeof BINO_ANIMATIONS;

export function binoAnimationSrc(
  state: BinoAnimationState,
  reducedMotion: boolean,
): string {
  const file = BINO_ANIMATIONS[state];
  return `${BASE}/${file}.${reducedMotion ? "png" : "webp"}`;
}

/**
 * Situações do app e as variantes que expressam cada uma.
 *
 * A tabela veio de olhar os 22 GIFs frame a frame (2026-12-15), não
 * do nome do arquivo — nome mente: o "pensando" 13 coça o boné e lê
 * como continência, então pensando é o 11 (dedo na têmpora) e o 13
 * virou "confuso". Cada situação é uma LISTA de variantes: o sorteio
 * nunca repete a mesma em sequência, pra não enjoar um GIF só.
 * GIF novo entra adicionando o estado em BINO_ANIMATIONS e a variante
 * na situação certa aqui — nada mais muda.
 */
export const BINO_SITUATIONS = {
  /** Medalhão e cabeçalhos em repouso: piscando, inclinando a cabeça. */
  repouso: [
    "idle",
    "piscando",
    "idle-neutro",
    "inclinando-piscando",
    "inclinando-cabeca",
    "inclinando-cabeca-v2",
  ],
  // Os closes 01/02 (só a cabeça cortada) NÃO entram em situação
  // nenhuma: Daniel apontou que cabeça solta no círculo não faz
  // sentido com o lugar. Repouso é sempre o personagem inteiro
  // normalizado, em qualquer tamanho de avatar. Os arquivos seguem
  // no pacote offline (~186 KB) de propósito: são poses geradas do
  // Bino e podem voltar se um lugar fizer sentido pra elas.
  /** Recepção: conversa vazia, primeira vez. */
  recepcao: ["acenando"],
  /** Busca sem resultado: olhando pro lado, procurando. */
  procurando: ["virando-cabeca"],
  /** Esperando a resposta voltar: dedo na têmpora. */
  pensando: ["apontando-tempora"],
  /** Demorou / deu ruim e ele tá confuso: coçando o boné. */
  confuso: ["pensando"],
  /** Resposta aparecendo letra por letra: mãos digitando. */
  digitando: ["digitando"],
  /** Gravando áudio: mão na orelha, ouvindo. */
  ouvindo: ["ouvindo"],
  /** Falando a resposta em voz alta: acenando, conversando. */
  falando: ["acenando"],
  /** Erro que surpreende: mãos nas bochechas, boca aberta. */
  erro: ["surpreso", "pensando"],
  /** Aviso de "não deu": dedo levantado de espera/negação. */
  aviso: ["negando"],
  /** Sem sinal / esperando a fila: piscando lento, sonolento. */
  "sem-sinal": ["piscando-lento", "idle-neutro"],
  /** Sugestões e dicas: dedo pra cima de "olha isso". */
  dica: ["dedo-pra-cima"],
  /** Deu certo: joinha e aceno de concordando. */
  sucesso: ["joinha", "concordando"],
  /** Gostei do motorista: comemorando e rindo. */
  comemorando: ["comemorando", "rindo"],
} as const satisfies Record<string, readonly BinoAnimationState[]>;

export type BinoSituation = keyof typeof BINO_SITUATIONS;

/**
 * Sorteia a variante da situação sem repetir a anterior DESTE avatar
 * (com uma variante só, devolve ela). O anterior é por instância:
 * medalhão e cabeçalho na mesma situação ao mesmo tempo não podem
 * travar a rotação um do outro. `random` injetável pra teste.
 */
export function pickBinoAnimation(
  situation: BinoSituation,
  previous?: BinoAnimationState | null,
  random: () => number = Math.random,
): BinoAnimationState {
  const variants = BINO_SITUATIONS[situation];
  const pool =
    variants.length > 1
      ? variants.filter((state) => state !== previous)
      : variants;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
}

/** Todos os arquivos do pacote, para o service worker baixar de uma vez. */
export const BINO_ANIMATION_FILES: string[] = Object.values(
  BINO_ANIMATIONS,
).flatMap((file) => [`${BASE}/${file}.webp`, `${BASE}/${file}.png`]);

/**
 * Ritmo do movimento (pedido de Daniel vendo o vídeo de uso real):
 * cada gesto toca UMA vez, devagar, pausa no pôster e só então
 * entra outro gesto — intercalando, nunca o mesmo loop 8-10 vezes
 * seguidas, que enjoa. Os WebP foram reencodados a 170ms/quadro
 * (29 quadros ≈ 4,9s por gesto; antes 80ms ≈ 2,3s, rápido demais).
 */
export const BINO_GESTURE_FRAMES = 29;
export const BINO_FRAME_MS = 170;
export const BINO_GESTURE_MS = BINO_GESTURE_FRAMES * BINO_FRAME_MS;

/** Pausa parado entre um gesto e outro, por tipo de situação. */
export function binoPauseMs(situation: BinoSituation): number {
  // Repouso e espera longa: pausa maior, ele só está ali.
  if (situation === "repouso" || situation === "sem-sinal") return 4200;
  // Situação ativa (pensando, ouvindo, digitando…): pausa curta
  // pra expressão não sumir, mas ainda sem loop contínuo.
  return 1600;
}

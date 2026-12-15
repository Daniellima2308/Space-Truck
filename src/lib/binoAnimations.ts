/**
 * Animações do Bino (pacote offline).
 *
 * Os 22 GIFs originais (~36 MB) foram normalizados para uma âncora
 * comum (mesmo centro, mesma base, mesma escala de cabeça/ombros
 * dentro do círculo) e convertidos para WebP animado 192px
 * (~2,4 MB no total). A fonte vive em base64 em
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
  /** Cabeçalho grande da lista: os closes, que leem bem maiores. */
  "repouso-perto": ["idle-close", "idle-close-v2"],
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

/** Última variante mostrada por situação, pra não repetir em sequência. */
const lastPicked = new Map<BinoSituation, BinoAnimationState>();

/**
 * Sorteia a variante da situação sem repetir a anterior da mesma
 * situação (com uma variante só, devolve ela). `random` injetável
 * pra teste determinístico.
 */
export function pickBinoAnimation(
  situation: BinoSituation,
  random: () => number = Math.random,
): BinoAnimationState {
  const variants = BINO_SITUATIONS[situation];
  const last = lastPicked.get(situation);
  const pool =
    variants.length > 1 ? variants.filter((state) => state !== last) : variants;
  const picked = pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
  lastPicked.set(situation, picked);
  return picked;
}

/** Todos os arquivos do pacote, para o service worker baixar de uma vez. */
export const BINO_ANIMATION_FILES: string[] = Object.values(
  BINO_ANIMATIONS,
).flatMap((file) => [`${BASE}/${file}.webp`, `${BASE}/${file}.png`]);

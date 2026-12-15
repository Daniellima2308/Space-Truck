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

/** Todos os arquivos do pacote, para o service worker baixar de uma vez. */
export const BINO_ANIMATION_FILES: string[] = Object.values(
  BINO_ANIMATIONS,
).flatMap((file) => [`${BASE}/${file}.webp`, `${BASE}/${file}.png`]);

/**
 * Animações do Bino (pacote offline) — Bino 3D Clássico em MP4.
 *
 * Quatro clipes 480x480, 24fps, H.264 sem áudio, sobre fundo sólido
 * #040F09, mais o pôster neutro alinhado pixel a pixel com os
 * vídeos (decisão do Daniel em 2026-12-21, substituindo o pacote
 * Chibi de 22 WebP). A fonte vive em base64 em
 * `.github/bino-animacoes-b64/` e o plugin do Vite decodifica no
 * build pra `/branding/bino/animacoes/`; o service worker (gerado
 * no build, cache versionado pelo hash do pacote) baixa tudo uma
 * vez e serve do cache depois — sem internet o Bino continua vivo.
 *
 * Para crescer (gestos/reações futuros): salvar `<nome>.mp4.b64`
 * na pasta, adicionar o clipe em BINO_ANIMATIONS e mapear a
 * situação em BINO_SITUATIONS — a lista do service worker é
 * derivada da pasta, nada mais muda.
 */

const BASE = "/branding/bino/animacoes";

/** Pôster neutro: fica sempre por baixo do vídeo (sem flash preto)
 * e é o fallback de movimento reduzido, avatar parado e erro. */
export const BINO_POSTER_SRC = `${BASE}/00_poster_bino.webp`;

/** Clipes oficiais do pacote. */
export const BINO_ANIMATIONS = {
  idle: "01_idle_neutro.mp4",
  ouvindo: "02_ouvindo.mp4",
  pensando: "03_pensando_velhinho.mp4",
  respondendo: "04_respondendo.mp4",
} as const;

export type BinoAnimationState = keyof typeof BINO_ANIMATIONS;

/**
 * Situações do app e o clipe que expressa cada uma. Situação nova
 * entra aqui apontando pra um clipe existente (ou novo) — quem
 * chama diz a situação, nunca o arquivo.
 */
export const BINO_SITUATIONS = {
  /** Medalhão e cabeçalhos em repouso. */
  repouso: "idle",
  /** Sem sinal / esperando a fila. */
  "sem-sinal": "idle",
  /** Busca sem resultado. */
  procurando: "idle",
  /** Gravando áudio: na escuta. */
  ouvindo: "ouvindo",
  /** Esperando a resposta voltar. */
  pensando: "pensando",
  /** Demorou / deu ruim e ele tá confuso. */
  confuso: "pensando",
  /** Erro que surpreende. */
  erro: "pensando",
  /** Aviso de "não deu". */
  aviso: "pensando",
  /** Falando a resposta em voz alta. */
  falando: "respondendo",
  /** Resposta aparecendo letra por letra. */
  digitando: "respondendo",
  /** Recepção: conversa vazia, primeira vez. */
  recepcao: "respondendo",
  /** Sugestões e dicas. */
  dica: "respondendo",
  /** Deu certo. */
  sucesso: "respondendo",
  /** Gostei do motorista. */
  comemorando: "respondendo",
} as const satisfies Record<string, BinoAnimationState>;

export type BinoSituation = keyof typeof BINO_SITUATIONS;

/** Vídeo da situação, pronto pra `<video src>`. */
export function binoVideoSrc(situation: BinoSituation): string {
  return `${BASE}/${BINO_ANIMATIONS[BINO_SITUATIONS[situation]]}`;
}

/** Alias do catálogo antigo, mantido pra quem já importava. */
export const binoAnimationSrc = binoVideoSrc;

/** Todos os arquivos reais do pacote, para o service worker baixar
 * de uma vez: pôster + 4 clipes. */
export const BINO_ANIMATION_FILES: string[] = [
  BINO_POSTER_SRC,
  `${BASE}/${BINO_ANIMATIONS.idle}`,
  `${BASE}/${BINO_ANIMATIONS.ouvindo}`,
  `${BASE}/${BINO_ANIMATIONS.pensando}`,
  `${BASE}/${BINO_ANIMATIONS.respondendo}`,
];

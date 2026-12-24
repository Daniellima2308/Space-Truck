// Trava final de texto do Bino nos dois canais. A fonte determinística
// já deve nascer em "você"; esta camada impede vazamento do modelo e
// promessa de cartão quando nenhum cartão será exibido neste turno.

const FORBIDDEN: Array<[RegExp, string]> = [
  [/\b(?:pra|para) ti\b/gi, "para você"],
  [/\bcontigo\b/gi, "com você"],
  [/\bteus\b/gi, "seus"],
  [/\btuas\b/gi, "suas"],
  [/\bteu\b/gi, "seu"],
  [/\btua\b/gi, "sua"],
  [/\btu\b/gi, "você"],
  [/\bnotinha\b/gi, "comprovante"],
];

function matchCase(replacement: string, original: string): string {
  return /^[A-ZÀ-Ÿ]/.test(original)
    ? replacement.charAt(0).toUpperCase() + replacement.slice(1)
    : replacement;
}

export function enforceBinoCopy(
  text: string,
  options: { hasCard?: boolean } = {},
): string {
  let result = text;
  for (const [pattern, replacement] of FORBIDDEN) {
    result = result.replace(pattern, (match) => matchCase(replacement, match));
  }
  if (!options.hasCard) {
    result = result
      .split("\n")
      .map((line) =>
        line
          .split(/(?<=[.!?])\s+/)
          .filter((sentence) =>
            !(
              (/\bcartão\b/i.test(sentence) &&
                /\b(confere|confira|conferir|confirma|confirme|montei|montado|aparecer|aí embaixo|abaixo)\b/i
                  .test(sentence)) ||
              /^\s*montei\b/i.test(sentence)
            )
          )
          .join(" ")
          .replace(/[ \t]+/g, " ")
          .trim()
      )
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  return result;
}

export const BINO_FORBIDDEN_COPY_PATTERN =
  /\b(tu|teu|tua|teus|tuas|contigo)\b|\b(?:pra|para) ti\b|\bnotinha\b/i;

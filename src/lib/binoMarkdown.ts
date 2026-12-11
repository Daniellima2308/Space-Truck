// Bino — markdown simples e seguro para as respostas dele.
//
// O Bino responde com **negrito** e listas, mas a tela mostrava os
// asteriscos crus. Este módulo transforma o texto num modelo de blocos
// que o componente desenha com React — nunca com HTML injetado, então
// nada que venha da resposta vira marcação na página.
//
// Suportado de propósito, só o que o Bino usa: **negrito**, *itálico*,
// `código`, lista com traço e lista numerada. O resto continua texto.

export interface BinoInlineSegment {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
}

export type BinoBlock =
  | { type: "paragraph"; segments: BinoInlineSegment[] }
  | { type: "list"; ordered: boolean; items: BinoInlineSegment[][] };

const INLINE_PATTERN = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g;

export function parseBinoInline(text: string): BinoInlineSegment[] {
  const segments: BinoInlineSegment[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(INLINE_PATTERN)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      segments.push({ text: text.slice(lastIndex, index) });
    }
    const raw = match[0];
    if (raw.startsWith("**")) {
      segments.push({ text: raw.slice(2, -2), bold: true });
    } else if (raw.startsWith("`")) {
      segments.push({ text: raw.slice(1, -1), code: true });
    } else {
      segments.push({ text: raw.slice(1, -1), italic: true });
    }
    lastIndex = index + raw.length;
  }
  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex) });
  }
  return segments.filter((segment) => segment.text.length > 0);
}

const UNORDERED_ITEM = /^\s*[-*•]\s+(.*)$/;
const ORDERED_ITEM = /^\s*\d+[.)]\s+(.*)$/;

export function parseBinoMarkdown(text: string): BinoBlock[] {
  const blocks: BinoBlock[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let paragraph: string[] = [];

  const flushParagraph = () => {
    const joined = paragraph.join(" ").trim();
    if (joined) blocks.push({ type: "paragraph", segments: parseBinoInline(joined) });
    paragraph = [];
  };

  let list: BinoBlock | null = null;
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };

  for (const line of lines) {
    const unordered = line.match(UNORDERED_ITEM);
    const ordered = line.match(ORDERED_ITEM);
    if (unordered || ordered) {
      flushParagraph();
      const orderedList = Boolean(ordered);
      if (!list || list.ordered !== orderedList) {
        flushList();
        list = { type: "list", ordered: orderedList, items: [] };
      }
      list.items.push(parseBinoInline((unordered ?? ordered)?.[1] ?? ""));
      continue;
    }
    flushList();
    if (line.trim() === "") {
      flushParagraph();
    } else {
      paragraph.push(line.trim());
    }
  }
  flushList();
  flushParagraph();
  return blocks;
}

/** Tira a marcação do texto: usado na prévia da conversa na lista. */
export function stripBinoMarkdown(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

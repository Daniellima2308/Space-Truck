import { describe, expect, it } from "vitest";
import {
  parseBinoInline,
  parseBinoMarkdown,
  stripBinoMarkdown,
} from "@/lib/binoMarkdown";

describe("markdown do Bino", () => {
  it("marca negrito, itálico e código sem deixar o marcador no texto", () => {
    const segments = parseBinoInline("Vai em **Operação** e clica em *Nova Viagem* (`/app`).");
    expect(segments).toEqual([
      { text: "Vai em " },
      { text: "Operação", bold: true },
      { text: " e clica em " },
      { text: "Nova Viagem", italic: true },
      { text: " (" },
      { text: "/app", code: true },
      { text: ")." },
    ]);
  });

  it("transforma lista com traço e lista numerada em blocos de lista", () => {
    const blocks = parseBinoMarkdown("Passos:\n- Abrir Operação\n- Nova Viagem\n\nOrdem:\n1. Primeiro\n2. Segundo");
    expect(blocks).toHaveLength(4);
    expect(blocks[0]).toEqual({
      type: "paragraph",
      segments: [{ text: "Passos:" }],
    });
    expect(blocks[1]).toEqual({
      type: "list",
      ordered: false,
      items: [[{ text: "Abrir Operação" }], [{ text: "Nova Viagem" }]],
    });
    expect(blocks[3]).toEqual({
      type: "list",
      ordered: true,
      items: [[{ text: "Primeiro" }], [{ text: "Segundo" }]],
    });
  });

  it("texto sem marcação vira um parágrafo só", () => {
    expect(parseBinoMarkdown("Opa, e aí? Tudo certo.")).toEqual([
      { type: "paragraph", segments: [{ text: "Opa, e aí? Tudo certo." }] },
    ]);
    expect(parseBinoMarkdown("")).toEqual([]);
  });

  it("tira a marcação para a prévia da lista de conversas", () => {
    expect(stripBinoMarkdown("Vai em **Operação** e clica em *Nova Viagem*.")).toBe(
      "Vai em Operação e clica em Nova Viagem.",
    );
    expect(stripBinoMarkdown("- Primeiro item\n- Segundo item")).toBe(
      "Primeiro item Segundo item",
    );
  });
});

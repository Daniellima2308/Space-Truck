import { describe, expect, it } from "vitest";
import {
  BINO_ANIMATIONS,
  BINO_ANIMATION_FILES,
  BINO_POSTER_SRC,
  BINO_SITUATIONS,
  binoVideoSrc,
  type BinoSituation,
} from "@/lib/binoAnimations";

describe("binoAnimations", () => {
  it("catálogo tem 4 clipes MP4 únicos + pôster", () => {
    const files = Object.values(BINO_ANIMATIONS);
    expect(files).toHaveLength(4);
    expect(new Set(files).size).toBe(4);
    for (const file of files) expect(file.endsWith(".mp4")).toBe(true);
    expect(BINO_POSTER_SRC).toBe("/branding/bino/animacoes/00_poster_bino.webp");
  });

  it("situações mapeiam pros 4 vídeos oficiais", () => {
    const expected: Record<BinoSituation, string> = {
      repouso: "01_idle_neutro.mp4",
      "sem-sinal": "01_idle_neutro.mp4",
      procurando: "01_idle_neutro.mp4",
      ouvindo: "02_ouvindo.mp4",
      pensando: "03_pensando_velhinho.mp4",
      confuso: "03_pensando_velhinho.mp4",
      erro: "03_pensando_velhinho.mp4",
      aviso: "03_pensando_velhinho.mp4",
      falando: "04_respondendo.mp4",
      digitando: "04_respondendo.mp4",
      recepcao: "04_respondendo.mp4",
      dica: "04_respondendo.mp4",
      sucesso: "04_respondendo.mp4",
      comemorando: "04_respondendo.mp4",
    };
    for (const [situation, file] of Object.entries(expected)) {
      expect(binoVideoSrc(situation as BinoSituation)).toBe(
        `/branding/bino/animacoes/${file}`,
      );
    }
    expect(Object.keys(BINO_SITUATIONS).sort()).toEqual(
      Object.keys(expected).sort(),
    );
  });

  it("pacote offline lista os 5 arquivos reais", () => {
    expect(BINO_ANIMATION_FILES).toEqual([
      "/branding/bino/animacoes/00_poster_bino.webp",
      "/branding/bino/animacoes/01_idle_neutro.mp4",
      "/branding/bino/animacoes/02_ouvindo.mp4",
      "/branding/bino/animacoes/03_pensando_velhinho.mp4",
      "/branding/bino/animacoes/04_respondendo.mp4",
    ]);
  });
});

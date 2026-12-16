import { describe, expect, it } from "vitest";
import {
  BINO_ANIMATIONS,
  BINO_ANIMATION_FILES,
  BINO_SITUATIONS,
  binoAnimationSrc,
  pickBinoAnimation,
} from "@/lib/binoAnimations";

describe("binoAnimations", () => {
  it("tem 22 estados com arquivo único cada", () => {
    const files = Object.values(BINO_ANIMATIONS);
    expect(files).toHaveLength(22);
    expect(new Set(files).size).toBe(22);
  });

  it("src usa WebP animado e pôster PNG no movimento reduzido", () => {
    expect(binoAnimationSrc("idle", false)).toBe(
      "/branding/bino/animacoes/bino-03-idle-piscando.webp",
    );
    expect(binoAnimationSrc("idle", true)).toBe(
      "/branding/bino/animacoes/bino-03-idle-piscando.png",
    );
    expect(binoAnimationSrc("ouvindo", false)).toContain("bino-22-ouvindo");
  });

  it("pensando lê como pensando: dedo na têmpora, não coçando o boné", () => {
    expect(BINO_SITUATIONS.pensando).toEqual(["apontando-tempora"]);
    expect(BINO_SITUATIONS.confuso).toEqual(["pensando"]);
    expect(BINO_SITUATIONS.ouvindo).toEqual(["ouvindo"]);
    expect(BINO_SITUATIONS.digitando).toEqual(["digitando"]);
    expect(BINO_SITUATIONS.recepcao).toEqual(["acenando"]);
  });

  it("toda animação do pacote tem situação, menos os closes só de cabeça", () => {
    const used = new Set(Object.values(BINO_SITUATIONS).flat());
    for (const state of Object.keys(BINO_ANIMATIONS)) {
      if (state === "idle-close" || state === "idle-close-v2") {
        // Cabeça cortada no círculo não faz sentido com o lugar
        // (Daniel, vídeo de 2026-12-15): fora de qualquer situação.
        expect(used.has(state as never), state).toBe(false);
      } else {
        expect(used.has(state as never), state).toBe(true);
      }
    }
  });

  it("ritmo: gesto devagar, pausa entre gestos, repouso pausa mais", async () => {
    const {
      BINO_FRAME_MS,
      BINO_GESTURE_FRAMES,
      BINO_GESTURE_MS,
      binoPauseMs,
    } = await import("@/lib/binoAnimations");
    // 29 quadros a 170ms, conferido nos 22 WebP reencodados: se um
    // asset mudar de quadros/duração, esta conta tem que mudar junto.
    expect(BINO_GESTURE_FRAMES).toBe(29);
    expect(BINO_FRAME_MS).toBe(170);
    expect(BINO_GESTURE_MS).toBe(4930);
    expect(binoPauseMs("repouso")).toBe(4200);
    expect(binoPauseMs("sem-sinal")).toBe(4200);
    expect(binoPauseMs("pensando")).toBe(1600);
  });

  it("rotação de variantes nunca repete a mesma em sequência", () => {
    for (const situation of ["repouso", "erro", "sucesso", "comemorando"] as const) {
      let previous = pickBinoAnimation(situation, null, () => 0);
      for (let i = 0; i < 30; i += 1) {
        const next = pickBinoAnimation(situation, previous, () => 0);
        expect(next).not.toBe(previous);
        previous = next;
      }
    }
  });

  it("pacote offline lista WebP + PNG de todos os estados", () => {
    expect(BINO_ANIMATION_FILES).toHaveLength(44);
    expect(new Set(BINO_ANIMATION_FILES).size).toBe(44);
    for (const file of BINO_ANIMATION_FILES) {
      expect(file.startsWith("/branding/bino/animacoes/bino-")).toBe(true);
      expect(file.endsWith(".webp") || file.endsWith(".png")).toBe(true);
    }
  });
});

import { describe, expect, it } from "vitest";
import {
  BINO_ANIMATIONS,
  BINO_ANIMATION_FILES,
  binoAnimationSrc,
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

  it("pacote offline lista WebP + PNG de todos os estados", () => {
    expect(BINO_ANIMATION_FILES).toHaveLength(44);
    expect(new Set(BINO_ANIMATION_FILES).size).toBe(44);
    for (const file of BINO_ANIMATION_FILES) {
      expect(file.startsWith("/branding/bino/animacoes/bino-")).toBe(true);
      expect(file.endsWith(".webp") || file.endsWith(".png")).toBe(true);
    }
  });
});

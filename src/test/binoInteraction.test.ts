import { describe, expect, it } from "vitest";
import {
  reduceBinoSurface,
  swipeFollow,
  type BinoSurfaceMode,
} from "@/lib/binoInteraction";

describe("máquina de estados da superfície do Bino", () => {
  it("deslizar pra cima abre opções e repetir fecha", () => {
    expect(reduceBinoSurface("idle", "swipe-up")).toBe("quick");
    expect(reduceBinoSurface("quick", "swipe-up")).toBe("idle");
    expect(reduceBinoSurface("mini", "swipe-up")).toBe("quick");
  });

  it("deslizar pro lado abre a caixinha e repetir fecha caixa e miniatura", () => {
    expect(reduceBinoSurface("idle", "swipe-side")).toBe("composer");
    expect(reduceBinoSurface("composer", "swipe-side")).toBe("idle");
    expect(reduceBinoSurface("mini", "swipe-side")).toBe("idle");
  });

  it("restaurar reabre onde parou: miniatura ou caixinha", () => {
    expect(reduceBinoSurface("idle", "restore-mini")).toBe("mini");
    expect(reduceBinoSurface("idle", "restore-composer")).toBe("composer");
  });

  it("enviar conversa em miniatura e continua nela", () => {
    expect(reduceBinoSurface("composer", "send")).toBe("mini");
    expect(reduceBinoSurface("mini", "send")).toBe("mini");
  });

  it("cancelar e expandir sempre voltam pra bolinha", () => {
    const modes: BinoSurfaceMode[] = ["idle", "quick", "composer", "mini"];
    for (const mode of modes) {
      expect(reduceBinoSurface(mode, "swipe-down")).toBe("idle");
      expect(reduceBinoSurface(mode, "dismiss")).toBe("idle");
      expect(reduceBinoSurface(mode, "expand")).toBe("idle");
      expect(reduceBinoSurface(mode, "open-full")).toBe("idle");
    }
  });
});

describe("medalhão acompanhando o dedo", () => {
  it("amortece o deslocamento e limita o teto", () => {
    expect(swipeFollow(-50, 0, false)).toEqual({
      x: -17.5,
      y: 0,
      progress: 50 / 56,
    });
    expect(swipeFollow(-500, -500, false).x).toBe(-30);
    expect(swipeFollow(-500, -500, false).progress).toBe(1);
  });

  it("redução de movimento não desloca nada", () => {
    expect(swipeFollow(-80, -80, true)).toEqual({ x: 0, y: 0, progress: 0 });
  });
});

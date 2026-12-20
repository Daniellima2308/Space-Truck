import { afterEach, describe, expect, it, vi } from "vitest";
import {
  aquecerVozBino,
  BINO_VOZ_ESPERA_TOTAL,
  nextBinoVozEspera,
} from "@/lib/binoVozEspera";

describe("áudios de espera do Bino", () => {
  it("tem várias frases e nunca repete em sequência", () => {
    expect(BINO_VOZ_ESPERA_TOTAL).toBeGreaterThanOrEqual(6);
    let anterior = nextBinoVozEspera();
    expect(anterior.startsWith("data:audio/mpeg;base64,")).toBe(true);
    const vistas = new Set([anterior]);
    for (let i = 0; i < 60; i += 1) {
      const atual = nextBinoVozEspera();
      expect(atual).not.toBe(anterior);
      vistas.add(atual);
      anterior = atual;
    }
    expect(vistas.size).toBe(BINO_VOZ_ESPERA_TOTAL);
  });
  it("aquece a voz no máximo uma vez por minuto", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T22:00:00Z"));
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    aquecerVozBino();
    aquecerVozBino();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/health"),
      expect.anything(),
    );
    vi.advanceTimersByTime(61_000);
    aquecerVozBino();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("aquecimento offline ou falhando não quebra nem chama à toa", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T23:00:00Z"));
    const fetchMock = vi.fn().mockRejectedValue(new Error("sem sinal"));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.resetModules();
    const offline = await import("@/lib/binoVozEspera");
    offline.aquecerVozBino();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    offline.aquecerVozBino();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
});

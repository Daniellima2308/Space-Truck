import { describe, expect, it } from "vitest";
import { BINO_VOZ_ESPERA_TOTAL, nextBinoVozEspera } from "@/lib/binoVozEspera";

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
});

import { describe, expect, it } from "vitest";
import {
  SPACE_PX_ALERT_CLOSE_JA_SAIU_COUNT,
  SPACE_PX_ALERT_EXPIRY_HOURS,
  SPACE_PX_FREE_ADS_PER_MONTH,
} from "./constants";

/**
 * Trava das decisões de Daniel de 2026-12-11 (cap. 25): se um número
 * mudar, estes testes quebram de propósito para lembrar de revisar as
 * regras que dependem dele.
 */
describe("constantes decididas do Space PX", () => {
  it("anúncios grátis do plano Base são 2 por mês", () => {
    expect(SPACE_PX_FREE_ADS_PER_MONTH).toBe(2);
  });

  it("expiração existe para todos os 5 tipos de aviso e é positiva", () => {
    const types = ["policia", "fila", "buraco", "assalto", "outro"] as const;
    for (const type of types) {
      expect(SPACE_PX_ALERT_EXPIRY_HOURS[type]).toBeGreaterThan(0);
    }
    expect(Object.keys(SPACE_PX_ALERT_EXPIRY_HOURS).sort()).toEqual([...types].sort());
  });

  it("expiração por tipo segue as decisões de Daniel", () => {
    expect(SPACE_PX_ALERT_EXPIRY_HOURS).toEqual({
      policia: 2,
      fila: 1,
      buraco: 12,
      assalto: 6,
      // "outro" não entrou na decisão: segue provisório em 2h.
      outro: 2,
    });
  });

  it("encerramento por 'Já saiu' exige 2 marcações", () => {
    expect(SPACE_PX_ALERT_CLOSE_JA_SAIU_COUNT).toBe(2);
  });
});

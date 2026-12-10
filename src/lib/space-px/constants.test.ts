import { describe, expect, it } from "vitest";
import {
  SPACE_PX_ALERT_CLOSE_JA_SAIU_COUNT,
  SPACE_PX_ALERT_EXPIRY_HOURS,
  SPACE_PX_FREE_ADS_PER_MONTH,
} from "./constants";

/**
 * Trava de sanidade das constantes PROVISÓRIAS (A DEFINIR POR DANIEL,
 * cap. 25): se Daniel mudar um número, estes testes quebram de propósito
 * para lembrar de revisar as regras que dependem dele.
 */
describe("constantes provisórias do Space PX", () => {
  it("limite grátis de anúncios por mês é 5", () => {
    expect(SPACE_PX_FREE_ADS_PER_MONTH).toBe(5);
  });

  it("expiração existe para todos os 5 tipos de aviso e é positiva", () => {
    const types = ["policia", "fila", "buraco", "assalto", "outro"] as const;
    for (const type of types) {
      expect(SPACE_PX_ALERT_EXPIRY_HOURS[type]).toBeGreaterThan(0);
    }
    expect(Object.keys(SPACE_PX_ALERT_EXPIRY_HOURS).sort()).toEqual([...types].sort());
  });

  it("expiração por tipo segue os valores provisórios", () => {
    expect(SPACE_PX_ALERT_EXPIRY_HOURS).toEqual({
      policia: 2,
      fila: 1,
      buraco: 24,
      assalto: 4,
      outro: 2,
    });
  });

  it("encerramento por 'Já saiu' exige 3 marcações", () => {
    expect(SPACE_PX_ALERT_CLOSE_JA_SAIU_COUNT).toBe(3);
  });
});

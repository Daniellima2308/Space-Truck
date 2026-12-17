import { describe, expect, it } from "vitest";
import {
  BINO_GLOSSARIO_PX,
  separarTermosPx,
} from "@/lib/binoGlossarioPx";

describe("glossário PX do Bino", () => {
  it("tem repertório rico, sem termo repetido e todo significado preenchido", () => {
    expect(BINO_GLOSSARIO_PX.length).toBeGreaterThanOrEqual(34);
    const termos = BINO_GLOSSARIO_PX.map((t) => t.termo.toLowerCase());
    expect(new Set(termos).size).toBe(termos.length);
    for (const termo of BINO_GLOSSARIO_PX) {
      expect(termo.significado.trim().length).toBeGreaterThan(3);
    }
    for (const esperado of ["QAP", "QTH", "QSL", "QRV", "QRM", "QRN", "QSY", "QTR", "posi", "câmbio", "na escuta", "tubarão", "cristal"]) {
      expect(termos).toContain(esperado.toLowerCase());
    }
  });

  it("marca os termos do PX e preserva o texto inteiro", () => {
    const texto = "Posi, posi! Tá no QAP aí? Teu QTH tá pertinho, câmbio.";
    const partes = separarTermosPx(texto);
    expect(partes.map((p) => p.texto).join("")).toBe(texto);
    const marcados = partes.filter((p) => p.glossario).map((p) => p.texto);
    expect(marcados).toEqual(["Posi", "posi", "QAP", "QTH", "câmbio"]);
  });

  it("termo composto casa antes do curto", () => {
    const partes = separarTermosPx("Chegou no QTH de sossego, posi?");
    const marcados = partes.filter((p) => p.glossario);
    expect(marcados.map((p) => p.texto)).toEqual(["QTH de sossego", "posi"]);
    expect(marcados[0].glossario?.significado).toContain("casa");
  });

  it("não marca valor, cidade nem palavra comum por engano", () => {
    const texto = "Foram 73 litros e R$ 51,00 de pedágio até Santiago, saldo negativo. A taxa de câmbio do dólar subiu.";
    const partes = separarTermosPx(texto);
    expect(partes.filter((p) => p.glossario)).toEqual([]);
    expect(partes.map((p) => p.texto).join("")).toBe(texto);
  });

  it("código Q em caixa baixa não vira termo", () => {
    const partes = separarTermosPx("escreveu qap no papel");
    expect(partes.filter((p) => p.glossario)).toEqual([]);
  });
});

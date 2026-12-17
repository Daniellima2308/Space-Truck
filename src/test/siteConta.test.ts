import { describe, expect, it } from "vitest";
// Mesma fonte que a home pública carrega em /site/conta.js.
// @ts-expect-error módulo JS público sem tipos
import { ContaViagem } from "../../public/site/conta.js";

const { calcular, estadoDe } = ContaViagem;

// Testes da prova v7.6 adaptados: matemática mantida 17/17.
describe("conta da viagem da home publica", () => {
  it("caso do julgamento: frete 8.300, diesel 1.600, comissao 17%", () => {
    const a = calcular({ frete: 8300, diesel: 1600, pedagio: 0, comissaoPct: 17, despesas: 805, km: 1245 });
    expect(Math.abs(a.empate - 2898)).toBeLessThanOrEqual(2);
    expect(a.comissao).toBe(1411);
    expect(a.saldo).toBe(8300 - 1600 - 1411 - 805);
    expect(Math.abs(a.margem - ((8300 - 3816) / 8300) * 100)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(a.custoKm - 3816 / 1245)).toBeLessThanOrEqual(0.01);
  });

  it("exemplo padrao da pagina reconcilia inteiro", () => {
    const m = calcular({ frete: 5400, diesel: 1940, pedagio: 340, comissaoPct: 17, despesas: 805, km: 1245 });
    expect(m.comissao).toBe(918);
    expect(m.custo).toBe(1940 + 340 + 918 + 805);
    expect(m.saldo).toBe(1397);
    expect(Math.abs(m.margem - 25.9)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(m.custoKm - 4003 / 1245)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(m.empate - 3085 / 0.83)).toBeLessThanOrEqual(2);
    expect(estadoDe(m)).toBe("bom");
  });

  it("no frete de empate o saldo zera", () => {
    const m = calcular({ frete: 5400, diesel: 1940, pedagio: 340, comissaoPct: 17, despesas: 805, km: 1245 });
    const e = calcular({ frete: m.empate, diesel: 1940, pedagio: 340, comissaoPct: 17, despesas: 805, km: 1245 });
    expect(Math.abs(e.saldo)).toBeLessThanOrEqual(1.5);
  });

  it("estados de prejuizo e apertado", () => {
    expect(estadoDe(calcular({ frete: 3000, diesel: 2200, pedagio: 300, comissaoPct: 17, despesas: 805, km: 900 }))).toBe("prejuizo");
    expect(estadoDe(calcular({ frete: 4600, diesel: 1940, pedagio: 340, comissaoPct: 17, despesas: 805, km: 1245 }))).toBe("apertado");
  });

  it("bordas nao explodem", () => {
    expect(calcular({ frete: 1000, diesel: 100, pedagio: 0, comissaoPct: 10, despesas: 0, km: 0 }).custoKm).toBe(0);
    expect(calcular({ frete: 0, diesel: 100, pedagio: 0, comissaoPct: 10, despesas: 0, km: 10 }).margem).toBe(0);
  });
});

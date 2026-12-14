import { describe, expect, it } from "vitest";
import {
  binoScreenContext,
  classifyGesture,
  shouldStartDrag,
  swipeDirection,
} from "@/lib/binoGestures";

const idle = { longPressed: false, dragging: false };

describe("gestos do botão do Bino", () => {
  it("clique parado abre o chat (tap)", () => {
    expect(classifyGesture({ dx: 2, dy: -3, elapsedMs: 120 }, idle)).toBe("tap");
  });

  it("deslizar pra cima rápido abre opções rápidas", () => {
    expect(classifyGesture({ dx: 6, dy: -80, elapsedMs: 180 }, idle)).toBe("swipe-up");
  });

  it("deslizar pro lado rápido abre a caixa de texto/áudio", () => {
    expect(classifyGesture({ dx: -90, dy: 8, elapsedMs: 200 }, idle)).toBe("swipe-side");
    expect(classifyGesture({ dx: 90, dy: -8, elapsedMs: 200 }, idle)).toBe("swipe-side");
  });

  it("deslizar pra baixo rápido é o gesto reverso de fechar", () => {
    expect(classifyGesture({ dx: 0, dy: 90, elapsedMs: 200 }, idle)).toBe("swipe-down");
    expect(swipeDirection(4, 80)).toBe("down");
  });

  it("movimento lento não vira deslize: é arrasto de reposicionar", () => {
    const slow = { dx: 0, dy: -80, elapsedMs: 900 };
    expect(shouldStartDrag(slow)).toBe(true);
    expect(classifyGesture(slow, { longPressed: false, dragging: true })).toBe("drag");
  });

  it("movimento torto vira arrasto, não deslize", () => {
    const diagonal = { dx: 55, dy: -55, elapsedMs: 200 };
    expect(swipeDirection(diagonal.dx, diagonal.dy)).toBeNull();
    expect(shouldStartDrag(diagonal)).toBe(true);
  });

  it("segurar parado continua sendo voz (long-press vence o soltar)", () => {
    expect(
      classifyGesture({ dx: 1, dy: 1, elapsedMs: 700 }, { longPressed: true, dragging: false }),
    ).toBe("long-press");
  });

  it("deslize curto demais vira clique, não some", () => {
    expect(classifyGesture({ dx: 0, dy: -30, elapsedMs: 150 }, idle)).toBe("tap");
    expect(shouldStartDrag({ dx: 0, dy: -30, elapsedMs: 150 })).toBe(false);
  });
});

describe("opções rápidas por tela", () => {
  it("detalhe da viagem tem abastecimento, despesa e fechar trecho", () => {
    const ctx = binoScreenContext("/app/trip/abc-123");
    expect(ctx.actions.map((a) => a.label)).toEqual([
      "Lançar abastecimento",
      "Adicionar despesa",
      "Fechar conta do trecho",
    ]);
  });

  it("home tem resumo, viagens abertas e comparativo", () => {
    const ctx = binoScreenContext("/app");
    expect(ctx.actions.map((a) => a.label)).toEqual([
      "Resumo geral",
      "Viagens em aberto",
      "Comparativo de faturamento",
    ]);
  });

  it("manutenção tem revisão, média e fora da curva", () => {
    const ctx = binoScreenContext("/app/maintenance");
    expect(ctx.actions.map((a) => a.label)).toEqual([
      "Alertas de revisão",
      "Média do caminhão",
      "Custos fora da curva",
    ]);
  });
});

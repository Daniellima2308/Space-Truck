import { describe, expect, it } from "vitest";
import {
  buildFuelingFinancialPlan,
  calculateFuelingPricePerLiter,
  getWeightedTripAverageConsumption,
  isPartialCountedInClosedCycle,
} from "@/lib/fueling";

describe("fueling domain helpers", () => {
  it("calcula preço por litro com arredondamento de centavos", () => {
    expect(calculateFuelingPricePerLiter(100, 18.73)).toBe(5.34);
  });

  it("mantém média zerada quando não existe base anterior válida", () => {
    const plan = buildFuelingFinancialPlan({
      fuelings: [
        {
          id: "fuel-1",
          tripId: "trip-1",
          stationName: "Posto Base",
          totalValue: 500,
          liters: 100,
          kmCurrent: 1000,
          fullTank: true,
          date: "2026-03-20",
        },
      ],
      tripStartKmMap: new Map([["trip-1", 900]]),
    });

    expect(plan[0]).toMatchObject({ average: 0, allocatedValue: null, originalTotalValue: null });
  });

  it("calcula média em tanque cheio com base anterior válida", () => {
    const plan = buildFuelingFinancialPlan({
      fuelings: [
        {
          id: "fuel-1",
          tripId: "trip-1",
          stationName: "Posto A",
          totalValue: 600,
          liters: 100,
          kmCurrent: 1000,
          fullTank: true,
          date: "2026-03-20",
        },
        {
          id: "fuel-2",
          tripId: "trip-1",
          stationName: "Posto B",
          totalValue: 650,
          liters: 80,
          kmCurrent: 1480,
          fullTank: true,
          date: "2026-03-21",
        },
      ],
      tripStartKmMap: new Map([["trip-1", 900]]),
    });

    expect(plan[1]).toMatchObject({ average: 6, allocatedValue: null, originalTotalValue: null });
  });

  it("rateia combustível entre múltiplas viagens sem perder nem duplicar custo", () => {
    const plan = buildFuelingFinancialPlan({
      fuelings: [
        {
          id: "fuel-base",
          tripId: "trip-1",
          stationName: "Posto Base",
          totalValue: 900,
          liters: 150,
          kmCurrent: 300,
          fullTank: true,
          date: "2026-03-18",
        },
        {
          id: "fuel-rateio",
          tripId: "trip-3",
          stationName: "Posto Final",
          totalValue: 1000,
          liters: 100,
          kmCurrent: 1000,
          fullTank: true,
          date: "2026-03-22",
        },
      ],
      tripStartKmMap: new Map([
        ["trip-1", 100],
        ["trip-2", 500],
        ["trip-3", 800],
      ]),
    });

    expect(plan[1].allocatedValue).toBe(285.72);
    expect(plan[1].originalTotalValue).toBe(1000);
    expect(plan[1].rateioExpenses).toEqual([
      expect.objectContaining({ tripId: "trip-1", value: 285.71 }),
      expect.objectContaining({ tripId: "trip-2", value: 428.57 }),
    ]);
    const allocatedTotal =
      (plan[1].allocatedValue || 0) +
      plan[1].rateioExpenses.reduce((sum, expense) => sum + expense.value, 0);
    expect(allocatedTotal).toBe(1000);
  });

  it("calcula média consolidada ponderada por litros válidos", () => {
    expect(
      getWeightedTripAverageConsumption([
        { fullTank: true, average: 5, liters: 100 },
        { fullTank: true, average: 7, liters: 20 },
      ]),
    ).toBe(5.33);
  });
});

describe("trecho com parcial no meio (auditoria 2026-12-16)", () => {
  const base = {
    stationName: "Posto",
    date: "2026-03-20",
  };

  it("média soma litros do parcial: 900 km ÷ 300 L = 3,0", () => {
    const plan = buildFuelingFinancialPlan({
      fuelings: [
        { ...base, id: "f1", tripId: "t1", totalValue: 600, liters: 150, kmCurrent: 100000, fullTank: true },
        { ...base, id: "f2", tripId: "t1", totalValue: 600, liters: 150, kmCurrent: 100450, fullTank: false },
        { ...base, id: "f3", tripId: "t1", totalValue: 600, liters: 150, kmCurrent: 100900, fullTank: true },
      ],
      tripStartKmMap: new Map([["t1", 99900]]),
    });
    expect(plan[2].average).toBe(3);
    expect(plan[2].segmentLiters).toBe(300);
    // Sem cruzamento de viagem, custo fica onde foi lançado.
    expect(plan[1].effectiveTripValue).toBe(600);
    expect(plan[2].effectiveTripValue).toBe(600);
    expect(plan[2].rateioExpenses).toEqual([]);
  });

  it("viagem nova sem frete não duplica: fechamento fica 0 e rateio leva o trecho", () => {
    const plan = buildFuelingFinancialPlan({
      fuelings: [
        { ...base, id: "f1", tripId: "t1", totalValue: 600, liters: 150, kmCurrent: 100000, fullTank: true },
        { ...base, id: "f2", tripId: "t2", totalValue: 600, liters: 150, kmCurrent: 100900, fullTank: true },
      ],
      // t2 sem frete: início cai no km do fechamento.
      tripStartKmMap: new Map([["t1", 99900], ["t2", 100900]]),
    });
    expect(plan[1].effectiveTripValue).toBe(0);
    expect(plan[1].allocatedValue).toBe(0);
    const rateio = plan[1].rateioExpenses.reduce((sum, e) => sum + e.value, 0);
    expect(rateio).toBe(600);
    expect(plan[1].effectiveTripValue + rateio).toBe(600);
  });

  it("custo do parcial entra no rateio do trecho entre viagens", () => {
    const plan = buildFuelingFinancialPlan({
      fuelings: [
        { ...base, id: "f1", tripId: "t1", totalValue: 600, liters: 150, kmCurrent: 100000, fullTank: true },
        { ...base, id: "f2", tripId: "t1", totalValue: 300, liters: 75, kmCurrent: 100450, fullTank: false },
        { ...base, id: "f3", tripId: "t2", totalValue: 300, liters: 75, kmCurrent: 100900, fullTank: true },
      ],
      tripStartKmMap: new Map([["t1", 99900], ["t2", 100450]]),
    });
    // Trecho: 900 km, R$ 600; metade do km em cada viagem.
    expect(plan[2].average).toBe(6);
    expect(plan[2].effectiveTripValue).toBe(300);
    expect(plan[2].rateioExpenses).toEqual([
      expect.objectContaining({ tripId: "t1", value: 300 }),
    ]);
    // Parcial zerado aqui pra não duplicar com o rateio.
    expect(plan[1].effectiveTripValue).toBe(0);
    expect(plan[1].originalTotalValue).toBe(300);
    const total =
      plan[1].effectiveTripValue +
      plan[2].effectiveTripValue +
      plan[2].rateioExpenses.reduce((sum, e) => sum + e.value, 0);
    expect(total).toBe(600);
  });

  it("média ponderada usa litros do trecho", () => {
    expect(
      getWeightedTripAverageConsumption([
        { fullTank: true, average: 3, liters: 150, segmentLiters: 300 },
        { fullTank: true, average: 6, liters: 100, segmentLiters: 100 },
      ]),
    ).toBe(3.75);
  });

  it("parcial antes do Marco Zero não entrou em média nenhuma", () => {
    const partial = { id: "p", kmCurrent: 100500, date: "2026-12-15" };
    const all = [
      { ...partial, fullTank: false, average: 0 },
      { id: "f1", kmCurrent: 101000, date: "2026-12-16", fullTank: true, average: 0 },
    ];
    expect(isPartialCountedInClosedCycle(partial, all)).toBe(false);
    const closed = [
      { id: "base", kmCurrent: 100000, date: "2026-12-14", fullTank: true, average: 0 },
      { ...partial, fullTank: false, average: 0 },
      { id: "f2", kmCurrent: 101800, date: "2026-12-16", fullTank: true, average: 3 },
    ];
    expect(isPartialCountedInClosedCycle(partial, closed)).toBe(true);
  });
});

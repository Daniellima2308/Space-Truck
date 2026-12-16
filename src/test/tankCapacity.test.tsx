import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  estimateTankCapacity,
  litersAboveTankEstimate,
} from "@/lib/tankCapacity";
import { TankCapacityCard } from "@/components/trip/TankCapacityCard";
import { getEmptyKmStatus } from "@/domain/operation/tripSummaries";
import {
  getAverageSanityWarning,
  validateKmByContext,
} from "@/lib/fieldValidation";
import { fetchAllRows, PAGE_SIZE } from "@/lib/pagination";
import type { Trip } from "@/types";

const full = (liters: number) => ({ liters, fullTank: true });
const partial = (liters: number) => ({ liters, fullTank: false });

describe("estimativa de capacidade do tanque", () => {
  it("sem fechamento de tanque cheio, não estima nada", () => {
    expect(estimateTankCapacity([])).toBeNull();
    expect(estimateTankCapacity([partial(200)])).toBeNull();
  });

  it("um fechamento só: piso conhecido, confiança baixa, faixa aberta", () => {
    const estimate = estimateTankCapacity([full(268)])!;
    expect(estimate.floorLiters).toBe(268);
    expect(estimate.confidence).toBe("baixa");
    expect(estimate.rangeLiters[0]).toBe(268);
    expect(estimate.rangeLiters[1]).toBeGreaterThan(268);
    expect(estimate.closingsMissing).toBeGreaterThan(0);
  });

  it("vários fechamentos perto do piso cravam tamanho comum", () => {
    const estimate = estimateTankCapacity([
      full(255),
      full(262),
      full(268),
      full(260),
      full(266),
      full(258),
      partial(90),
    ])!;
    expect(estimate.estimatedLiters).toBe(275);
    expect(estimate.confidence).toBe("alta");
    expect(estimate.rangeLiters).toEqual([275, 275]);
    expect(estimate.closingsUsed).toBe(6);
    expect(estimate.closingsMissing).toBe(0);
  });

  it("litros acima do tanque pedem confirmação; dentro, não", () => {
    const estimate = estimateTankCapacity([
      full(255),
      full(262),
      full(268),
      full(260),
      full(266),
    ]);
    expect(litersAboveTankEstimate(270, estimate)).toBe(false);
    expect(litersAboveTankEstimate(400, estimate)).toBe(true);
    expect(litersAboveTankEstimate(400, null)).toBe(false);
  });

  it("card fechado lê em 3 segundos e expande com a explicação simples", () => {
    const estimate = estimateTankCapacity([
      full(255),
      full(262),
      full(268),
      full(260),
      full(266),
      full(258),
    ])!;
    render(<TankCapacityCard estimate={estimate} />);
    const button = screen.getByRole("button", { expanded: false });
    expect(button).toHaveTextContent("Teu tanque é de uns 275 litros");
    fireEvent.click(button);
    expect(screen.getByRole("button", { expanded: true })).toBeTruthy();
    expect(screen.getByText(/Maior enchimento que já vi/)).toBeTruthy();
    expect(screen.getByText("268 litros")).toBeTruthy();
    expect(screen.getByText(/Não precisei te perguntar nada/)).toBeTruthy();
  });
});

describe("km vazio", () => {
  const baseTrip = {
    id: "t1",
    status: "open",
    estimatedDistance: 0,
    fuelings: [
      { kmCurrent: 100_000 },
      { kmCurrent: 101_000 },
    ],
    freights: [],
  } as unknown as Trip;

  it("fecha quando todo frete tem km", () => {
    const trip = {
      ...baseTrip,
      freights: [
        {
          status: "completed",
          kmInitial: 100_100,
          estimatedDistance: 800,
        },
      ],
    } as unknown as Trip;
    const status = getEmptyKmStatus(trip);
    expect(status.freightsMissingKm).toBe(0);
    expect(status.emptyKm).toBe(200);
  });

  it("frete sem km trava a conta em vez de mostrar pela metade", () => {
    const trip = {
      ...baseTrip,
      freights: [
        { status: "completed", kmInitial: 0, estimatedDistance: 800 },
      ],
    } as unknown as Trip;
    const status = getEmptyKmStatus(trip);
    expect(status.freightsMissingKm).toBe(1);
    expect(status.emptyKm).toBeNull();
  });
});

describe("sanidade de km e média", () => {
  it("km zerado não passa", () => {
    expect(validateKmByContext(0, "Odômetro", []).isValid).toBe(false);
    expect(validateKmByContext(100_900, "Odômetro", []).isValid).toBe(true);
  });

  it("média absurda avisa; média de caminhão não", () => {
    expect(getAverageSanityWarning(900, 300)).toBeNull();
    expect(getAverageSanityWarning(9_000, 300)).toContain("dígito a mais");
  });
});

describe("paginação", () => {
  it("busca além das 1.000 linhas", async () => {
    const total = PAGE_SIZE + 250;
    const rows = await fetchAllRows<number>(async (from, to) => ({
      data: Array.from(
        { length: Math.max(0, Math.min(to + 1, total) - from) },
        (_, i) => from + i,
      ),
      error: null,
    }));
    expect(rows).toHaveLength(total);
    expect(rows[total - 1]).toBe(total - 1);
  });
});

import { estimateTankLevel, estimateTruckAverage } from "@/lib/tankLevel";

describe("nível estimado e litros pra encher", () => {
  const fuelings = [
    { liters: 260, kmCurrent: 97000, fullTank: true, date: "2026-11-20" },
    { liters: 262, kmCurrent: 97800, fullTank: true, date: "2026-11-27" },
    { liters: 268, kmCurrent: 98600, fullTank: true, date: "2026-12-04" },
    { liters: 260, kmCurrent: 99400, fullTank: true, date: "2026-12-08" },
    { liters: 266, kmCurrent: 100200, fullTank: true, date: "2026-12-12" },
    { liters: 258, kmCurrent: 101000, fullTank: true, date: "2026-12-15" },
  ];

  it("média tanque a tanque com faixa", () => {
    const average = estimateTruckAverage(fuelings)!;
    expect(average.kmPerLiter).toBeCloseTo(4000 / 1314, 3);
    expect(average.rangeKmPerLiter[0]).toBeLessThan(average.kmPerLiter);
    expect(average.rangeKmPerLiter[1]).toBeGreaterThan(average.kmPerLiter);
  });

  it("sem km novo, ancora no último lançado com data", () => {
    const level = estimateTankLevel(fuelings)!;
    expect(level.referenceKm).toBe(101000);
    expect(level.referenceIsInformed).toBe(false);
    expect(level.lastFuelingDate).toBe("2026-12-15");
    expect(level.remainingLiters).toBe(275);
    expect(level.litersToFillNow).toBe(0);
  });

  it("com km atual, nível, autonomia e litros pra encher agora", () => {
    const level = estimateTankLevel(fuelings, { currentKm: 101450 })!;
    // 450 km ÷ ~3,04 km/l ≈ 148 L gastos de 275.
    expect(level.remainingLiters).toBeGreaterThan(120);
    expect(level.remainingLiters).toBeLessThan(135);
    expect(level.litersToFillNow).toBe(275 - level.remainingLiters);
    expect(level.autonomyKm).toBeGreaterThan(350);
    expect(level.litersToFillRange[0]).toBeLessThanOrEqual(level.litersToFillNow);
    expect(level.litersToFillRange[1]).toBeGreaterThanOrEqual(level.litersToFillNow);
  });

  it("daqui a 150 km, litros pra encher lá; longe demais, não chega", () => {
    const level = estimateTankLevel(fuelings, {
      currentKm: 101450,
      extraKm: 150,
    })!;
    expect(level.future!.litersToFill).toBeGreaterThan(level.litersToFillNow);
    expect(level.future!.runsDry).toBe(false);
    const far = estimateTankLevel(fuelings, { extraKm: 5000 })!;
    expect(far.future!.runsDry).toBe(true);
  });

  it("parcial depois do cheio entra no nível", () => {
    const withPartial = [
      ...fuelings,
      { liters: 100, kmCurrent: 101300, fullTank: false, date: "2026-12-16" },
    ];
    const level = estimateTankLevel(withPartial, { currentKm: 101450 })!;
    const without = estimateTankLevel(fuelings, { currentKm: 101450 })!;
    expect(level.remainingLiters).toBe(without.remainingLiters + 100);
  });
});

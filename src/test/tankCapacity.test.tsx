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
    expect(
      screen.getByText(/Maior enchimento que já vi/),
    ).toHaveTextContent("268 litros");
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

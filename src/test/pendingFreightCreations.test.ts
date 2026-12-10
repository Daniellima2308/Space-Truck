import { describe, expect, it } from "vitest";
import {
  pendingFreightCreations,
  pendingTripChanges,
  projectFreightCreations,
} from "@/lib/pendingExpenseChanges";
import type { Freight } from "@/types";
import type { OfflineAction } from "@/lib/offlineQueue";

function makeAddFreightAction(overrides: Partial<OfflineAction["payload"]> = {}): OfflineAction {
  return {
    id: "action-1",
    type: "addFreight",
    payload: {
      id: "freight-pending-1",
      trip_id: "trip-1",
      origin: "Osório",
      destination: "Florianópolis",
      km_initial: 100500,
      km_final: 0,
      gross_value: 3000,
      commission_percent: 17,
      commission_value: 510,
      status: "planned",
      estimated_distance: 0,
      amount_received: 0,
      ...overrides,
    },
    createdAt: "2026-12-09T12:00:00.000Z",
  };
}

const confirmedFreight: Freight = {
  id: "freight-confirmed-1",
  tripId: "trip-1",
  origin: "Osório",
  destination: "Curitiba",
  kmInitial: 100000,
  grossValue: 3000,
  commissionPercent: 17,
  commissionValue: 510,
  status: "in_progress",
  estimatedDistance: 400,
  amountReceived: 0,
  createdAt: "2026-12-09T10:00:00.000Z",
};

describe("pendingFreightCreations (B4)", () => {
  it("projeta um frete offline como criação pendente", () => {
    const creations = pendingFreightCreations([makeAddFreightAction()]);
    expect(creations).toHaveLength(1);
    expect(creations[0].type).toBe("addFreight");
    expect(creations[0].freight.id).toBe("freight-pending-1");
    expect(creations[0].freight.origin).toBe("Osório");
    expect(creations[0].freight.destination).toBe("Florianópolis");
    expect(creations[0].freight.kmInitial).toBe(100500);
    expect(creations[0].freight.grossValue).toBe(3000);
    expect(creations[0].freight.status).toBe("planned");
  });

  it("ignora ações de outro tipo e fretes sem id", () => {
    const creations = pendingFreightCreations([
      { ...makeAddFreightAction(), type: "addExpense" },
      makeAddFreightAction({ id: undefined }),
      makeAddFreightAction({ status: "voando" }),
    ]);
    expect(creations).toHaveLength(0);
  });

  it("projectFreightCreations mistura pendentes com confirmados sem duplicar", () => {
    const creations = pendingFreightCreations([makeAddFreightAction()]);
    const { visible, pendingIds } = projectFreightCreations(
      [confirmedFreight],
      creations,
      "trip-1",
    );
    expect(visible).toHaveLength(2);
    expect(pendingIds.has("freight-pending-1")).toBe(true);
    expect(pendingIds.has("freight-confirmed-1")).toBe(false);
    // Não mistura fretes de outra viagem.
    const other = projectFreightCreations([confirmedFreight], creations, "trip-2");
    expect(other.visible).toHaveLength(1);
    expect(other.pendingIds.size).toBe(0);
  });

  it("não duplica um frete que já foi confirmado com o mesmo id", () => {
    const creations = pendingFreightCreations([makeAddFreightAction()]);
    const alreadyConfirmed: Freight = {
      ...confirmedFreight,
      id: "freight-pending-1",
      origin: "Osório",
      destination: "Florianópolis",
    };
    const { visible, pendingIds } = projectFreightCreations(
      [alreadyConfirmed],
      creations,
      "trip-1",
    );
    expect(visible).toHaveLength(1);
    expect(visible[0].id).toBe("freight-pending-1");
    expect(pendingIds.has("freight-pending-1")).toBe(true);
  });

  it("projeta ajustes de saldo válidos do frete offline", () => {
    const creations = pendingFreightCreations([
      makeAddFreightAction({
        balance_adjustments: [
          { type: "discount", amount: 100, note: "Desconto combinado" },
          { type: "increase", amount: 50 },
        ],
      }),
    ]);
    expect(creations).toHaveLength(1);
    expect(creations[0].freight.balanceAdjustments).toEqual([
      { type: "discount", amount: 100, note: "Desconto combinado" },
      { type: "increase", amount: 50 },
    ]);
  });

  it("descarta itens inválidos de ajustes de saldo e mantém só os válidos", () => {
    const creations = pendingFreightCreations([
      makeAddFreightAction({
        balance_adjustments: [
          { type: "discount", amount: 100 },
          null,
          { type: "outro", amount: 10 },
          { type: "increase", amount: "cinquenta" },
          { type: "discount" },
        ],
      }),
    ]);
    expect(creations).toHaveLength(1);
    expect(creations[0].freight.balanceAdjustments).toEqual([
      { type: "discount", amount: 100 },
    ]);
  });

  it("sem ajustes válidos o frete projetado não tem balanceAdjustments", () => {
    const empty = pendingFreightCreations([
      makeAddFreightAction({ balance_adjustments: [] }),
    ]);
    expect(empty).toHaveLength(1);
    expect(empty[0].freight.balanceAdjustments).toBeUndefined();

    const onlyInvalid = pendingFreightCreations([
      makeAddFreightAction({
        balance_adjustments: [{ type: "outro", amount: 10 }],
      }),
    ]);
    expect(onlyInvalid).toHaveLength(1);
    expect(onlyInvalid[0].freight.balanceAdjustments).toBeUndefined();
  });

  it("pendingTripChanges inclui criações de frete", () => {
    const changes = pendingTripChanges([makeAddFreightAction()]);
    expect(changes.some((c) => c.type === "addFreight")).toBe(true);
  });
});

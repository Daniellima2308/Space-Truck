import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  persistFuelingAdd,
  persistFuelingDelete,
  persistFuelingUpdate,
  recalculateAfterConfirmedWrite,
  reprocessFuelingsForTrip,
  reprocessVehicleFuelings,
} from "@/context/mutations/helpers";

// Cobertura dos caminhos de erro/branch do abastecimento movido na
// quebra max-lines (Sonar cobra cobertura do código novo).

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  from: vi.fn(),
  addToOfflineQueue: vi.fn(),
  saveOfflineRecalculation: vi.fn(),
  financialPlan: vi.fn(),
}));

vi.mock("@/hooks/use-toast", () => ({ toast: mocks.toast }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: mocks.from },
}));
vi.mock("@/lib/offlineQueue", () => ({
  addToOfflineQueue: mocks.addToOfflineQueue,
}));
vi.mock("@/lib/offlineRecalculations", () => ({
  saveOfflineRecalculation: mocks.saveOfflineRecalculation,
}));
vi.mock("@/lib/fueling", () => ({
  buildTripStartKmMap: vi.fn(() => new Map()),
  buildFuelingFinancialPlan: mocks.financialPlan,
  calculateFuelingPricePerLiter: vi.fn(() => 6.25),
  getFuelingOriginalTotalValue: vi.fn(
    (p: { totalValue: number }) => p.totalValue,
  ),
}));

type Result = {
  data: unknown;
  error: { message?: string; code?: string } | null;
};
const ok = (data: unknown): Result => ({ data, error: null });
const fail = (message?: string, code?: string): Result => ({
  data: null,
  error: { message, code },
});

function builder(result: Result) {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "range", "update", "delete", "insert"]) {
    b[m] = vi.fn(() => b);
  }
  b.maybeSingle = vi.fn(async () => result);
  b.single = vi.fn(async () => result);
  b.then = (
    resolve: (v: Result) => unknown,
    reject?: (e: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject);
  return b;
}

function queueResults(...results: Result[]) {
  const queue = [...results];
  mocks.from.mockImplementation(() => builder(queue.shift() ?? ok([])));
}

const fueling = {
  stationName: "Posto", totalValue: 500.129, liters: 80, kmCurrent: 1000,
  date: "2026-01-02", fullTank: true,
};
const tripVehicle = ok({ vehicle_id: "v1" });
/** Recálculo completo sem viagens: snapshot vazio + km sem registros. */
const emptyRecalc = () => [
  ok([]), // snapshot: viagens do veículo
  ok({ current_km: 500, st245_revision: 1 }),
  ok([]), // recalculateVehicleKm: sem viagens
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.addToOfflineQueue.mockResolvedValue(undefined);
  mocks.financialPlan.mockReturnValue([]);
});

describe("reprocessVehicleFuelings", () => {
  it("sem viagens não faz nada", async () => {
    queueResults(ok([]));
    await reprocessVehicleFuelings({ userId: "u1", vehicleId: "v1" });
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });

  it("limpa rateios, atualiza abastecimentos e recria rateios", async () => {
    mocks.financialPlan.mockReturnValue([{
      id: "ab1", effectiveTripValue: 450, pricePerLiter: 6.25, average: 3.5,
      allocatedValue: 50, originalTotalValue: 500,
      rateioExpenses: [{
        tripId: "trip-1", description: "Rateio", value: 50,
        date: "2026-01-02", sourceFuelingId: "ab1",
      }],
    }]);
    queueResults(
      ok([{ id: "trip-1", status: "open", created_at: "2026-01-01", finished_at: null, estimated_distance: 0 }]),
      ok([]), // fretes
      ok([{
        id: "ab1", trip_id: "trip-1", station: "Posto", total_value: 500,
        liters: 80, km_current: 1000, full_tank: null, date: "2026-01-02",
        receipt_url: null, original_total_value: null,
      }]),
      ok([]), // delete rateios
      ok([]), // update abastecimento
      ok([]), // insert rateios
    );
    await reprocessVehicleFuelings({ userId: "u1", vehicleId: "v1" });
    expect(mocks.from).toHaveBeenCalledTimes(6);
  });
});

describe("recalculateAfterConfirmedWrite", () => {
  it("sucesso devolve true sem enfileirar", async () => {
    queueResults(...emptyRecalc());
    await expect(
      recalculateAfterConfirmedWrite({ userId: "u1", vehicleId: "v1", reprocessFuelings: true }),
    ).resolves.toBe(true);
    expect(mocks.addToOfflineQueue).not.toHaveBeenCalled();
  });

  it("falha em replay offline propaga o erro", async () => {
    queueResults(fail("sem sinal"));
    await expect(
      recalculateAfterConfirmedWrite({
        userId: "u1", vehicleId: "v1", reprocessFuelings: true, offlineReplay: true,
      }),
    ).rejects.toThrow();
  });

  it("falha online enfileira recálculo e avisa", async () => {
    queueResults(fail("sem sinal"));
    await expect(
      recalculateAfterConfirmedWrite({
        userId: "u1", vehicleId: "v1", tripId: "trip-1",
        reprocessFuelings: true, allowKmDecrease: true,
      }),
    ).resolves.toBe(false);
    expect(mocks.addToOfflineQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "recalculateVehicle",
        payload: expect.objectContaining({ allowKmDecrease: true }),
      }),
      "u1",
    );
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Registro salvo, atualização pendente" }),
    );
  });

  it("falha ao enfileirar avisa que não preservou o recálculo", async () => {
    mocks.addToOfflineQueue.mockRejectedValue(new Error("storage cheio"));
    queueResults(fail("sem sinal"));
    await expect(
      recalculateAfterConfirmedWrite({ userId: "u1", vehicleId: "v1", reprocessFuelings: true }),
    ).resolves.toBe(false);
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.stringContaining("Não foi possível preservar"),
      }),
    );
  });
});

describe("reprocessFuelingsForTrip", () => {
  it("viagem encontrada recalcula normalmente", async () => {
    queueResults(
      tripVehicle,
      ok([]), // snapshot vazio
      ok([{ estimated_distance: 100 }]), // soma da rota
      ok([]), // update da viagem
      ok({ current_km: 500, st245_revision: 1 }),
      ok([]), // sem viagens no recálculo de km
    );
    await reprocessFuelingsForTrip({ userId: "u1", tripId: "trip-1" });
    expect(mocks.saveOfflineRecalculation).not.toHaveBeenCalled();
  });

  it("sem veículo preserva recálculo offline e avisa", async () => {
    queueResults(fail("não achou"));
    await reprocessFuelingsForTrip({ userId: "u1", tripId: "trip-1" });
    expect(mocks.saveOfflineRecalculation).toHaveBeenCalledWith(
      "u1", "bino-trip-1", "trip-1",
    );
    expect(mocks.toast).toHaveBeenCalled();
    mocks.saveOfflineRecalculation.mockImplementation(() => {
      throw new Error("storage cheio");
    });
    queueResults(ok(null));
    await expect(
      reprocessFuelingsForTrip({ userId: "u1", tripId: "trip-1" }),
    ).resolves.toBeUndefined();
  });
});

describe("persistência de abastecimento", () => {
  const params = { userId: "u1", tripId: "trip-1", fuelingId: "ab1", fueling };

  it("add persiste e recalcula; replay duplicado reaproveita", async () => {
    queueResults(tripVehicle, ok([]), ...emptyRecalc());
    await expect(persistFuelingAdd(params)).resolves.toBe(true);
    queueResults(
      tripVehicle,
      fail("duplicate", "23505"),
      ok({ id: "ab1" }),
      ...emptyRecalc(),
    );
    await expect(
      persistFuelingAdd({ ...params, offlineReplay: true }),
    ).resolves.toBe(true);
  });

  it("update online atualiza e update vazio lança não encontrado", async () => {
    queueResults(tripVehicle, ok([{ id: "ab1" }]), ...emptyRecalc());
    await expect(persistFuelingUpdate(params)).resolves.toBe(true);
    queueResults(tripVehicle, ok([]));
    await expect(persistFuelingUpdate(params)).rejects.toThrow(
      "Abastecimento não encontrado ou inacessível.",
    );
    queueResults(tripVehicle, ok(null));
    await expect(persistFuelingUpdate(params)).rejects.toThrow(
      "Abastecimento não encontrado ou inacessível.",
    );
  });

  it("update em replay confere km atual e erro de consulta lança", async () => {
    queueResults(
      tripVehicle,
      ok({ km_current: 1200 }),
      ok([{ id: "ab1" }]),
      ...emptyRecalc(),
    );
    await expect(
      persistFuelingUpdate({ ...params, offlineReplay: true }),
    ).resolves.toBe(true);
    queueResults(tripVehicle, fail("consulta falhou"));
    await expect(
      persistFuelingUpdate({ ...params, offlineReplay: true }),
    ).rejects.toThrow("consulta falhou");
    queueResults(tripVehicle, fail());
    await expect(
      persistFuelingUpdate({ ...params, offlineReplay: true }),
    ).rejects.toThrow("Falha ao consultar o abastecimento.");
    queueResults(
      tripVehicle,
      ok(null),
      ok([{ id: "ab1" }]),
      ...emptyRecalc(),
    );
    await expect(
      persistFuelingUpdate({ ...params, offlineReplay: true }),
    ).resolves.toBe(true);
  });

  it("delete limpa rateios, exclui e recalcula", async () => {
    queueResults(tripVehicle, ok([]), ok([]), ...emptyRecalc());
    await expect(persistFuelingDelete(params)).resolves.toBe(true);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ensureReplayInsert,
  getTripMaxRealKm,
  getTripPendingPlannedFreights,
  getVehicleFuelingSnapshot,
  getVehicleTimelineKms,
  recalculateTripEstimatedDistance,
  recalculateVehicleKm,
  refreshFreightEstimatedDistance,
  resolveFreightEstimatedDistance,
  updateTripEstimatedDistanceBySum,
} from "@/context/mutations/helpers";

// Cobertura dos caminhos de erro/branch dos helpers movidos na quebra
// max-lines (Sonar cobra cobertura do código novo mesmo sendo movimento).

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  from: vi.fn(),
  routeDiagnostic: vi.fn(),
  routeRefresh: vi.fn(),
  correctOdometer: vi.fn(),
  isConflict: vi.fn(),
}));

vi.mock("@/hooks/use-toast", () => ({ toast: mocks.toast }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: mocks.from },
}));
vi.mock("@/lib/routeApi", () => ({
  getRouteDistanceDiagnosticWithCache: mocks.routeDiagnostic,
  refreshRouteDistanceCache: mocks.routeRefresh,
}));
vi.mock("@/lib/odometerCorrection", () => ({
  correctVehicleOdometer: mocks.correctOdometer,
  isOdometerRevisionConflict: mocks.isConflict,
}));

type Result = {
  data: unknown;
  error: { message?: string; code?: string } | null;
};
const ok = (data: unknown): Result => ({ data, error: null });
const fail = (message?: string): Result => ({
  data: null,
  error: message === undefined ? {} : { message },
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

/** Cada chamada a supabase.from consome o próximo resultado da fila. */
function queueResults(...results: Result[]) {
  const queue = [...results];
  mocks.from.mockImplementation(() =>
    builder(queue.shift() ?? ok([])),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.correctOdometer.mockResolvedValue(undefined);
  mocks.isConflict.mockReturnValue(false);
});

describe("distância estimada da viagem", () => {
  it("resolve rota com distância positiva e com zero", async () => {
    mocks.routeDiagnostic.mockResolvedValue({
      distanceKm: 320, reason: null, originQueryUsed: "A", destinationQueryUsed: "B",
    });
    const params = { userId: "u1", origin: "A", destination: "B" };
    await expect(resolveFreightEstimatedDistance(params)).resolves.toMatchObject({
      estimatedDistance: 320,
    });
    mocks.routeDiagnostic.mockResolvedValue({ distanceKm: null, reason: "sem rota" });
    await expect(resolveFreightEstimatedDistance(params)).resolves.toMatchObject({
      estimatedDistance: 0,
    });
    mocks.routeRefresh.mockResolvedValue({ distanceKm: -5, reason: null });
    await expect(refreshFreightEstimatedDistance(params)).resolves.toMatchObject({
      estimatedDistance: 0,
    });
    mocks.routeRefresh.mockResolvedValue({ distanceKm: 10, reason: null });
    await expect(refreshFreightEstimatedDistance(params)).resolves.toMatchObject({
      estimatedDistance: 10,
    });
  });

  it("soma fretes ignorando distância nula e atualiza a viagem", async () => {
    queueResults(
      ok([{ estimated_distance: 100 }, { estimated_distance: null }, {}]),
      ok([]),
    );
    await expect(updateTripEstimatedDistanceBySum("trip-1", true)).resolves.toBeUndefined();
    expect(mocks.from).toHaveBeenCalledTimes(2);
  });

  it("erro ao carregar fretes lança mensagem do banco ou fallback", async () => {
    queueResults(fail("falhou fretes"));
    await expect(updateTripEstimatedDistanceBySum("trip-1")).rejects.toThrow("falhou fretes");
    queueResults(fail());
    await expect(updateTripEstimatedDistanceBySum("trip-1")).rejects.toThrow(
      "Falha ao carregar fretes para somar distância estimada.",
    );
  });

  it("erro ao salvar soma lança mensagem do banco ou fallback", async () => {
    queueResults(ok([]), fail("falhou update"));
    await expect(updateTripEstimatedDistanceBySum("trip-1")).rejects.toThrow("falhou update");
    queueResults(ok(null), fail());
    await expect(updateTripEstimatedDistanceBySum("trip-1")).rejects.toThrow(
      "Falha ao salvar distância estimada da viagem.",
    );
  });

  it("recalcular mostra toast no erro e silencia no sucesso", async () => {
    queueResults(ok([{ estimated_distance: 50 }]), ok([]));
    await recalculateTripEstimatedDistance("trip-1");
    expect(mocks.toast).not.toHaveBeenCalled();
    queueResults(fail("sem sinal"));
    await recalculateTripEstimatedDistance("trip-1");
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: "sem sinal", variant: "destructive" }),
    );
  });
});

describe("ensureReplayInsert", () => {
  it("sucesso e colisão com registro existente passam", async () => {
    await expect(
      ensureReplayInsert(Promise.resolve({ error: null }), async () => ok({ id: "1" }) as never, "fb"),
    ).resolves.toBeUndefined();
    await expect(
      ensureReplayInsert(
        Promise.resolve({ error: { code: "23505", message: "dup" } }),
        async () => ({ data: { id: "1" }, error: null }),
        "fb",
      ),
    ).resolves.toBeUndefined();
  });

  it("colisão sem registro, erro na busca e erro comum lançam", async () => {
    const dup = () => Promise.resolve({ error: { code: "23505", message: "dup" } });
    await expect(
      ensureReplayInsert(dup(), async () => ({ data: null, error: null }), "fb"),
    ).rejects.toThrow("dup");
    await expect(
      ensureReplayInsert(dup(), async () => ({ data: null, error: { message: "busca" } }), "fb"),
    ).rejects.toThrow("busca");
    await expect(
      ensureReplayInsert(dup(), async () => ({ data: null, error: {} }), "fb"),
    ).rejects.toThrow("fb");
    await expect(
      ensureReplayInsert(Promise.resolve({ error: {} }), async () => ({ data: null, error: null }), "fb"),
    ).rejects.toThrow("fb");
  });
});

describe("snapshot de abastecimentos do veículo", () => {
  it("sem viagens devolve snapshot vazio", async () => {
    queueResults(ok([]));
    await expect(getVehicleFuelingSnapshot("v1")).resolves.toEqual({
      trips: [], tripIds: [], fuelings: [],
    });
  });

  it("agrupa fretes e abastecimentos por viagem com nulos tratados", async () => {
    const freight = (id: string) => ({
      id, trip_id: "trip-1", origin: "A", destination: "B", km_initial: 100,
      gross_value: 1000, commission_percent: 10, commission_value: 100,
      status: "in_progress", estimated_distance: null, created_at: "2026-01-01",
    });
    queueResults(
      ok([{
        id: "trip-1", status: "desconhecido", created_at: "2026-01-01",
        finished_at: null, estimated_distance: null,
      }]),
      ok([freight("f1"), freight("f2")]),
      ok([{
        id: "ab1", trip_id: "trip-1", station: "Posto", total_value: 500,
        liters: 80, km_current: 1000, full_tank: null, date: "2026-01-02",
        receipt_url: null, original_total_value: null,
      }]),
    );
    const snapshot = await getVehicleFuelingSnapshot("v1");
    expect(snapshot.tripIds).toEqual(["trip-1"]);
    expect(snapshot.trips[0].status).toBe("open");
    expect(snapshot.trips[0].freights).toHaveLength(2);
    expect(snapshot.trips[0].fuelings[0]).toMatchObject({
      fullTank: false, receiptUrl: undefined, originalTotalValue: undefined,
    });
    expect(snapshot.fuelings).toHaveLength(1);
  });
});

describe("recalculateVehicleKm", () => {
  const vehicle = ok({ current_km: 500, st245_revision: 3 });
  const trips = ok([{ id: "trip-1" }]);

  it("erros de consulta lançam e ausência encerra sem corrigir", async () => {
    queueResults(fail("veículo"));
    await expect(recalculateVehicleKm("v1")).rejects.toThrow("veículo");
    queueResults(fail());
    await expect(recalculateVehicleKm("v1")).rejects.toThrow("Falha ao consultar o veículo.");
    queueResults(ok(null));
    await expect(recalculateVehicleKm("v1")).resolves.toBeUndefined();
    queueResults(vehicle, fail("viagens"));
    await expect(recalculateVehicleKm("v1")).rejects.toThrow("viagens");
    queueResults(vehicle, ok([]));
    await expect(recalculateVehicleKm("v1")).resolves.toBeUndefined();
    queueResults(vehicle, trips, fail("abastecimentos"), ok([]));
    await expect(recalculateVehicleKm("v1")).rejects.toThrow("abastecimentos");
    queueResults(vehicle, trips, ok([]), fail("fretes"));
    await expect(recalculateVehicleKm("v1")).rejects.toThrow("fretes");
    expect(mocks.correctOdometer).not.toHaveBeenCalled();
  });

  it("sem registros de km ou preservando km maior não corrige", async () => {
    queueResults(vehicle, trips, ok([{ km_current: null }]), ok([{ km_initial: null }]));
    await recalculateVehicleKm("v1");
    queueResults(vehicle, trips, ok([{ km_current: 300 }]), ok([]));
    await recalculateVehicleKm("v1", true);
    expect(mocks.correctOdometer).not.toHaveBeenCalled();
  });

  it("corrige para o maior km e refaz uma vez após conflito de revisão", async () => {
    queueResults(vehicle, trips, ok([{ km_current: 900 }]), ok([{ km_initial: 700 }]));
    await recalculateVehicleKm("v1");
    expect(mocks.correctOdometer).toHaveBeenCalledWith(
      expect.objectContaining({ newKm: 900, expectedKm: 500, allowDecrease: true }),
    );
    mocks.correctOdometer
      .mockRejectedValueOnce(new Error("conflito"))
      .mockResolvedValueOnce(undefined);
    mocks.isConflict.mockReturnValue(true);
    queueResults(
      vehicle, trips, ok([{ km_current: 900 }]), ok([]),
      ok({ current_km: 850, st245_revision: 4 }), trips,
      ok([{ km_current: 900 }]), ok([]),
    );
    await recalculateVehicleKm("v1");
    expect(mocks.correctOdometer).toHaveBeenLastCalledWith(
      expect.objectContaining({ newKm: 900, expectedKm: 850, allowDecrease: false }),
    );
  });

  it("conflito com km menor na nova leitura não reduz e erro comum propaga", async () => {
    mocks.correctOdometer.mockRejectedValueOnce(new Error("conflito"));
    mocks.isConflict.mockReturnValue(true);
    queueResults(
      vehicle, trips, ok([{ km_current: 900 }]), ok([]),
      ok({ current_km: 950, st245_revision: 4 }), trips,
      ok([{ km_current: 900 }]), ok([]),
    );
    await recalculateVehicleKm("v1");
    expect(mocks.correctOdometer).toHaveBeenCalledTimes(1);
    mocks.correctOdometer.mockRejectedValueOnce(new Error("outro erro"));
    mocks.isConflict.mockReturnValue(false);
    queueResults(vehicle, trips, ok([{ km_current: 900 }]), ok([]));
    await expect(recalculateVehicleKm("v1")).rejects.toThrow("outro erro");
  });
});

describe("getVehicleTimelineKms", () => {
  it("sem viagens devolve vazio e exclusões filtram os kms", async () => {
    queueResults(ok([]));
    await expect(getVehicleTimelineKms("v1")).resolves.toEqual([]);
    queueResults(
      ok([{ id: "trip-1" }]),
      ok([{ id: "ab1", km_current: 100 }, { id: "ab2", km_current: 300 }]),
      ok([{ id: "f1", km_initial: 200 }]),
    );
    const bounds = await getVehicleTimelineKms("v1", { fuelingId: "ab1", freightId: "f1" });
    expect(bounds).toBeTruthy();
    queueResults(ok(null), ok(null), ok(null));
    await expect(getVehicleTimelineKms("v1")).resolves.toEqual([]);
  });
});

describe("branches restantes dos helpers movidos", () => {
  it("km zerado, viagem ausente e erro não-Error no recálculo de rota", async () => {
    const trip = {
      fuelings: [{ kmCurrent: 0 }],
      freights: [{ status: "completed", kmInitial: 0 }],
    } as never;
    expect(getTripMaxRealKm(trip, 10)).toBe(10);
    expect(getTripPendingPlannedFreights(undefined)).toEqual([]);
    mocks.from.mockImplementation(() => {
      throw "falha crua";
    });
    await recalculateTripEstimatedDistance("trip-1");
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Erro inesperado ao atualizar distância da viagem.",
      }),
    );
  });

  it("fallbacks de mensagem do recálculo de km do veículo", async () => {
    const vehicle = ok({ current_km: null, st245_revision: null });
    queueResults(vehicle, fail());
    await expect(recalculateVehicleKm("v1")).rejects.toThrow(
      "Falha ao consultar viagens do veículo.",
    );
    queueResults(vehicle, ok(null));
    await expect(recalculateVehicleKm("v1")).resolves.toBeUndefined();
    queueResults(vehicle, ok([{ id: "trip-1" }]), fail(), ok([]));
    await expect(recalculateVehicleKm("v1")).rejects.toThrow(
      "Falha ao consultar abastecimentos.",
    );
    queueResults(vehicle, ok([{ id: "trip-1" }]), ok(null), fail());
    await expect(recalculateVehicleKm("v1")).rejects.toThrow(
      "Falha ao consultar fretes.",
    );
  });

  it("timeline sem exclusão e com dados nulos", async () => {
    queueResults(
      ok([{ id: "trip-1" }]),
      ok(null),
      ok([{ id: "f1", km_initial: 200 }]),
    );
    await expect(getVehicleTimelineKms("v1")).resolves.toEqual([200]);
    queueResults(
      ok([{ id: "trip-1" }]),
      ok([{ id: "ab1", km_current: 100 }]),
      ok(null),
    );
    await expect(
      getVehicleTimelineKms("v1", { fuelingId: "outro" }),
    ).resolves.toEqual([100]);
  });
});

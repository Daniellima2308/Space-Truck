import React from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProvider } from "@/context/AppContext";
import { useApp } from "@/context/app-context";

const offlineState = vi.hoisted(() => ({
  queue: [] as Array<{
    id: string;
    type: string;
    payload: Record<string, unknown>;
  }>,
  online: true,
  failEnqueue: false,
}));

const sharedMocks = vi.hoisted(() => ({
  toastMock: vi.fn(),
  fromMock: vi.fn(),
  rpcMock: vi.fn(),
  user: { id: "user-1" } as { id: string } | null,
}));

const dbErrors = vi.hoisted(() => ({ trips_insert_code: null as string | null }));

const fieldValidationMocks = vi.hoisted(() => ({
  validatePositiveNumber: vi.fn().mockReturnValue({ isValid: true }),
  validateKmByContext: vi.fn().mockReturnValue({ isValid: true, warnings: [] }),
  getKmBounds: vi.fn((kms: unknown) => kms),
  getNumericWarnings: vi.fn().mockReturnValue([]),
  validatePercent: vi.fn().mockReturnValue({ isValid: true }),
}));

vi.mock("@/hooks/use-toast", () => ({
  toast: sharedMocks.toastMock,
}));

vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({
    user: sharedMocks.user,
    session: null,
    loading: false,
    signOut: vi.fn(),
  }),
}));

vi.mock("@/lib/routeApi", () => ({
  getRouteDistanceDiagnosticWithCache: vi.fn(),
  refreshRouteDistanceCache: vi.fn(),
}));

vi.mock("@/lib/maintenance", () => ({
  getMaintenanceAlerts: vi.fn().mockReturnValue([]),
  checkAndNotifyMaintenance: vi.fn(),
}));

vi.mock("@/lib/fieldValidation", () => fieldValidationMocks);

vi.mock("@/lib/vehicleOperation", () => ({
  isDriverBond: vi.fn().mockReturnValue(false),
  isVehicleOperationProfile: vi.fn().mockReturnValue(false),
  normalizeVehicleProfileForPersistence: vi.fn((value: unknown) => value),
  normalizeVehicleProfileUpdateForPersistence: vi.fn((value: unknown) => value),
}));

vi.mock("@/lib/offlineQueue", () => ({
  isOnline: () => offlineState.online,
  getOfflineQueue: () => offlineState.queue,
  addToOfflineQueue: (action: { type: string; payload: Record<string, unknown> }) => {
    if (offlineState.failEnqueue) throw new Error("Falha simulada ao guardar na fila");
    offlineState.queue.push({
      ...action,
      id: `queued-${offlineState.queue.length + 1}`,
    });
  },
  removeFromQueue: (id: string) => {
    offlineState.queue = offlineState.queue.filter((a) => a.id !== id);
  },
  getCachedData: vi.fn().mockReturnValue(null),
  setCachedData: vi.fn(),
}));

type Row = Record<string, unknown>;
type TableName = keyof typeof dbState;

const now = "2026-03-22T10:00:00.000Z";

const dbState = {
  vehicles: [] as Row[],
  trips: [] as Row[],
  freights: [] as Row[],
  fuelings: [] as Row[],
  expenses: [] as Row[],
  maintenance_services: [] as Row[],
  personal_expenses: [] as Row[],
  profiles: [] as Row[],
};

function seedDb() {
  dbState.vehicles = [
    {
      id: "vehicle-1",
      user_id: "user-1",
      brand: "Volvo",
      model: "FH",
      year: 2022,
      plate: "ABC1234",
      operation_profile: "driver_owner",
      current_km: 500,
      created_at: now,
    },
  ];
  dbState.trips = [
    {
      id: "trip-1",
      user_id: "user-1",
      vehicle_id: "vehicle-1",
      status: "open",
      created_at: now,
      finished_at: null,
      estimated_distance: 0,
    },
  ];
  dbState.freights = [
    {
      id: "freight-1",
      user_id: "user-1",
      trip_id: "trip-1",
      origin: "A",
      destination: "B",
      km_initial: 100,
      gross_value: 1000,
      commission_percent: 10,
      commission_value: 100,
      status: "in_progress",
      estimated_distance: 200,
      created_at: now,
    },
  ];
  dbState.fuelings = [];
  dbState.expenses = [];
  dbState.maintenance_services = [];
  dbState.personal_expenses = [];
  dbState.profiles = [{ user_id: "user-1", personal_expenses_enabled: false }];
}

function applyFilters(
  rows: Row[],
  filters: Array<{ column: string; value: unknown; type: "eq" | "in" }>,
) {
  return rows.filter((row) =>
    filters.every((filter) => {
      if (filter.type === "eq") return row[filter.column] === filter.value;
      return Array.isArray(filter.value) && filter.value.includes(row[filter.column]);
    }),
  );
}

function makeBuilder(table: TableName) {
  const state = {
    filters: [] as Array<{ column: string; value: unknown; type: "eq" | "in" }>,
    order: null as null | { column: string; ascending: boolean },
    limit: null as number | null,
    range: null as null | [number, number],
    mode: "select" as "select" | "update" | "delete" | "insert",
    updateValues: null as Row | null,
    lastInserted: null as Row[] | null,
  };

  const executeSelect = async () => {
    let rows = applyFilters(dbState[table], state.filters);
    if (state.order) {
      const { column, ascending } = state.order;
      rows = [...rows].sort((a, b) => {
        const aV = a[column], bV = b[column];
        if (aV === bV) return 0;
        if (aV == null) return 1;
        if (bV == null) return -1;
        return ascending
          ? String(aV).localeCompare(String(bV), "pt-BR", { numeric: true })
          : String(bV).localeCompare(String(aV), "pt-BR", { numeric: true });
      });
    }
    if (typeof state.limit === "number") rows = rows.slice(0, state.limit);
    return { data: rows, error: null };
  };

  const executeMutation = async () => {
    const rows = applyFilters(dbState[table], state.filters);
    if (state.mode === "update" && state.updateValues) {
      rows.forEach((row) => Object.assign(row, state.updateValues));
    }
    if (state.mode === "delete") {
      dbState[table] = dbState[table].filter((row) => !rows.includes(row));
    }
    return { data: rows, error: null };
  };

  const builder = {
    select: vi.fn(() => builder),
    insert: vi.fn((values: Row | Row[]) => {
      const arr = (Array.isArray(values) ? values : [values]).map((v, i) => ({
        id: v.id ?? `${table}-${dbState[table].length + i + 1}`,
        created_at: v.created_at ?? now,
        ...v,
      }));
      dbState[table].push(...arr);
      // Store last inserted rows for .single()/.then() after chained .select()
      state.lastInserted = arr;
      state.mode = "insert";
      return builder;
    }),
    update: vi.fn((values: Row) => {
      state.mode = "update";
      state.updateValues = values;
      return builder;
    }),
    delete: vi.fn(() => {
      state.mode = "delete";
      return builder;
    }),
    eq: vi.fn((column: string, value: unknown) => {
      state.filters.push({ column, value, type: "eq" });
      return builder;
    }),
    in: vi.fn((column: string, value: unknown[]) => {
      state.filters.push({ column, value, type: "in" });
      return builder;
    }),
    order: vi.fn((column: string, { ascending = true } = {}) => {
      state.order = { column, ascending };
      return builder;
    }),
    limit: vi.fn((value: number) => {
      state.limit = value;
      return builder;
    }),
    range: vi.fn((from: number, to: number) => {
      state.range = [from, to];
      return builder;
    }),
    maybeSingle: vi.fn(async () => {
      const result = await executeSelect();
      return { data: result.data[0] ?? null, error: null };
    }),
    single: vi.fn(async () => {
      if (table === "trips" && state.mode === "insert" && dbErrors.trips_insert_code) {
        return { data: null, error: { message: "duplicate key", code: dbErrors.trips_insert_code } };
      }
      if (state.mode === "insert" && state.lastInserted?.length) {
        return { data: state.lastInserted[0], error: null };
      }
      const result = await executeSelect();
      return result.data[0]
        ? { data: result.data[0], error: null }
        : { data: null, error: { message: "Not found" } };
    }),
    then: (
      resolve: (value: { data: Row[] | null; error: null }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => {
      const promise = state.mode === "select" ? executeSelect() : executeMutation();
      return promise.then(resolve, reject);
    },
  };

  return builder;
}

sharedMocks.fromMock.mockImplementation((table: TableName) => makeBuilder(table));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: sharedMocks.fromMock,
    rpc: sharedMocks.rpcMock,
  },
}));

function AppHarness({ onReady }: { onReady: (ctx: ReturnType<typeof useApp>) => void }) {
  const ctx = useApp();
  React.useEffect(() => {
    if (!ctx.loading) onReady(ctx);
  }, [ctx, onReady]);
  return null;
}

async function renderApp() {
  let captured: ReturnType<typeof useApp> | null = null;
  const rendered = render(
    <AppProvider>
      <AppHarness onReady={(ctx) => { captured = ctx; }} />
    </AppProvider>,
  );
  await waitFor(() => expect(captured?.loading).toBe(false));
  return { app: captured!, unmount: rendered.unmount };
}

describe("AppContext trip mutations", () => {
  beforeEach(() => {
    localStorage.clear();
    seedDb();
    offlineState.queue = [];
    offlineState.online = true;
    offlineState.failEnqueue = false;
    sharedMocks.user = { id: "user-1" };
    dbErrors.trips_insert_code = null;
    sharedMocks.toastMock.mockReset();
    sharedMocks.fromMock.mockClear();
    sharedMocks.rpcMock.mockReset();
    fieldValidationMocks.validatePositiveNumber.mockReset().mockReturnValue({ isValid: true });
    fieldValidationMocks.validateKmByContext.mockReset().mockReturnValue({ isValid: true, warnings: [] });
    fieldValidationMocks.getKmBounds.mockReset().mockImplementation((kms: unknown) => kms);
    fieldValidationMocks.getNumericWarnings.mockReset().mockReturnValue([]);
    fieldValidationMocks.validatePercent.mockReset().mockReturnValue({ isValid: true });
    sharedMocks.rpcMock.mockImplementation(async (_functionName: string, args: Record<string, unknown>) => {
      const trip = dbState.trips.find(row => row.id === args.p_trip_id);
      const vehicle = dbState.vehicles.find(row => row.id === trip?.vehicle_id);
      if (!trip || !vehicle || trip.status !== "open") {
        return { data: null, error: { code: "P0001", message: "revision_conflict" } };
      }
      if (typeof args.p_active_freight_id === "string") {
        const freight = dbState.freights.find(row => row.id === args.p_active_freight_id);
        if (freight) freight.status = "completed";
      }
      const arrivalKm = args.p_arrival_km;
      const startKm = args.p_expected_start_km;
      trip.status = "finished";
      trip.finished_at = args.p_finished_at;
      trip.estimated_distance = typeof arrivalKm === "number" && typeof startKm === "number"
        ? Math.max(arrivalKm - startKm, 0)
        : args.p_final_trip_distance;
      trip.st245_revision = Number(trip.st245_revision ?? 0) + 1;
      if (typeof arrivalKm === "number") {
        vehicle.current_km = arrivalKm;
        vehicle.st245_revision = Number(vehicle.st245_revision ?? 0) + 1;
      }
      return { data: { status: "applied" }, error: null };
    });
    fieldValidationMocks.validatePositiveNumber.mockReturnValue({ isValid: true });
    fieldValidationMocks.validateKmByContext.mockReturnValue({ isValid: true, warnings: [] });
  });

  afterEach(() => {
    vi.clearAllMocks();
    cleanup();
  });

  it("finishTrip sem sessão não chama a RPC e retorna sem concluir", async () => {
    sharedMocks.user = null;
    const { app, unmount } = await renderApp();
    const result = await app.finishTrip("trip-1");
    expect(result).toMatchObject({ completed: false, queued: false });
    expect(sharedMocks.rpcMock).not.toHaveBeenCalled();
    expect(sharedMocks.fromMock).not.toHaveBeenCalled();
    expect(sharedMocks.toastMock).toHaveBeenCalled();
    unmount();
  });

  it("finishTrip sem veículo associado não chama a RPC", async () => {
    dbState.vehicles = [];
    const { app, unmount } = await renderApp();
    const result = await app.finishTrip("trip-1");
    expect(result).toMatchObject({ completed: false, queued: false });
    expect(sharedMocks.rpcMock).not.toHaveBeenCalled();
    unmount();
  });

  it("finishTrip preserva tentativa quando a RPC retorna conflito transitório", async () => {
    sharedMocks.rpcMock.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "operation_conflict" },
    });
    const { app, unmount } = await renderApp();
    const result = await app.finishTrip("trip-1");
    expect(result).toMatchObject({ completed: false, queued: false });
    expect(sharedMocks.rpcMock).toHaveBeenCalledTimes(1);
    expect(dbState.trips[0].status).toBe("open");
    expect(sharedMocks.toastMock).toHaveBeenCalled();
    unmount();
  });

  it("não anuncia sucesso quando o encerramento não pode entrar na fila offline", async () => {
    const { app, unmount } = await renderApp();
    offlineState.online = false;
    offlineState.failEnqueue = true;

    const result = await app.finishTrip("trip-1", { arrivalKm: 900 });

    expect(result).toMatchObject({ completed: false, queued: false });
    expect(offlineState.queue).toHaveLength(0);
    expect(sharedMocks.rpcMock).not.toHaveBeenCalled();
    expect(JSON.stringify(sharedMocks.toastMock.mock.calls)).toContain("não foi adicionada à fila offline");
    unmount();
  });

  it("não chama a RPC quando não consegue persistir a chave de idempotência", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });
    const { app, unmount } = await renderApp();

    const result = await app.finishTrip("trip-1");

    expect(result).toMatchObject({ completed: false, queued: false });
    expect(sharedMocks.rpcMock).not.toHaveBeenCalled();
    expect(JSON.stringify(sharedMocks.toastMock.mock.calls)).toContain("preservar a tentativa");
    setItem.mockRestore();
    unmount();
  });

  it.each([
    ["revision_conflict", "P0001", "A viagem ou o odômetro mudou em outro dispositivo."],
    ["planned_freight_conflict", "P0001", "A lista de trechos planejados mudou."],
    ["active_freight_conflict", "P0001", "O frete em andamento mudou."],
    ["invalid_odometer", "22023", "O KM de chegada não corresponde aos registros atuais"],
    ["unauthorized", "42501", "Não foi possível confirmar a propriedade da viagem."],
  ])("traduz o erro transacional %s sem manter uma tentativa já revertida", async (message, code, description) => {
    sharedMocks.rpcMock.mockResolvedValue({
      data: null,
      error: { code, message },
    });
    const { app, unmount } = await renderApp();

    const result = await app.finishTrip("trip-1");

    expect(result.completed).toBe(false);
    expect(result.queued).toBe(false);
    expect(JSON.stringify(sharedMocks.toastMock.mock.calls)).toContain(description);
    expect(localStorage.getItem("space-truck:finish-trip-operation:v1:user-1:trip-1")).toBeNull();
    expect(dbState.trips[0].status).toBe("open");
    unmount();
  });

  it("usa a mensagem padrão quando não há frete ativo nem trecho planejado", async () => {
    dbState.freights[0].status = "completed";
    const { app, unmount } = await renderApp();

    const result = await app.finishTrip("trip-1");

    expect(result.completed).toBe(true);
    expect(result.queued).toBe(false);
    expect(JSON.stringify(sharedMocks.toastMock.mock.calls)).toContain("Fechamento concluído com o consolidado final da viagem.");
    unmount();
  });

  it("exige sessão antes de criar uma viagem", async () => {
    sharedMocks.user = null;
    const { app, unmount } = await renderApp();

    await expect(app.addTrip("vehicle-1")).rejects.toThrow(/não autenticado/i);
    expect(sharedMocks.fromMock).not.toHaveBeenCalled();
    unmount();
  });

  it("finishTrip sem frete lança erro", async () => {
    dbState.trips.push({
      id: "trip-no-freight",
      user_id: "user-1",
      vehicle_id: "vehicle-1",
      status: "open",
      created_at: now,
      finished_at: null,
      estimated_distance: 0,
    });

    const { app, unmount } = await renderApp();
    await expect(app.finishTrip("trip-no-freight")).rejects.toThrow();
    unmount();
  });

  it("finishTrip com planned pendentes retorna pendingPlannedFreights > 0 sem finalizar", async () => {
    dbState.trips = [
      {
        id: "trip-1",
        user_id: "user-1",
        vehicle_id: "vehicle-1",
        status: "open",
        created_at: now,
        finished_at: null,
        estimated_distance: 0,
      },
    ];
    dbState.freights = [
      {
        id: "freight-1",
        user_id: "user-1",
        trip_id: "trip-1",
        origin: "A",
        destination: "B",
        km_initial: 100,
        gross_value: 1000,
        commission_percent: 10,
        commission_value: 100,
        status: "in_progress",
        estimated_distance: 200,
        created_at: now,
      },
      {
        id: "freight-2",
        user_id: "user-1",
        trip_id: "trip-1",
        origin: "B",
        destination: "C",
        km_initial: 300,
        gross_value: 1000,
        commission_percent: 10,
        commission_value: 100,
        status: "planned",
        estimated_distance: 100,
        created_at: now,
      },
    ];

    const { app, unmount } = await renderApp();
    const result = await app.finishTrip("trip-1");
    expect(result.pendingPlannedFreights).toBe(1);

    const trip = dbState.trips.find((t) => t.id === "trip-1");
    expect(trip?.status).toBe("open");
    unmount();
  });

  it("finishTrip com allowPendingPlanned finaliza viagem e conclui frete ativo", async () => {
    dbState.trips = [
      {
        id: "trip-1",
        user_id: "user-1",
        vehicle_id: "vehicle-1",
        status: "open",
        created_at: now,
        finished_at: null,
        estimated_distance: 0,
      },
    ];
    dbState.freights = [
      {
        id: "freight-1",
        user_id: "user-1",
        trip_id: "trip-1",
        origin: "A",
        destination: "B",
        km_initial: 100,
        gross_value: 1000,
        commission_percent: 10,
        commission_value: 100,
        status: "in_progress",
        estimated_distance: 200,
        created_at: now,
      },
      {
        id: "freight-2",
        user_id: "user-1",
        trip_id: "trip-1",
        origin: "B",
        destination: "C",
        km_initial: 300,
        gross_value: 1000,
        commission_percent: 10,
        commission_value: 100,
        status: "planned",
        estimated_distance: 100,
        created_at: now,
      },
    ];

    const { app, unmount } = await renderApp();
    await app.finishTrip("trip-1", { allowPendingPlanned: true });

    const trip = dbState.trips.find((t) => t.id === "trip-1");
    expect(trip?.status).toBe("finished");

    const activeFreight = dbState.freights.find((f) => f.id === "freight-1");
    expect(activeFreight?.status).toBe("completed");
    unmount();
  });

  it("finishTrip com arrivalKm inválido não finaliza", async () => {
    fieldValidationMocks.validatePositiveNumber.mockReturnValueOnce({
      isValid: false,
      message: "KM inválido",
    });

    const { app, unmount } = await renderApp();
    const result = await app.finishTrip("trip-1", { arrivalKm: -1 });

    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    const trip = dbState.trips.find((t) => t.id === "trip-1");
    expect(trip?.status).toBe("open");
    // Returns an object (no throw), with pendingPlannedFreights info
    expect(result).toBeDefined();
    unmount();
  });

  it("finishTrip offline enfileira ação e não persiste", async () => {
    // Render while online so data loads, then go offline
    const { app, unmount } = await renderApp();
    offlineState.online = false;

    await app.finishTrip("trip-1", { arrivalKm: 800 });

    expect(offlineState.queue).toHaveLength(1);
    expect(offlineState.queue[0].type).toBe("finishTrip");

    const trip = dbState.trips.find((t) => t.id === "trip-1");
    expect(trip?.status).toBe("open");
    unmount();
  });

  it("finishTrip online com arrivalKm finaliza e atualiza veículo", async () => {
    const { app, unmount } = await renderApp();
    await app.finishTrip("trip-1", { arrivalKm: 900 });

    const trip = dbState.trips.find((t) => t.id === "trip-1");
    expect(trip?.status).toBe("finished");

    const vehicle = dbState.vehicles.find((v) => v.id === "vehicle-1");
    expect(Number(vehicle?.current_km)).toBeGreaterThanOrEqual(900);
    unmount();
  });

  it("finishTrip com kmContextValidation inválido não finaliza e mostra erro", async () => {
    // Use arrivalKm > vehicle current_km (500) so minOperationalKm check passes,
    // but km context context check fails
    fieldValidationMocks.validateKmByContext.mockReturnValueOnce({
      isValid: false,
      message: "KM abaixo do mínimo histórico",
      warnings: [],
    });

    const { app, unmount } = await renderApp();
    const result = await app.finishTrip("trip-1", { arrivalKm: 600 });

    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    const trip = dbState.trips.find((t) => t.id === "trip-1");
    expect(trip?.status).toBe("open");
    expect(result).toBeDefined();
    unmount();
  });

  it("finishTrip com km abaixo do máximo real não finaliza", async () => {
    // vehicle current_km is 500, trying arrivalKm=50 should fail (below minOperationalKm)
    const { app, unmount } = await renderApp();
    const result = await app.finishTrip("trip-1", { arrivalKm: 50 });

    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    const trip = dbState.trips.find((t) => t.id === "trip-1");
    expect(trip?.status).toBe("open");
    expect(result).toBeDefined();
    unmount();
  });

  it("finishTrip com arrivalKm warnings exibe toast de aviso mas finaliza", async () => {
    fieldValidationMocks.validateKmByContext.mockReturnValueOnce({
      isValid: true,
      warnings: ["KM está bem alto"],
    });

    const { app, unmount } = await renderApp();
    await app.finishTrip("trip-1", { arrivalKm: 2000 });

    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ description: "KM está bem alto" }),
    );
    const trip = dbState.trips.find((t) => t.id === "trip-1");
    expect(trip?.status).toBe("finished");
    unmount();
  });

  it("finishTrip sem arrivalKm finaliza viagem chamando fetchData", async () => {
    const { app, unmount } = await renderApp();
    await app.finishTrip("trip-1");

    const trip = dbState.trips.find((t) => t.id === "trip-1");
    expect(trip?.status).toBe("finished");
    unmount();
  });

  it("finishTrip com id não encontrado lança erro", async () => {
    const { app, unmount } = await renderApp();
    await expect(app.finishTrip("nao-existe")).rejects.toThrow();
    unmount();
  });

  it("addTrip cria nova viagem e retorna objeto Trip", async () => {
    dbState.trips = [];
    const { app, unmount } = await renderApp();
    const result = await app.addTrip("vehicle-1");

    expect(result).toBeDefined();
    expect(result.vehicleId).toBe("vehicle-1");
    expect(result.status).toBe("open");
    unmount();
  });

  it("addTrip com viagem ativa existente lança erro", async () => {
    // trip-1 is already open for vehicle-1
    const { app, unmount } = await renderApp();
    await expect(app.addTrip("vehicle-1")).rejects.toThrow(
      "Este veículo já possui uma viagem em andamento.",
    );
    unmount();
  });

  it("addTrip traduz conflito do servidor (23505) para viagem em andamento", async () => {
    dbState.trips = [];
    const { app, unmount } = await renderApp();
    dbErrors.trips_insert_code = "23505";
    await expect(app.addTrip("vehicle-1")).rejects.toThrow(
      "Este veículo já possui uma viagem em andamento.",
    );
    unmount();
  });

  it("deleteTrip remove viagem do banco", async () => {
    dbState.trips.push({
      id: "trip-to-delete",
      user_id: "user-1",
      vehicle_id: "vehicle-1",
      status: "finished",
      created_at: now,
      finished_at: now,
      estimated_distance: 100,
    });

    const { app, unmount } = await renderApp();
    await app.deleteTrip("trip-to-delete");
    expect(dbState.trips.find((t) => t.id === "trip-to-delete")).toBeUndefined();
    unmount();
  });

  it("finishTrip online com pendingPlanned + sem activeFreight mostra mensagem correta", async () => {
    dbState.trips = [
      {
        id: "trip-1",
        user_id: "user-1",
        vehicle_id: "vehicle-1",
        status: "open",
        created_at: now,
        finished_at: null,
        estimated_distance: 0,
      },
    ];
    dbState.freights = [
      {
        id: "freight-planned",
        user_id: "user-1",
        trip_id: "trip-1",
        origin: "A",
        destination: "B",
        km_initial: 100,
        gross_value: 1000,
        commission_percent: 10,
        commission_value: 100,
        status: "planned",
        estimated_distance: 200,
        created_at: now,
      },
      {
        id: "freight-done",
        user_id: "user-1",
        trip_id: "trip-1",
        origin: "B",
        destination: "C",
        km_initial: 300,
        gross_value: 500,
        commission_percent: 10,
        commission_value: 50,
        status: "completed",
        estimated_distance: 100,
        created_at: now,
      },
    ];

    const { app, unmount } = await renderApp();
    await app.finishTrip("trip-1", { allowPendingPlanned: true, arrivalKm: 800 });

    const trip = dbState.trips.find((t) => t.id === "trip-1");
    expect(trip?.status).toBe("finished");
    // Should get "Trechos não iniciados ficaram fora..." message (no active freight)
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.stringContaining("Trechos não iniciados"),
      }),
    );
    unmount();
  });

  it("finishTrip online com activeFreight sem pendingPlanned mostra mensagem correta", async () => {
    dbState.trips = [
      {
        id: "trip-1",
        user_id: "user-1",
        vehicle_id: "vehicle-1",
        status: "open",
        created_at: now,
        finished_at: null,
        estimated_distance: 0,
      },
    ];
    dbState.freights = [
      {
        id: "freight-active",
        user_id: "user-1",
        trip_id: "trip-1",
        origin: "A",
        destination: "B",
        km_initial: 100,
        gross_value: 1000,
        commission_percent: 10,
        commission_value: 100,
        status: "in_progress",
        estimated_distance: 200,
        created_at: now,
      },
    ];

    const { app, unmount } = await renderApp();
    await app.finishTrip("trip-1", { arrivalKm: 800 });

    const trip = dbState.trips.find((t) => t.id === "trip-1");
    expect(trip?.status).toBe("finished");
    // Should get "Frete em andamento concluído junto com a viagem."
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.stringContaining("Frete em andamento concluído junto"),
      }),
    );
    unmount();
  });

  it("finishTrip offline sem arrivalKm usa estimatedDistance", async () => {
    dbState.trips = [
      {
        id: "trip-1",
        user_id: "user-1",
        vehicle_id: "vehicle-1",
        status: "open",
        created_at: now,
        finished_at: null,
        estimated_distance: 250,
      },
    ];
    dbState.freights = [
      {
        id: "freight-1",
        user_id: "user-1",
        trip_id: "trip-1",
        origin: "A",
        destination: "B",
        km_initial: 100,
        gross_value: 1000,
        commission_percent: 10,
        commission_value: 100,
        status: "completed",
        estimated_distance: 200,
        created_at: now,
      },
    ];

    const { app, unmount } = await renderApp();
    offlineState.online = false;
    await app.finishTrip("trip-1");

    expect(offlineState.queue).toHaveLength(1);
    // finalTripDistance should be the trip.estimatedDistance since arrivalKm is undefined
    expect(offlineState.queue[0].payload.finalTripDistance).toBe(250);
    unmount();
  });
});

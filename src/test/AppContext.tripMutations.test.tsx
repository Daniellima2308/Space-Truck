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
}));

const mutationFailure = vi.hoisted(() => ({ table: null as string | null }));

const sharedMocks = vi.hoisted(() => ({
  toastMock: vi.fn(),
  fromMock: vi.fn(),
}));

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
    user: { id: "user-1" },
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
    if (state.mode === "update" && mutationFailure.table === table) {
      return { data: [], error: { message: "internal SQL detail" } };
    }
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
    maybeSingle: vi.fn(async () => {
      const result = await executeSelect();
      return { data: result.data[0] ?? null, error: null };
    }),
    single: vi.fn(async () => {
      if (state.mode === "insert" && state.lastInserted?.length) {
        return { data: state.lastInserted[0], error: null };
      }
      const result = await executeSelect();
      return result.data[0]
        ? { data: result.data[0], error: null }
        : { data: null, error: { message: "Not found" } };
    }),
    then: (
      resolve: (value: { data: Row[] | null; error: null | { message: string } }) => unknown,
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
    seedDb();
    mutationFailure.table = null;
    offlineState.queue = [];
    offlineState.online = true;
    sharedMocks.toastMock.mockReset();
    sharedMocks.fromMock.mockClear();
    fieldValidationMocks.validatePositiveNumber.mockReturnValue({ isValid: true });
    fieldValidationMocks.validateKmByContext.mockReturnValue({ isValid: true, warnings: [] });
  });

  afterEach(() => {
    vi.clearAllMocks();
    cleanup();
  });

  it("finishTrip sem frete retorna validação", async () => {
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
    expect(await app.finishTrip("trip-no-freight")).toMatchObject({ blocked: true, validationMessage: expect.stringMatching(/pelo menos um frete/i) });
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
    expect(result.validationMessage).toMatch(/trechos não iniciados/i);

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
    expect(result.validationMessage).toMatch(/KM inválido/i);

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
    expect(result.validationMessage).toMatch(/não pode ficar abaixo/i);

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

  it("não encerra viagem nem anuncia sucesso se a atualização do frete falha", async () => {
    const { app, unmount } = await renderApp();
    mutationFailure.table = "freights";
    const result = await app.finishTrip("trip-1", { arrivalKm: 900 });
    expect(result.blocked).toBe(true);
    expect(dbState.trips[0].status).toBe("open");
    expect(dbState.freights[0].status).toBe("in_progress");
    expect(sharedMocks.toastMock.mock.calls.some(([value]) => value.title === "Viagem finalizada")).toBe(false);
    expect(JSON.stringify(sharedMocks.toastMock.mock.calls)).not.toContain("internal SQL detail");
    unmount();
  });

  it("não anuncia encerramento integral quando a viagem grava mas o odômetro falha", async () => {
    const { app, unmount } = await renderApp();
    mutationFailure.table = "vehicles";
    const result = await app.finishTrip("trip-1", { arrivalKm: 900 });
    expect(result).toEqual({ blocked: true, odometerUnconfirmed: true });
    expect(dbState.trips[0].status).toBe("finished");
    expect(dbState.vehicles[0].current_km).toBe(500);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(expect.objectContaining({
      title: "Viagem encerrada, KM não confirmado",
    }));
    expect(sharedMocks.toastMock.mock.calls.some(([value]) => value.title === "Viagem finalizada")).toBe(false);
    unmount();
  });


  it("não repete finalização de viagem já encerrada", async () => {
    dbState.trips[0].status = "finished";
    dbState.trips[0].finished_at = now;
    const { app, unmount } = await renderApp();
    expect(await app.finishTrip("trip-1", { arrivalKm: 900 })).toEqual({ blocked: true, alreadyFinished: true });
    expect(dbState.trips[0].finished_at).toBe(now);
    expect(dbState.freights[0].status).toBe("in_progress");
    expect(dbState.vehicles[0].current_km).toBe(500);
    unmount();
  });

  it("não anuncia sucesso se a viagem falha após a conclusão do frete", async () => {
    const { app, unmount } = await renderApp();
    mutationFailure.table = "trips";
    expect((await app.finishTrip("trip-1", { arrivalKm: 900 })).blocked).toBe(true);
    expect(dbState.trips[0].status).toBe("open");
    expect(dbState.freights[0].status).toBe("completed");
    expect(dbState.vehicles[0].current_km).toBe(500);
    expect(sharedMocks.toastMock.mock.calls.some(([value]) => value.title === "Viagem finalizada")).toBe(false);
    unmount();
  });

});

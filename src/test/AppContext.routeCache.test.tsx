import React from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProvider } from "@/context/AppContext";
import { useApp } from "@/context/app-context";
import { syncOfflineQueue } from "@/context/mutations/offlineSync";
import { getOfflineRecalculations, saveOfflineRecalculation } from "@/lib/offlineRecalculations";

const offlineState = vi.hoisted(() => ({
  queue: [] as Array<{
    id: string;
    type: string;
    createdAt?: string;
    payload: Record<string, unknown>;
  }>,
  online: true,
  failExpenseInsert: false,
  failOlderFreightEdit: false,
  failOlderExpenseEdit: false,
  failFuelingInsert: false,
  failFreightDelete: false,
  cancelAfterMutation: false,
  cancelled: false,
  failQueueRemovalId: null as string | null,
  expenseInsertAttempts: 0,
  failOdometerUpdate: false,
  failTripDistanceUpdate: false,
  odometerUpdateAttempts: 0,
}));

const sharedMocks = vi.hoisted(() => ({
  toastMock: vi.fn(),
  getRouteDistanceDiagnosticWithCacheMock: vi.fn(),
  refreshRouteDistanceCacheMock: vi.fn(),
  fromMock: vi.fn(),
  rpcMock: vi.fn(),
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
  getRouteDistanceDiagnosticWithCache:
    sharedMocks.getRouteDistanceDiagnosticWithCacheMock,
  refreshRouteDistanceCache: sharedMocks.refreshRouteDistanceCacheMock,
}));

vi.mock("@/lib/maintenance", () => ({
  getMaintenanceAlerts: vi.fn().mockReturnValue([]),
  checkAndNotifyMaintenance: vi.fn(),
}));

vi.mock("@/lib/fieldValidation", () => ({
  getKmBounds: vi.fn().mockReturnValue([]),
  getNumericWarnings: vi.fn().mockReturnValue([]),
  validateKmByContext: vi.fn().mockReturnValue({ isValid: true, warnings: [] }),
  validatePercent: vi.fn().mockReturnValue({ isValid: true }),
  validatePositiveNumber: vi.fn().mockReturnValue({ isValid: true }),
}));

vi.mock("@/lib/vehicleOperation", () => ({
  isDriverBond: vi.fn().mockReturnValue(false),
  isVehicleOperationProfile: vi.fn().mockReturnValue(false),
  normalizeVehicleProfileForPersistence: vi.fn((value) => value),
  normalizeVehicleProfileUpdateForPersistence: vi.fn((value) => value),
}));

vi.mock("@/lib/freightStatus", () => ({
  getFreightStatusForInsert: vi.fn().mockReturnValue("planned"),
  normalizeTripFreights: vi.fn((freights) => freights),
}));

vi.mock("@/lib/offlineQueue", () => ({
  isOnline: () => offlineState.online,
  getOfflineQueue: () => [...offlineState.queue],
  ensureOfflineRecordId: async (action: { id: string; payload: Record<string, unknown> }) => {
    const stored = offlineState.queue.find((entry) => entry.id === action.id);
    if (!stored) throw new Error("Inclusão não encontrada");
    stored.payload.id ??= crypto.randomUUID();
    return stored.payload.id;
  },
  ensureOfflinePromotionTarget: async (action: { id: string }, _userId: string, proposed: string | null) => {
    const stored = offlineState.queue.find((entry) => entry.id === action.id);
    if (!stored) throw new Error("Conclusão não encontrada");
    if (stored.payload.promotionTargetId === undefined) stored.payload.promotionTargetId = proposed;
    return stored.payload.promotionTargetId;
  },
  addToOfflineQueue: (action: {
    type: string;
    payload: Record<string, unknown>;
  }) => {
    offlineState.queue.push({
      ...action,
      id: `queued-${offlineState.queue.length + 1}`,
    });
  },
  removeFromQueue: (id: string) => {
    if (offlineState.failQueueRemovalId === id) throw new Error("Falha ao confirmar fila");
    offlineState.queue = offlineState.queue.filter(
      (action) => action.id !== id,
    );
  },
  getCachedData: vi.fn().mockReturnValue(null),
  setCachedData: vi.fn(),
}));

type Row = Record<string, unknown>;
type TableName = keyof typeof dbState;

const now = "2026-03-18T12:00:00.000Z";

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

const operations = {
  inserts: [] as Array<{ table: string; values: Row | Row[] }>,
  updates: [] as Array<{
    table: string;
    values: Row;
    filters: Array<{ column: string; value: unknown; type: "eq" | "in" | "lte" }>;
  }>,
};

function seedDb() {
  dbState.vehicles = [];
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
      origin: "Origem antiga",
      destination: "Destino antigo",
      km_initial: 100,
      gross_value: 1500,
      commission_percent: 10,
      commission_value: 150,
      status: "planned",
      estimated_distance: 500,
      created_at: now,
    },
  ];
  dbState.fuelings = [];
  dbState.expenses = [];
  dbState.maintenance_services = [];
  dbState.personal_expenses = [];
  dbState.profiles = [{ user_id: "user-1", personal_expenses_enabled: false }];
  operations.inserts = [];
  operations.updates = [];
}

function makeFinishTripAction(
  id = "00000000-0000-4000-8000-000000000020",
  overrides: Record<string, unknown> = {},
): { id: string; type: string; createdAt: string; payload: Record<string, unknown> } {
  return {
    id,
    type: "finishTrip",
    createdAt: "2026-12-03T10:00:00.000Z",
    payload: {
      tripId: "trip-1",
      vehicleId: "vehicle-1",
      arrivalKm: 1300,
      finalTripDistance: 1200,
      plannedFreightIds: ["freight-1"],
      activeFreightId: null,
      ...overrides,
    },
  };
}

function seedFinishTripVehicle() {
  dbState.vehicles = [{
    id: "vehicle-1",
    user_id: "user-1",
    current_km: 100,
    st245_revision: 0,
  }];
}

function applyFilters(
  rows: Row[],
  filters: Array<{ column: string; value: unknown; type: "eq" | "in" | "lte" }>,
) {
  return rows.filter((row) =>
    filters.every((filter) => {
      if (filter.type === "eq") return row[filter.column] === filter.value;
      if (filter.type === "lte") return typeof row[filter.column] === "number" && Number(row[filter.column]) <= Number(filter.value);
      return (
        Array.isArray(filter.value) && filter.value.includes(row[filter.column])
      );
    }),
  );
}

function makeBuilder(table: TableName) {
  const state = {
    filters: [] as Array<{ column: string; value: unknown; type: "eq" | "in" | "lte" }>,
    order: null as null | { column: string; ascending: boolean },
    limit: null as number | null,
    range: null as null | [number, number],
    mode: "select" as "select" | "update" | "delete",
    updateValues: null as Row | null,
  };

  const executeSelect = async () => {
    let rows = applyFilters(dbState[table], state.filters);

    if (state.order) {
      const { column, ascending } = state.order;
      rows = [...rows].sort((a, b) => {
        const aValue = a[column];
        const bValue = b[column];
        if (aValue === bValue) return 0;
        if (aValue == null) return 1;
        if (bValue == null) return -1;
        return ascending
          ? String(aValue).localeCompare(String(bValue), "pt-BR", {
              numeric: true,
            })
          : String(bValue).localeCompare(String(aValue), "pt-BR", {
              numeric: true,
            });
      });
    }

    if (typeof state.limit === "number") {
      rows = rows.slice(0, state.limit);
    }

    if (state.range) {
      rows = rows.slice(state.range[0], state.range[1] + 1);
    }

    return { data: rows, error: null };
  };

  const executeMutation = async () => {
    const rows = applyFilters(dbState[table], state.filters);

    if (state.mode === "update" && state.updateValues) {
      if ((table === "expenses" || table === "personal_expenses") && state.updateValues.value === 100 && offlineState.failOlderExpenseEdit) {
        return { data: [], error: { message: "Falha transitória na edição da despesa" } };
      }
      if (table === "freights" && state.updateValues.amount_received === 100 && offlineState.failOlderFreightEdit) {
        return { data: [], error: { message: "Falha transitória na edição do frete" } };
      }
      if (table === "trips" && "estimated_distance" in state.updateValues && offlineState.failTripDistanceUpdate) {
        return { data: [], error: { message: "Falha simulada na distância da viagem" } };
      }
      if (table === "vehicles" && "current_km" in state.updateValues) {
        offlineState.odometerUpdateAttempts++;
        if (offlineState.failOdometerUpdate) {
          return { data: [], error: { message: "Falha simulada no odômetro" } };
        }
      }
      rows.forEach((row) => Object.assign(row, state.updateValues));
      operations.updates.push({
        table,
        values: state.updateValues,
        filters: [...state.filters],
      });
    }

    if (state.mode === "delete") {
      if (table === "freights" && offlineState.failFreightDelete) {
        return { data: [], error: { message: "Falha simulada ao excluir frete" } };
      }
      dbState[table] = dbState[table].filter((row) => !rows.includes(row));
    }

    if (offlineState.cancelAfterMutation) offlineState.cancelled = true;
    return { data: rows, error: null };
  };

  const builder = {
    select: vi.fn(() => builder),
    insert: vi.fn(async (values: Row | Row[]) => {
      if (table === "fuelings" && offlineState.failFuelingInsert) {
        return { data: null, error: { message: "Falha transitória no abastecimento" } };
      }
      if (table === "expenses") {
        offlineState.expenseInsertAttempts++;
        if (offlineState.failExpenseInsert) {
          return { data: null, error: { message: "Falha simulada de persistência" } };
        }
      }
      const rows = (Array.isArray(values) ? values : [values]).map(
        (value, index) => ({
          id:
            (value.id as string | undefined) ??
            `${table}-${dbState[table].length + index + 1}`,
          created_at: (value.created_at as string | undefined) ?? now,
          ...value,
        }),
      );
      if (rows.some((row) => dbState[table].some((existing) => existing.id === row.id))) {
        return { data: null, error: { code: "23505", message: "Chave duplicada" } };
      }
      dbState[table].push(...rows);
      operations.inserts.push({ table, values });
      return { data: rows, error: null };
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
    lte: vi.fn((column: string, value: number) => {
      state.filters.push({ column, value, type: "lte" });
      return builder;
    }),
    in: vi.fn((column: string, value: unknown[]) => {
      state.filters.push({ column, value, type: "in" });
      return builder;
    }),
    order: vi.fn(
      (column: string, { ascending = true }: { ascending?: boolean } = {}) => {
        state.order = { column, ascending };
        return builder;
      },
    ),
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
      const result = await executeSelect();
      return result.data[0]
        ? { data: result.data[0], error: null }
        : { data: null, error: { message: "Not found" } };
    }),
    then: (
      resolve: (value: { data: Row[]; error: { message: string } | null }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => {
      const promise =
        state.mode === "select" ? executeSelect() : executeMutation();
      return promise.then(resolve, reject);
    },
  };

  return builder;
}

sharedMocks.fromMock.mockImplementation((table: TableName) =>
  makeBuilder(table),
);

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: sharedMocks.fromMock,
    rpc: sharedMocks.rpcMock,
  },
}));

function AppHarness({
  onReady,
}: {
  onReady: (ctx: ReturnType<typeof useApp>) => void;
}) {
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
      <AppHarness
        onReady={(ctx) => {
          captured = ctx;
        }}
      />
    </AppProvider>,
  );

  await waitFor(() => expect(captured?.loading).toBe(false));
  return { app: captured!, unmount: rendered.unmount };
}

describe("AppContext route cache flows", () => {
  beforeEach(() => {
    seedDb();
    offlineState.queue = [];
    offlineState.online = true;
    offlineState.failExpenseInsert = false;
    offlineState.failOlderFreightEdit = false;
    offlineState.failOlderExpenseEdit = false;
    offlineState.failFuelingInsert = false;
    offlineState.failFreightDelete = false;
    offlineState.cancelAfterMutation = false;
    offlineState.cancelled = false;
    offlineState.failQueueRemovalId = null;
    offlineState.expenseInsertAttempts = 0;
    offlineState.failOdometerUpdate = false;
    offlineState.failTripDistanceUpdate = false;
    offlineState.odometerUpdateAttempts = 0;
    localStorage.clear();
    sharedMocks.getRouteDistanceDiagnosticWithCacheMock.mockReset();
    sharedMocks.refreshRouteDistanceCacheMock.mockReset();
    sharedMocks.fromMock.mockClear();
    sharedMocks.rpcMock.mockReset();
    sharedMocks.rpcMock.mockImplementation(async (_name: string, args: Record<string, unknown>) => {
      if (_name === "complete_and_promote_freight") {
        const freight = dbState.freights.find(row => row.id === args.p_freight_id);
        if (!freight) return { data: null, error: { code: "P0001", message: "freight_not_found" } };
        freight.status = "completed";
        let promoted: string | null = null;
        if (args.p_promote_next) {
          const target = typeof args.p_promotion_target_id === "string"
            ? dbState.freights.find(row => row.id === args.p_promotion_target_id)
            : dbState.freights.find(row => row.trip_id === args.p_trip_id && row.status === "planned");
          if (target && target.status === "planned") {
            target.status = "in_progress";
            promoted = String(target.id);
          } else if (target) {
            promoted = String(target.id);
          }
        }
        return { data: { status: "applied", promoted_freight_id: promoted }, error: null };
      }
      if (_name === "correct_vehicle_odometer") {
        const vehicle = dbState.vehicles.find(row => row.id === args.p_vehicle_id);
        offlineState.odometerUpdateAttempts++;
        if (offlineState.failOdometerUpdate) {
          return { data: null, error: { code: "P0001", message: "Falha simulada no odômetro" } };
        }
        if (!vehicle || Number(vehicle.st245_revision ?? 0) !== args.p_expected_revision || Number(vehicle.current_km ?? 0) !== args.p_expected_km) {
          return { data: null, error: { code: "P0001", message: "revision_conflict" } };
        }
        if (args.p_allow_decrease === false && Number(args.p_new_km) < Number(vehicle.current_km ?? 0)) {
          return { data: null, error: { code: "P0001", message: "odometer_decrease_not_allowed" } };
        }
        vehicle.current_km = args.p_new_km;
        vehicle.st245_revision = Number(vehicle.st245_revision ?? 0) + 1;
        return { data: { status: "applied", revision: vehicle.st245_revision, current_km: vehicle.current_km }, error: null };
      }
      const trip = dbState.trips.find(row => row.id === args.p_trip_id);
      const vehicle = dbState.vehicles.find(row => row.id === trip?.vehicle_id);
      if (!trip || !vehicle || trip.status !== "open") {
        return { data: null, error: { code: "P0001", message: "revision_conflict" } };
      }
      const freights = dbState.freights.filter(row => row.trip_id === trip.id);
      const activeIds = freights.filter(row => row.status === "in_progress").map(row => row.id).sort();
      const plannedIds = freights.filter(row => row.status === "planned").map(row => row.id).sort();
      const expectedPlanned = [...(args.p_planned_freight_ids as string[])].sort();
      const checkpoints = [
        ...dbState.fuelings.filter(row => row.trip_id === trip.id).map(row => row.km_current),
        ...freights.filter(row => row.status === "in_progress" || row.status === "completed").map(row => row.km_initial),
      ].filter((km): km is number => typeof km === "number" && Number.isFinite(km) && km >= 0);
      const startKm = checkpoints.length ? Math.min(...checkpoints) : null;
      const maxKm = Math.max(Number(vehicle.current_km ?? 0), ...checkpoints);
      if (
        Number(trip.st245_revision ?? 0) !== args.p_expected_trip_revision ||
        Number(vehicle.st245_revision ?? 0) !== args.p_expected_vehicle_revision ||
        Number(vehicle.current_km ?? 0) !== args.p_expected_vehicle_km ||
        Number(trip.estimated_distance ?? 0) !== args.p_expected_trip_distance ||
        startKm !== args.p_expected_start_km ||
        maxKm !== args.p_expected_max_km ||
        JSON.stringify(activeIds) !== JSON.stringify(args.p_active_freight_id ? [args.p_active_freight_id] : []) ||
        JSON.stringify(plannedIds) !== JSON.stringify(expectedPlanned)
      ) {
        return { data: null, error: { code: "P0001", message: "revision_conflict" } };
      }
      if (typeof args.p_arrival_km === "number" && args.p_arrival_km < maxKm) {
        return { data: null, error: { code: "22023", message: "invalid_odometer" } };
      }
      if (typeof args.p_arrival_km === "number") {
        offlineState.odometerUpdateAttempts++;
        if (offlineState.failOdometerUpdate) {
          return { data: null, error: { code: "P0001", message: "Falha simulada no odômetro" } };
        }
      }
      if (typeof args.p_active_freight_id === "string") {
        const active = freights.find(row => row.id === args.p_active_freight_id);
        if (active) active.status = "completed";
      }
      trip.status = "finished";
      trip.finished_at = args.p_finished_at;
      trip.estimated_distance = typeof args.p_arrival_km === "number" && startKm !== null
        ? Math.max(args.p_arrival_km - startKm, 0)
        : args.p_final_trip_distance;
      trip.st245_revision = Number(trip.st245_revision ?? 0) + 1;
      if (typeof args.p_arrival_km === "number") {
        vehicle.current_km = args.p_arrival_km;
        vehicle.st245_revision = Number(vehicle.st245_revision ?? 0) + 1;
      }
      return { data: { status: "applied" }, error: null };
    });
    sharedMocks.toastMock.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
    cleanup();
  });

  it("confirma alteração persistida na conta original após desmontagem", async () => {
    dbState.expenses = [{ id: "expense-1", user_id: "user-1", trip_id: "trip-1", value: 10 }];
    offlineState.queue = [
      { id: "first", type: "updateExpense", payload: { id: "expense-1", value: 20 } },
      { id: "second", type: "updateExpense", payload: { id: "expense-1", value: 30 } },
    ];
    offlineState.cancelAfterMutation = true;

    await syncOfflineQueue("user-1", () => offlineState.cancelled);

    expect(dbState.expenses[0].value).toBe(20);
    expect(offlineState.queue.map(action => action.id)).toEqual(["second"]);
  });

  it("preserva despesa rejeitada e não executa duas sincronizações simultâneas", async () => {
    offlineState.online = false;
    offlineState.failExpenseInsert = true;
    offlineState.queue = [{
      id: "expense-pending",
      type: "addExpense",
      payload: { trip_id: "trip-1", value: 50 },
    }];
    const { unmount } = await renderApp();

    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
      window.dispatchEvent(new Event("online"));
    });
    expect(offlineState.expenseInsertAttempts).toBe(2);
    expect(offlineState.queue).toHaveLength(1);
    expect(dbState.expenses).toHaveLength(0);

    await act(async () => {
      offlineState.failExpenseInsert = false;
      window.dispatchEvent(new Event("online"));
    });
    expect(offlineState.expenseInsertAttempts).toBe(3);
    expect(dbState.expenses).toHaveLength(1);
    expect(offlineState.queue).toHaveLength(0);
    unmount();
  });

  it("preserva edição offline quando nenhuma linha pertence à conta ativa", async () => {
    offlineState.online = false;
    dbState.expenses = [{ id: "expense-other", user_id: "user-2", trip_id: "trip-1", value: 50 }];
    offlineState.queue = [{
      id: "edit-other", type: "updateExpense",
      payload: { id: "expense-other", value: 100 },
    }];
    const { unmount } = await renderApp();
    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(offlineState.queue.map(action => action.id)).toEqual(["edit-other"]);
    expect(dbState.expenses[0].value).toBe(50);
    unmount();
  });

  it("mantém a ordem das edições do mesmo frete sem bloquear outros registros da viagem", async () => {
    offlineState.online = false;
    offlineState.failOlderFreightEdit = true;
    dbState.freights.push({ ...dbState.freights[0], id: "freight-2", status: "planned" });
    const edit = (amount: number) => ({
      id: `edit-${amount}`,
      type: "updateFreight",
      payload: {
        freightId: "freight-1",
        tripId: "trip-1",
        origin: "Origem antiga",
        destination: "Destino antigo",
        amount_received: amount,
      },
    });
    offlineState.queue = [
      edit(100),
      edit(200),
      { id: "expense", type: "addExpense", payload: { trip_id: "trip-1", value: 50 } },
      { id: "start-other-freight", type: "startFreight", payload: { tripId: "trip-1", freightId: "freight-2" } },
    ];
    const { unmount } = await renderApp();

    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(dbState.expenses).toHaveLength(1);
    expect(dbState.freights[1].status).toBe("in_progress");
    expect(offlineState.queue.map((action) => action.id)).toEqual(["edit-100", "edit-200"]);
    expect(operations.updates.filter(({ table }) => table === "freights")
      .map(({ values }) => values.status)).toEqual(["in_progress"]);

    await act(async () => {
      offlineState.failOlderFreightEdit = false;
      window.dispatchEvent(new Event("online"));
    });
    expect(offlineState.queue).toHaveLength(0);
    expect(dbState.freights[0].amount_received).toBe(200);
    expect(operations.updates.filter(({ table, values }) => table === "freights" && "amount_received" in values)
      .map(({ values }) => values.amount_received)).toEqual([100, 200]);
    unmount();
  });

  it.each([
    ["expenses", "updateExpense", "personal_expenses", "updatePersonalExpense"],
    ["personal_expenses", "updatePersonalExpense", "expenses", "updateExpense"],
  ] as const)("mantém a ordem de %s sem bloquear o mesmo identificador de outro tipo", async (table, type, otherTable, otherType) => {
    offlineState.online = false;
    offlineState.failOlderExpenseEdit = true;
    const row = { id: "shared-id", user_id: "user-1", trip_id: "trip-1", value: 20 };
    dbState[table] = [{ ...row }];
    dbState[otherTable] = [{ ...row }];
    offlineState.queue = [
      { id: "old", type, payload: { id: row.id, value: 100 } },
      { id: "new", type, payload: { id: row.id, value: 200 } },
      { id: "other", type: otherType, payload: { id: row.id, value: 50 } },
    ];
    const { unmount } = await renderApp();

    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(dbState[table][0].value).toBe(20);
    expect(dbState[otherTable][0].value).toBe(50);
    expect(offlineState.queue.map((action) => action.id)).toEqual(["old", "new"]);

    await act(async () => {
      offlineState.failOlderExpenseEdit = false;
      window.dispatchEvent(new Event("online"));
    });
    expect(operations.updates.filter((entry) => entry.table === table)
      .map(({ values }) => values.value)).toEqual([100, 200]);
    expect(dbState[table][0].value).toBe(200);
    expect(offlineState.queue).toHaveLength(0);
    unmount();
  });

  it("não perde a exclusão quando a inclusão do mesmo abastecimento falha", async () => {
    offlineState.online = false;
    offlineState.failFuelingInsert = true;
    const fueling = { id: "fuel-1", trip_id: "trip-1" };
    offlineState.queue = [
      { id: "add", type: "addFueling", payload: {
        ...fueling, total_value: 100, liters: 20, km_current: 120,
        date: "2026-12-03", station: "Posto", full_tank: true,
      } },
      { id: "delete", type: "deleteFueling", payload: fueling },
      { id: "independent", type: "addExpense", payload: { trip_id: "trip-1", value: 50 } },
    ];
    const { unmount } = await renderApp();

    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(offlineState.queue.map((action) => action.id)).toEqual(["add", "delete"]);
    expect(dbState.expenses).toHaveLength(1);

    await act(async () => {
      offlineState.failFuelingInsert = false;
      window.dispatchEvent(new Event("online"));
    });
    expect(operations.inserts.filter((entry) => entry.table === "fuelings")).toHaveLength(1);
    expect(dbState.fuelings).toHaveLength(0);
    expect(offlineState.queue).toHaveLength(0);
    unmount();
  });

  it("preserva abastecimento online confirmado e repete somente os cálculos", async () => {
    dbState.vehicles = [{ id: "vehicle-1", user_id: "user-1", current_km: 50 }];
    offlineState.failOdometerUpdate = true;
    const { app, unmount } = await renderApp();

    await act(async () => {
      await app.addFueling("trip-1", {
        stationName: "Posto", totalValue: 100, liters: 20,
        kmCurrent: 120, date: "2026-12-03", fullTank: true,
      });
    });

    expect(dbState.fuelings).toHaveLength(1);
    expect(offlineState.queue).toHaveLength(1);
    expect(offlineState.queue[0]).toMatchObject({
      type: "recalculateVehicle",
      payload: { vehicleId: "vehicle-1", reprocessFuelings: true },
    });
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(expect.objectContaining({
      title: "Registro salvo, atualização pendente",
    }));

    await act(async () => {
      offlineState.failOdometerUpdate = false;
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(offlineState.queue).toHaveLength(0));
    expect(dbState.fuelings).toHaveLength(1);
    expect(dbState.vehicles[0].current_km).toBe(120);
    expect(operations.inserts.filter(entry => entry.table === "fuelings")).toHaveLength(1);
    unmount();
  });

  it("registra falha de recálculo do frete salvo e do veículo na sincronização", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    dbState.vehicles = [{ id: "vehicle-1", user_id: "user-1", current_km: 50 }];
    dbState.freights[0].status = "in_progress";
    offlineState.failOdometerUpdate = true;
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (String(key).includes("offline-recalc")) throw new Error("storage cheio");
      return setItem.call(this, key, value);
    });
    sharedMocks.getRouteDistanceDiagnosticWithCacheMock.mockResolvedValue({
      distanceKm: 320, reason: null, source: "provider",
    });
    const { app, unmount } = await renderApp();
    offlineState.failFreightDelete = true;
    await act(async () => {
      await expect(app.deleteFreight("trip-1", "freight-1")).rejects.toThrow("Falha simulada ao excluir frete");
    });
    expect(errorSpy).toHaveBeenCalledWith("Falha ao excluir frete", expect.anything());
    offlineState.failFreightDelete = false;
    await act(async () => {
      await app.addFreight("trip-1", {
        origin: "Curitiba", destination: "Joinville", kmInitial: 120,
        grossValue: 2400, commissionPercent: 10, amountReceived: 0,
      });
    });
    expect(errorSpy).toHaveBeenCalledWith(
      "Falha ao registrar recálculo do frete já salvo.", expect.any(Error),
    );
    unmount();
    vi.restoreAllMocks();

    const syncErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    saveOfflineRecalculation("user-1", "vehicle-recalc", "trip-1");
    await syncOfflineQueue("user-1", () => false);
    expect(syncErrorSpy).toHaveBeenCalledWith(
      "Falha no recálculo do veículo após sincronização offline", expect.anything(),
    );
    offlineState.failOdometerUpdate = false;
    offlineState.failTripDistanceUpdate = true;
    dbState.trips[0].estimated_distance = 999;
    saveOfflineRecalculation("user-1", "trip-recalc", "trip-1");
    await syncOfflineQueue("user-1", () => false);
    expect(syncErrorSpy).toHaveBeenCalledWith(
      "Falha no recálculo da viagem após sincronização offline", expect.anything(),
    );
    syncErrorSpy.mockRestore();
  });

  it("retoma inclusão de abastecimento já persistida sem duplicar a linha", async () => {
    offlineState.online = false;
    dbState.fuelings = [{
      id: "fuel-retry", user_id: "user-1", trip_id: "trip-1",
      total_value: 100, liters: 20, km_current: 120, date: "2026-12-03",
      station: "Posto", full_tank: true, price_per_liter: 5,
    }];
    offlineState.queue = [{
      id: "add-retry", type: "addFueling", payload: {
        ...dbState.fuelings[0],
      },
    }];
    const { unmount } = await renderApp();
    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(offlineState.queue).toHaveLength(0));
    expect(dbState.fuelings).toHaveLength(1);
    unmount();
  });

  it("retoma operações enfileiradas durante uma reconexão em sincronização ativa", async () => {
    offlineState.online = false;
    offlineState.queue = [{
      id: "first",
      type: "addFreight",
      payload: { trip_id: "trip-1", origin: "A", destination: "B" },
    }];
    let release!: (value: { distanceKm: number; reason: null; source: string }) => void;
    sharedMocks.getRouteDistanceDiagnosticWithCacheMock.mockReturnValueOnce(
      new Promise(resolve => { release = resolve; }),
    );
    const { unmount } = await renderApp();
    offlineState.online = true;
    window.dispatchEvent(new Event("online"));
    await waitFor(() => expect(sharedMocks.getRouteDistanceDiagnosticWithCacheMock).toHaveBeenCalled());
    offlineState.online = false;
    offlineState.queue.push({
      id: "second",
      type: "addExpense",
      payload: { trip_id: "trip-1", value: 50 },
    });
    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
      window.dispatchEvent(new Event("online"));
      expect(offlineState.expenseInsertAttempts).toBe(0);
      release({ distanceKm: 100, reason: null, source: "provider" });
    });
    await waitFor(() => expect(offlineState.queue).toHaveLength(0));
    expect(offlineState.expenseInsertAttempts).toBe(1);
    expect(dbState.expenses).toHaveLength(1);
    unmount();
  });

  it("retoma recálculo persistido mesmo sem operações na fila", async () => {
    saveOfflineRecalculation("user-1", "recalc-pending", "trip-1");
    saveOfflineRecalculation("user-1", "recalc-pending-2", "trip-1");
    const { unmount } = await renderApp();
    await waitFor(() => {
      expect(dbState.trips[0].estimated_distance).toBe(500);
      expect(getOfflineRecalculations("user-1")).toHaveLength(0);
    });
    expect(operations.updates.filter(entry => entry.table === "trips" && "estimated_distance" in entry.values)).toHaveLength(1);
    unmount();
  });

  it("preserva distância e odômetro finais de viagem encerrada diante de recálculo atrasado", async () => {
    dbState.trips[0].status = "finished";
    dbState.trips[0].estimated_distance = 1200;
    dbState.vehicles = [{ id: "vehicle-1", user_id: "user-1", current_km: 1300 }];
    dbState.freights[0].status = "completed";
    saveOfflineRecalculation("user-1", "old-marker", "trip-1");
    const { unmount } = await renderApp();
    await waitFor(() => expect(getOfflineRecalculations("user-1")).toHaveLength(0));
    expect(dbState.trips[0].estimated_distance).toBe(1200);
    expect(dbState.vehicles[0].current_km).toBe(1300);
    expect(offlineState.odometerUpdateAttempts).toBe(0);
    unmount();
  });

  it("não reduz odômetro confirmado durante recálculo de frete atrasado", async () => {
    dbState.trips[0].status = "finished";
    dbState.trips[0].estimated_distance = 1200;
    dbState.vehicles = [{ id: "vehicle-1", user_id: "user-1", current_km: 1300 }];
    dbState.freights[0].status = "completed";
    offlineState.queue = [{
      id: "derived", type: "recalculateVehicle",
      payload: { vehicleId: "vehicle-1", tripId: "trip-1" },
    }];
    const result = await syncOfflineQueue("user-1", () => false);
    expect(result?.errors).toBe(0);
    expect(offlineState.queue).toHaveLength(0);
    expect(dbState.trips[0].estimated_distance).toBe(1200);
    expect(dbState.vehicles[0].current_km).toBe(1300);
    expect(offlineState.odometerUpdateAttempts).toBe(0);
  });

  it("não reduz leitura mais recente no banco mesmo com viagem aberta", async () => {
    dbState.vehicles = [{ id: "vehicle-1", user_id: "user-1", current_km: 1300 }];
    dbState.freights[0].status = "in_progress";
    saveOfflineRecalculation("user-1", "old-marker", "trip-1");
    const result = await syncOfflineQueue("user-1", () => false);
    expect(result?.errors).toBe(0);
    expect(dbState.vehicles[0].current_km).toBe(1300);
    expect(getOfflineRecalculations("user-1")).toHaveLength(0);
  });

  it("corrige KM do frete sem substituir leitura superior já registrada no veículo", async () => {
    dbState.vehicles = [{ id: "vehicle-1", user_id: "user-1", current_km: 1300 }];
    dbState.freights[0].status = "in_progress";
    offlineState.queue = [{
      id: "freight-km-correction",
      type: "updateFreight",
      payload: {
        freightId: "freight-1",
        tripId: "trip-1",
        origin: "Origem antiga",
        destination: "Destino antigo",
        km_initial: 80,
        gross_value: 1500,
        commission_percent: 10,
        commission_value: 150,
      },
    }];

    const result = await syncOfflineQueue("user-1", () => false);

    expect(result?.errors).toBe(0);
    expect(dbState.freights[0].km_initial).toBe(80);
    expect(dbState.vehicles[0].current_km).toBe(1300);
    expect(getOfflineRecalculations("user-1")).toHaveLength(0);
    expect(operations.updates.find(({ table }) => table === "vehicles")).toBeUndefined();
  });

  it("não reduz leitura mais recente mesmo com flag legada de correção no marcador", async () => {
    dbState.vehicles = [{ id: "vehicle-1", user_id: "user-1", current_km: 1300 }];
    dbState.freights[0].status = "in_progress";
    saveOfflineRecalculation("user-1", "km-decrease", "trip-1", true);

    const result = await syncOfflineQueue("user-1", () => false);

    expect(result?.errors).toBe(0);
    expect(dbState.vehicles[0].current_km).toBe(1300);
    expect(getOfflineRecalculations("user-1")).toHaveLength(0);
    expect(operations.updates.find(({ table }) => table === "vehicles")).toBeUndefined();
  });

  it("não reduz leitura mais recente mesmo com flag legada de correção na fila", async () => {
    dbState.vehicles = [{ id: "vehicle-1", user_id: "user-1", current_km: 1300 }];
    dbState.freights[0].status = "in_progress";
    offlineState.queue = [{
      id: "allow-km-decrease",
      type: "recalculateVehicle",
      payload: { vehicleId: "vehicle-1", tripId: "trip-1", allowKmDecrease: true },
    }];

    const result = await syncOfflineQueue("user-1", () => false);

    expect(result?.errors).toBe(0);
    expect(dbState.vehicles[0].current_km).toBe(1300);
    expect(offlineState.queue).toHaveLength(0);
    expect(operations.updates.find(({ table }) => table === "vehicles")).toBeUndefined();
  });

  it("não anuncia sincronização de fila ilegível nem remove recálculos", async () => {
    localStorage.setItem("copiloto-offline-queue:v2:user-1", "invalid");
    saveOfflineRecalculation("user-1", "old-marker", "trip-1");
    const result = await syncOfflineQueue("user-1", () => false);
    expect(result).toMatchObject({ unreadable: true, errors: 1 });
    expect(getOfflineRecalculations("user-1")).toHaveLength(1);
    expect(localStorage.getItem("copiloto-offline-queue:v2:user-1")).toBe("invalid");
    expect(operations.updates).toHaveLength(0);
  });

  it("preserva recálculo pendente quando atualização do odômetro falha e retoma na reconexão", async () => {
    offlineState.online = false;
    offlineState.failOdometerUpdate = true;
    dbState.vehicles = [{ id: "vehicle-1", user_id: "user-1", current_km: 50 }];
    dbState.freights[0].status = "in_progress";
    saveOfflineRecalculation("user-1", "odometer-pending", "trip-1");
    const { unmount } = await renderApp();

    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(offlineState.odometerUpdateAttempts).toBe(1));
    expect(getOfflineRecalculations("user-1")).toHaveLength(1);
    expect(dbState.vehicles[0].current_km).toBe(50);

    await act(async () => {
      offlineState.failOdometerUpdate = false;
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => {
      expect(dbState.vehicles[0].current_km).toBe(100);
      expect(getOfflineRecalculations("user-1")).toHaveLength(0);
    });
    expect(offlineState.odometerUpdateAttempts).toBe(2);
    unmount();
  });

  it("remove apenas a pendência de recálculo de viagem inexistente", async () => {
    saveOfflineRecalculation("user-1", "deleted-trip", "trip-deleted");
    const { unmount } = await renderApp();
    await waitFor(() => {
      expect(getOfflineRecalculations("user-1")).toHaveLength(0);
    });
    expect(operations.updates.filter(entry => entry.table === "trips")).toHaveLength(0);
    unmount();
  });

  it("preserva o frete quando não consegue registrar o recálculo antes de excluí-lo", async () => {
    offlineState.online = false;
    offlineState.queue = [{ id: "delete-freight", type: "deleteFreight", payload: { id: "freight-1" } }];
    const { unmount } = await renderApp();
    const originalSetItem = Storage.prototype.setItem;
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === "copiloto-offline-recalc:v2:user-1:delete-freight") {
        throw new DOMException("Armazenamento cheio", "QuotaExceededError");
      }
      originalSetItem.call(this, key, value);
    });

    try {
      await act(async () => {
        offlineState.online = true;
        window.dispatchEvent(new Event("online"));
      });
      expect(dbState.freights.map(({ id }) => id)).toEqual(["freight-1"]);
      expect(offlineState.queue.map(({ id }) => id)).toEqual(["delete-freight"]);
    } finally {
      write.mockRestore();
    }

    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(dbState.freights).toHaveLength(0);
    expect(offlineState.queue).toHaveLength(0);
    expect(getOfflineRecalculations("user-1")).toHaveLength(0);
    unmount();
  });

  it("replay de início com frete já concluído em outro dispositivo não trava a fila", async () => {
    offlineState.online = false;
    dbState.freights[0].status = "completed";
    offlineState.queue = [
      { id: "start", type: "startFreight", payload: { tripId: "trip-1", freightId: "freight-1" } },
    ];
    const { unmount } = await renderApp();
    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(dbState.freights[0].status).toBe("completed");
    expect(offlineState.queue).toHaveLength(0);
    unmount();
  });

  it("finaliza a viagem sem zerar a leitura do odômetro já registrada", async () => {
    dbState.trips[0].id = "123e4567-e89b-42d3-a456-426614174001";
    dbState.freights[0].id = "123e4567-e89b-42d3-a456-426614174002";
    dbState.freights[0].trip_id = "123e4567-e89b-42d3-a456-426614174001";
    offlineState.online = false;
    dbState.vehicles = [{ id: "vehicle-1", user_id: "user-1", current_km: 105 }];
    dbState.freights.push({
      ...dbState.freights[0],
      id: "123e4567-e89b-42d3-a456-426614174003",
      created_at: "2026-03-19T12:00:00.000Z",
    });
    offlineState.queue = [
      { id: "start", type: "startFreight", payload: { freightId: "123e4567-e89b-42d3-a456-426614174002" } },
      {
        id: "123e4567-e89b-42d3-a456-426614174010", type: "completeFreight",
        payload: { freightId: "123e4567-e89b-42d3-a456-426614174002", tripId: "123e4567-e89b-42d3-a456-426614174001", option: "start_next_if_planned" },
      },
      {
        id: "00000000-0000-4000-8000-000000000010", type: "finishTrip",
        payload: {
          tripId: "123e4567-e89b-42d3-a456-426614174001", activeFreightId: "123e4567-e89b-42d3-a456-426614174003", vehicleId: "vehicle-1",
          arrivalKm: 0, finalTripDistance: 400, plannedFreightIds: [],
        },
      },
    ];
    const { unmount } = await renderApp();

    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(operations.updates.filter(({ table }) => table === "freights")
      .map(({ values }) => values.status)).toEqual(["in_progress"]);
    expect(dbState.trips[0]).toMatchObject({ status: "finished", estimated_distance: 400 });
    expect(dbState.vehicles[0].current_km).toBe(105);
    expect(offlineState.queue).toHaveLength(0);
    unmount();
  });

  it("aguarda exclusão pendente antes de promover o próximo frete", async () => {
    dbState.trips[0].id = "123e4567-e89b-42d3-a456-426614174001";
    dbState.freights[0].id = "123e4567-e89b-42d3-a456-426614174002";
    dbState.freights[0].trip_id = "123e4567-e89b-42d3-a456-426614174001";
    offlineState.online = false;
    offlineState.failFreightDelete = true;
    dbState.freights[0].status = "in_progress";
    dbState.freights.push(
      { ...dbState.freights[0], id: "123e4567-e89b-42d3-a456-426614174003", status: "planned", created_at: "2026-03-19" },
      { ...dbState.freights[0], id: "123e4567-e89b-42d3-a456-426614174004", status: "planned", created_at: "2026-03-20" },
    );
    offlineState.queue = [
      { id: "delete-next", type: "deleteFreight", payload: { id: "123e4567-e89b-42d3-a456-426614174003" } },
      { id: "123e4567-e89b-42d3-a456-426614174010", type: "completeFreight", payload: {
        freightId: "123e4567-e89b-42d3-a456-426614174002", tripId: "123e4567-e89b-42d3-a456-426614174001", option: "start_next_if_planned",
      } },
    ];
    const { unmount } = await renderApp();
    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(offlineState.queue).toHaveLength(2);
    expect(dbState.freights[0].status).toBe("in_progress");
    expect(dbState.freights[1].status).toBe("planned");

    await act(async () => {
      offlineState.failFreightDelete = false;
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(offlineState.queue).toHaveLength(0));
    expect(dbState.freights.map(({ id, status }) => ({ id, status }))).toEqual([
      { id: "123e4567-e89b-42d3-a456-426614174002", status: "completed" },
      { id: "123e4567-e89b-42d3-a456-426614174004", status: "in_progress" },
    ]);
    unmount();
  });

  it("não promove dois fretes se a confirmação local da primeira promoção falhar", async () => {
    dbState.trips[0].id = "123e4567-e89b-42d3-a456-426614174001";
    dbState.freights[0].id = "123e4567-e89b-42d3-a456-426614174002";
    dbState.freights[0].trip_id = "123e4567-e89b-42d3-a456-426614174001";
    offlineState.online = false;
    offlineState.failQueueRemovalId = "123e4567-e89b-42d3-a456-426614174010";
    dbState.freights[0].status = "in_progress";
    dbState.freights.push(
      { ...dbState.freights[0], id: "123e4567-e89b-42d3-a456-426614174003", status: "planned", created_at: "2026-03-19" },
      { ...dbState.freights[0], id: "123e4567-e89b-42d3-a456-426614174004", status: "planned", created_at: "2026-03-20" },
    );
    offlineState.queue = [{ id: "123e4567-e89b-42d3-a456-426614174010", type: "completeFreight", payload: {
      freightId: "123e4567-e89b-42d3-a456-426614174002", tripId: "123e4567-e89b-42d3-a456-426614174001", option: "start_next_if_planned",
    } }];
    const { unmount } = await renderApp();
    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(offlineState.queue[0].payload.promotionTargetId).toBe("123e4567-e89b-42d3-a456-426614174003");
    expect(dbState.freights.map(row => row.status)).toEqual(["completed", "in_progress", "planned"]);

    await act(async () => {
      offlineState.failQueueRemovalId = null;
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(offlineState.queue).toHaveLength(0));
    expect(dbState.freights.map(row => row.status)).toEqual(["completed", "in_progress", "planned"]);
    unmount();
  });

  it("conclui o frete sem trocar o destino fixo removido e libera a fila da viagem", async () => {
    dbState.trips[0].id = "123e4567-e89b-42d3-a456-426614174001";
    dbState.freights[0].id = "123e4567-e89b-42d3-a456-426614174002";
    dbState.freights[0].trip_id = "123e4567-e89b-42d3-a456-426614174001";
    offlineState.online = false;
    dbState.freights[0].status = "in_progress";
    dbState.freights.push({ ...dbState.freights[0], id: "123e4567-e89b-42d3-a456-426614174004", status: "planned" });
    offlineState.queue = [
      {
        id: "123e4567-e89b-42d3-a456-426614174010",
        type: "completeFreight",
        payload: {
          freightId: "123e4567-e89b-42d3-a456-426614174002",
          tripId: "123e4567-e89b-42d3-a456-426614174001",
          option: "start_next_if_planned",
          promotionTargetId: "123e4567-e89b-42d3-a456-426614174003",
        },
      },
      { id: "delete-next", type: "deleteFreight", payload: { id: "123e4567-e89b-42d3-a456-426614174004", tripId: "123e4567-e89b-42d3-a456-426614174001" } },
    ];
    const { unmount } = await renderApp();

    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });

    expect(offlineState.queue).toHaveLength(0);
    expect(dbState.freights.map(({ id, status }) => ({ id, status }))).toEqual([
      { id: "123e4567-e89b-42d3-a456-426614174002", status: "completed" },
    ]);
    expect(operations.updates.filter(({ table }) => table === "freights")
      .map(({ values }) => values.status)).toEqual([]);
    unmount();
  });

  it("replay offline conclui pela RPC com o ID da fila e destino nulo sem promover outro", async () => {
    const tripUuid = "123e4567-e89b-42d3-a456-426614174001";
    const freightUuid = "123e4567-e89b-42d3-a456-426614174002";
    const actionUuid = "123e4567-e89b-42d3-a456-426614174010";
    dbState.trips[0].id = tripUuid;
    dbState.freights[0].id = freightUuid;
    dbState.freights[0].trip_id = tripUuid;
    dbState.freights[0].status = "in_progress";
    sharedMocks.rpcMock.mockImplementation(async (name: string, args: Record<string, unknown>) => {
      if (name !== "complete_and_promote_freight") {
        return { data: null, error: { code: "PGRST202", message: "not found" } };
      }
      const freight = dbState.freights.find(row => row.id === args.p_freight_id);
      if (freight) freight.status = "completed";
      return { data: { status: "applied", promoted_freight_id: null }, error: null };
    });
    offlineState.online = false;
    offlineState.queue = [{
      id: actionUuid, type: "completeFreight",
      payload: {
        freightId: freightUuid, tripId: tripUuid,
        option: "start_next_if_planned", promotionTargetId: null,
      },
    }];
    const { unmount } = await renderApp();
    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(offlineState.queue).toHaveLength(0));
    expect(sharedMocks.rpcMock).toHaveBeenCalledWith(
      "complete_and_promote_freight",
      expect.objectContaining({
        p_operation_id: actionUuid,
        p_promote_next: false,
        p_promotion_target_id: null,
      }),
    );
    expect(dbState.freights[0].status).toBe("completed");
    unmount();
  });

  it("não reduz uma leitura mais recente ao repetir encerramento offline antigo", async () => {
    dbState.vehicles = [{ id: "vehicle-1", user_id: "user-1", current_km: 1500 }];
    offlineState.queue = [{
      id: "00000000-0000-4000-8000-000000000011", type: "finishTrip", createdAt: "2026-12-03T10:00:00.000Z",
      payload: { tripId: "trip-1", vehicleId: "vehicle-1", arrivalKm: 1300, finalTripDistance: 1200, plannedFreightIds: ["freight-1"] },
    }];
    const result = await syncOfflineQueue("user-1", () => false);
    expect(result?.errors).toBe(0);
    expect(dbState.vehicles[0].current_km).toBe(1500);
    expect(offlineState.queue).toHaveLength(0);
  });

  it("preserva encerramento pendente se não puder confirmar o veículo", async () => {
    dbState.vehicles = [];
    offlineState.queue = [{
      id: "00000000-0000-4000-8000-000000000012", type: "finishTrip", createdAt: "2026-12-03T10:00:00.000Z",
      payload: { tripId: "trip-1", vehicleId: "vehicle-1", arrivalKm: 1300, finalTripDistance: 1200, plannedFreightIds: ["freight-1"] },
    }];
    const result = await syncOfflineQueue("user-1", () => false);
    expect(result?.errors).toBe(1);
    expect(offlineState.queue).toHaveLength(1);
  });

  it("preserva encerramento sem tripId antes de consultar o banco", async () => {
    offlineState.queue = [makeFinishTripAction("00000000-0000-4000-8000-000000000021", { tripId: "" })];

    const result = await syncOfflineQueue("user-1", () => false);

    expect(result?.errors).toBe(1);
    expect(sharedMocks.fromMock).not.toHaveBeenCalled();
    expect(offlineState.queue).toHaveLength(1);
  });

  it("preserva encerramento com chave offline inválida", async () => {
    offlineState.queue = [makeFinishTripAction("not-a-uuid")];

    const result = await syncOfflineQueue("user-1", () => false);

    expect(result?.errors).toBe(1);
    expect(sharedMocks.fromMock).not.toHaveBeenCalled();
    expect(offlineState.queue).toHaveLength(1);
  });

  it("preserva encerramento se o veículo da viagem mudou", async () => {
    seedFinishTripVehicle();
    offlineState.queue = [makeFinishTripAction("00000000-0000-4000-8000-000000000022", { vehicleId: "vehicle-other" })];

    const result = await syncOfflineQueue("user-1", () => false);

    expect(result?.errors).toBe(1);
    expect(offlineState.queue).toHaveLength(1);
    expect(sharedMocks.rpcMock).not.toHaveBeenCalled();
  });

  it("não reproduz fila antiga sem confirmação dos trechos planejados", async () => {
    seedFinishTripVehicle();
    const action = makeFinishTripAction("00000000-0000-4000-8000-000000000023");
    delete action.payload.plannedFreightIds;
    offlineState.queue = [action];

    const result = await syncOfflineQueue("user-1", () => false);

    expect(result?.errors).toBe(1);
    expect(offlineState.queue).toHaveLength(1);
    expect(sharedMocks.rpcMock).not.toHaveBeenCalled();
  });

  it("rejeita lista de trechos planejados com identificadores inválidos", async () => {
    seedFinishTripVehicle();
    offlineState.queue = [makeFinishTripAction("00000000-0000-4000-8000-000000000024", { plannedFreightIds: [42] })];

    const result = await syncOfflineQueue("user-1", () => false);

    expect(result?.errors).toBe(1);
    expect(offlineState.queue).toHaveLength(1);
    expect(sharedMocks.rpcMock).not.toHaveBeenCalled();
  });

  it("não reproduz fila antiga sem identificação do frete ativo", async () => {
    seedFinishTripVehicle();
    dbState.freights[0].status = "in_progress";
    const action = makeFinishTripAction("00000000-0000-4000-8000-000000000025");
    delete action.payload.activeFreightId;
    offlineState.queue = [action];

    const result = await syncOfflineQueue("user-1", () => false);

    expect(result?.errors).toBe(1);
    expect(offlineState.queue).toHaveLength(1);
    expect(sharedMocks.rpcMock).not.toHaveBeenCalled();
  });

  it("preserva encerramento com snapshot incompleto ou KM inválido", async () => {
    seedFinishTripVehicle();
    offlineState.queue = [makeFinishTripAction("00000000-0000-4000-8000-000000000026", { expectedStartKm: "invalid" })];

    const incomplete = await syncOfflineQueue("user-1", () => false);
    expect(incomplete?.errors).toBe(1);
    expect(offlineState.queue).toHaveLength(1);

    offlineState.queue = [makeFinishTripAction("00000000-0000-4000-8000-000000000027", { arrivalKm: "invalid" })];
    const invalidKm = await syncOfflineQueue("user-1", () => false);
    expect(invalidKm?.errors).toBe(1);
    expect(offlineState.queue).toHaveLength(1);
    expect(sharedMocks.rpcMock).not.toHaveBeenCalled();
  });

  it("mantém encerramento na fila quando a RPC não confirma status aplicado", async () => {
    seedFinishTripVehicle();
    sharedMocks.rpcMock.mockResolvedValue({ data: { status: "conflict" }, error: null });
    offlineState.queue = [makeFinishTripAction("00000000-0000-4000-8000-000000000028")];

    const result = await syncOfflineQueue("user-1", () => false);

    expect(result?.errors).toBe(1);
    expect(offlineState.queue).toHaveLength(1);
    expect(sharedMocks.rpcMock).toHaveBeenCalledTimes(1);
  });

  it("calcula a distância final e reaproveita createdAt quando a fila não tem snapshot completo", async () => {
    seedFinishTripVehicle();
    dbState.freights[0].status = "in_progress";
    sharedMocks.rpcMock.mockResolvedValue({ data: { status: "applied" }, error: null });
    offlineState.queue = [makeFinishTripAction("00000000-0000-4000-8000-000000000029", {
      plannedFreightIds: [],
      activeFreightId: "freight-1",
      finalTripDistance: undefined,
      finishedAt: undefined,
    })];

    const result = await syncOfflineQueue("user-1", () => false);
    const args = sharedMocks.rpcMock.mock.calls[0][1] as Record<string, unknown>;

    expect(result?.errors).toBe(0);
    expect(args.p_final_trip_distance).toBe(1200);
    expect(args.p_finished_at).toBe("2026-12-03T10:00:00.000Z");
    expect(offlineState.queue).toHaveLength(0);
  });

  it("mantém o instante original do encerramento após falha de odômetro", async () => {
    dbState.vehicles = [{ id: "vehicle-1", user_id: "user-1", current_km: 100 }];
    offlineState.failOdometerUpdate = true;
    const finishedAt = "2026-12-03T10:00:00.000Z";
    offlineState.queue = [{
      id: "00000000-0000-4000-8000-000000000013", type: "finishTrip", createdAt: finishedAt,
      payload: { tripId: "trip-1", vehicleId: "vehicle-1", arrivalKm: 1300, finalTripDistance: 1200, plannedFreightIds: ["freight-1"] },
    }];
    await syncOfflineQueue("user-1", () => false);
    expect(dbState.trips[0].finished_at).toBeNull();
    expect(dbState.trips[0].status).toBe("open");
    expect(offlineState.queue).toHaveLength(1);
    offlineState.failOdometerUpdate = false;
    await syncOfflineQueue("user-1", () => false);
    expect(dbState.trips[0].finished_at).toBe(finishedAt);
    expect(dbState.vehicles[0].current_km).toBe(1300);
    expect(offlineState.queue).toHaveLength(0);
  });

  it("mantém a ordem dos encerramentos da mesma viagem sem frete ativo", async () => {
    offlineState.online = false;
    offlineState.failOdometerUpdate = true;
    dbState.vehicles = [{ id: "vehicle-1", user_id: "user-1", current_km: 100 }];
    offlineState.queue = [1200, 1300].map((arrivalKm) => ({
      id: arrivalKm === 1200 ? "00000000-0000-4000-8000-000000000014" : "00000000-0000-4000-8000-000000000015",
      type: "finishTrip",
      payload: {
        tripId: "trip-1", vehicleId: "vehicle-1",
        arrivalKm, finalTripDistance: arrivalKm - 100, plannedFreightIds: ["freight-1"],
      },
    }));
    const { unmount } = await renderApp();

    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(offlineState.odometerUpdateAttempts).toBe(1);
    expect(offlineState.queue.map(({ id }) => id)).toEqual([
      "00000000-0000-4000-8000-000000000014",
      "00000000-0000-4000-8000-000000000015",
    ]);
    expect(dbState.trips[0].status).toBe("open");
    expect(dbState.trips[0].estimated_distance).toBe(0);

    await act(async () => {
      offlineState.failOdometerUpdate = false;
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(offlineState.queue).toHaveLength(1));
    expect(dbState.trips[0].status).toBe("finished");
    expect(dbState.trips[0].estimated_distance).toBe(1100);
    expect(dbState.vehicles[0].current_km).toBe(1200);
    unmount();
  });

  it("preserva uma operação desconhecida e continua o replay das despesas válidas", async () => {
    offlineState.online = false;
    dbState.expenses = [{ id: "expense-1", user_id: "user-1", trip_id: "trip-1", value: 15 }];
    dbState.personal_expenses = [{ id: "personal-old", user_id: "user-1", value: 20 }];
    offlineState.queue = [
      { id: "unknown", type: "unknown", payload: {} },
      { id: "delete-expense", type: "deleteExpense", payload: { id: "expense-1" } },
      { id: "add-personal", type: "addPersonalExpense", payload: { value: 30 } },
      { id: "delete-personal", type: "deletePersonalExpense", payload: { id: "personal-old" } },
    ];
    const { unmount } = await renderApp();

    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(dbState.expenses).toHaveLength(0);
    expect(dbState.personal_expenses.map(({ value }) => value)).toEqual([30]);
    expect(offlineState.queue.map(({ id }) => id)).toEqual(["unknown"]);
    unmount();
  });

  it("salva a revisão offline e avisa quando a rota atualizada não pode ser estimada", async () => {
    offlineState.online = false;
    sharedMocks.refreshRouteDistanceCacheMock.mockResolvedValue({
      distanceKm: null, reason: "Rota indisponível",
    });
    offlineState.queue = [{
      id: "edit-route",
      type: "updateFreight",
      payload: {
        tripId: "trip-1", freightId: "freight-1", origin: "Origem antiga", destination: "Novo destino",
      },
    }];
    const { unmount } = await renderApp();

    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(dbState.freights[0]).toMatchObject({ destination: "Novo destino", estimated_distance: 0 });
    expect(dbState.trips[0].estimated_distance).toBe(0);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(expect.objectContaining({
      description: "Um frete foi salvo, mas a previsão da rota ainda está em ajuste.",
    }));
    expect(offlineState.queue).toHaveLength(0);
    unmount();
  });

  it("força nova tentativa de rota na revisão mesmo sem mudar origem e destino", async () => {
    sharedMocks.refreshRouteDistanceCacheMock.mockResolvedValue({
      distanceKm: 640,
      reason: null,
      source: "provider",
    });

    const { app, unmount } = await renderApp();

    await app.updateFreight(
      "trip-1",
      "freight-1",
      {
        origin: "Origem antiga",
        destination: "Destino antigo",
        kmInitial: 150,
        grossValue: 2000,
        commissionPercent: 12,
      amountReceived: 0,
      },
      { forceRouteRefresh: true },
    );

    expect(sharedMocks.refreshRouteDistanceCacheMock).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: "Origem antiga",
        destination: "Destino antigo",
      }),
    );
    expect(dbState.freights[0]).toMatchObject({
      origin: "Origem antiga",
      destination: "Destino antigo",
      estimated_distance: 640,
    });
    unmount();
  }, 15000);

  it("persiste frete com novos dados quando a distância falha, mostra feedback de aviso", async () => {
    sharedMocks.refreshRouteDistanceCacheMock.mockResolvedValue({
      distanceKm: null,
      reason: "Geocodificação falhou",
      originQueryUsed: "Nova origem",
      destinationQueryUsed: "Novo destino",
      source: "provider",
    });

    const { app, unmount } = await renderApp();

    await app.updateFreight("trip-1", "freight-1", {
      origin: "Nova origem",
      destination: "Novo destino",
      kmInitial: 150,
      grossValue: 2000,
      commissionPercent: 12,
    amountReceived: 0,
    });

    expect(dbState.freights[0]).toMatchObject({
      origin: "Nova origem",
      destination: "Novo destino",
      estimated_distance: 500,
    });
    expect(
      operations.updates.find((entry) => entry.table === "freights"),
    ).toBeDefined();
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Previsão ainda em ajuste",
        description: expect.stringContaining(
          "Rota salva, mas a previsão ainda não foi liberada",
        ),
        variant: "notice",
      }),
    );
    unmount();
  }, 15000);

  it("sincroniza frete criado offline, resolve distância e atualiza a viagem pela soma", async () => {
    sharedMocks.getRouteDistanceDiagnosticWithCacheMock.mockResolvedValue({
      distanceKm: 320,
      reason: null,
      source: "provider",
    });

    offlineState.online = false;
    const { app, unmount } = await renderApp();

    await app.addFreight("trip-1", {
      origin: "Curitiba",
      destination: "Joinville",
      kmInitial: 100,
      grossValue: 2400,
      commissionPercent: 10,
    amountReceived: 0,
    });

    expect(offlineState.queue).toHaveLength(1);
    expect(
      operations.inserts.find((entry) => entry.table === "freights"),
    ).toBeUndefined();

    offlineState.online = true;
    window.dispatchEvent(new Event("online"));

    await waitFor(() => {
      expect(dbState.freights).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            origin: "Curitiba",
            destination: "Joinville",
            estimated_distance: 320,
          }),
        ]),
      );
    });

    expect(operations.updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          table: "trips",
          values: expect.objectContaining({ estimated_distance: 820 }),
        }),
      ]),
    );
    expect(offlineState.queue).toHaveLength(0);
    unmount();
  }, 15000);

  it("não duplica frete quando o marcador de recálculo falha após a inclusão", async () => {
    offlineState.online = false;
    offlineState.queue = [{
      id: "retry-freight", type: "addFreight",
      payload: { trip_id: "trip-1", origin: "A", destination: "B", status: "planned" },
    }];
    sharedMocks.getRouteDistanceDiagnosticWithCacheMock.mockResolvedValue({
      distanceKm: 200, reason: null, source: "provider",
    });
    const { unmount } = await renderApp();
    const originalSetItem = Storage.prototype.setItem;
    const storage = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === "copiloto-offline-recalc:v2:user-1:retry-freight") throw new Error("Armazenamento indisponível");
      originalSetItem.call(this, key, value);
    });
    try {
      await act(async () => {
        offlineState.online = true;
        window.dispatchEvent(new Event("online"));
      });
      expect(offlineState.queue).toHaveLength(1);
      expect(dbState.freights.filter(row => row.origin === "A")).toHaveLength(1);
    } finally {
      storage.mockRestore();
    }
    await act(async () => window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(offlineState.queue).toHaveLength(0));
    expect(dbState.freights.filter(row => row.origin === "A")).toHaveLength(1);
    expect(dbState.trips[0].estimated_distance).toBe(700);
    unmount();
  });

  it("reconhece uma despesa já inserida sem criar uma segunda linha", async () => {
    offlineState.online = false;
    dbState.expenses = [{ id: "expense-stable", user_id: "user-1", trip_id: "trip-1", value: 50 }];
    offlineState.queue = [{
      id: "retry-expense", type: "addExpense",
      payload: { id: "expense-stable", trip_id: "trip-1", value: 50 },
    }];
    const { unmount } = await renderApp();
    await act(async () => {
      offlineState.online = true;
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(offlineState.queue).toHaveLength(0));
    expect(dbState.expenses).toHaveLength(1);
    unmount();
  });

  it("cria frete com rota repetida usando o resultado vindo do cache sem refresh desnecessário", async () => {
    sharedMocks.getRouteDistanceDiagnosticWithCacheMock.mockResolvedValue({
      distanceKm: 500,
      reason: null,
      source: "cache",
    });

    const { app, unmount } = await renderApp();

    await app.addFreight("trip-1", {
      origin: "Origem antiga",
      destination: "Destino antigo",
      kmInitial: 200,
      grossValue: 1800,
      commissionPercent: 10,
    amountReceived: 0,
    });

    expect(
      sharedMocks.getRouteDistanceDiagnosticWithCacheMock,
    ).toHaveBeenCalledWith({
      origin: "Origem antiga",
      destination: "Destino antigo",
      userId: "user-1",
    });
    expect(sharedMocks.refreshRouteDistanceCacheMock).not.toHaveBeenCalled();
    expect(dbState.freights).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          origin: "Origem antiga",
          destination: "Destino antigo",
          estimated_distance: 500,
        }),
      ]),
    );
    unmount();
  }, 15000);

  it("confirma frete salvo mesmo quando o odômetro falha e retoma apenas o recálculo", async () => {
    dbState.vehicles = [{ id: "vehicle-1", user_id: "user-1", current_km: 50 }];
    dbState.freights[0].status = "in_progress";
    offlineState.failOdometerUpdate = true;
    sharedMocks.getRouteDistanceDiagnosticWithCacheMock.mockResolvedValue({
      distanceKm: 275,
      reason: null,
      source: "provider",
    });

    const { app, unmount } = await renderApp();
    await act(async () => {
      await expect(app.addFreight("trip-1", {
        origin: "Londrina",
        destination: "Maringá",
        kmInitial: 220,
        grossValue: 1700,
        commissionPercent: 10,
        amountReceived: 0,
      })).resolves.toBeDefined();
    });

    expect(operations.inserts.filter(entry => entry.table === "freights")).toHaveLength(1);
    expect(dbState.trips[0].estimated_distance).toBe(775);
    expect(getOfflineRecalculations("user-1")).toHaveLength(1);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(expect.objectContaining({
      title: "Frete salvo, atualização pendente",
    }));
    await waitFor(() => expect(offlineState.odometerUpdateAttempts).toBe(2));

    await act(async () => {
      offlineState.failOdometerUpdate = false;
      window.dispatchEvent(new Event("online"));
    });

    await waitFor(() => {
      expect(dbState.vehicles[0].current_km).toBe(100);
      expect(getOfflineRecalculations("user-1")).toHaveLength(0);
    });
    expect(operations.inserts.filter(entry => entry.table === "freights")).toHaveLength(1);
    unmount();
  });

  it("cria frete com rota inédita via provider e atualiza a viagem corretamente", async () => {
    sharedMocks.getRouteDistanceDiagnosticWithCacheMock.mockResolvedValue({
      distanceKm: 275,
      reason: null,
      source: "provider",
    });

    const { app, unmount } = await renderApp();

    await app.addFreight("trip-1", {
      origin: "Londrina",
      destination: "Maringá",
      kmInitial: 220,
      grossValue: 1700,
      commissionPercent: 10,
    amountReceived: 0,
    });

    expect(dbState.freights).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          origin: "Londrina",
          destination: "Maringá",
          estimated_distance: 275,
        }),
      ]),
    );
    expect(operations.updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          table: "trips",
          values: expect.objectContaining({ estimated_distance: 775 }),
        }),
      ]),
    );
    unmount();
  }, 15000);

  it("resume múltiplas falhas de rota no sync offline, sincroniza os fretes e mantém distância zero quando necessário", async () => {
    sharedMocks.getRouteDistanceDiagnosticWithCacheMock
      .mockResolvedValueOnce({
        distanceKm: null,
        reason: "Sem resultado para A",
        originQueryUsed: "A",
        destinationQueryUsed: "B",
        source: "provider",
      })
      .mockResolvedValueOnce({
        distanceKm: null,
        reason: "Sem resultado para C",
        originQueryUsed: "C",
        destinationQueryUsed: "D",
        source: "provider",
      });

    offlineState.queue = [
      {
        id: "queued-1",
        type: "addFreight",
        payload: {
          trip_id: "trip-1",
          origin: "A",
          destination: "B",
          km_initial: 150,
          km_final: 0,
          gross_value: 1000,
          commission_percent: 10,
          commission_value: 100,
          status: "planned",
          estimated_distance: 0,
        },
      },
      {
        id: "queued-2",
        type: "addFreight",
        payload: {
          trip_id: "trip-1",
          origin: "C",
          destination: "D",
          km_initial: 180,
          km_final: 0,
          gross_value: 1100,
          commission_percent: 10,
          commission_value: 110,
          status: "planned",
          estimated_distance: 0,
        },
      },
    ];

    const { app, unmount } = await renderApp();
    expect(app).toBeTruthy();

    window.dispatchEvent(new Event("online"));

    await waitFor(() => {
      expect(dbState.freights).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            origin: "A",
            destination: "B",
            estimated_distance: 0,
          }),
          expect.objectContaining({
            origin: "C",
            destination: "D",
            estimated_distance: 0,
          }),
        ]),
      );
    });

    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Sincronização parcial",
        description: expect.stringContaining(
          "2 fretes foram salvos e ainda têm rota em ajuste",
        ),
        variant: "notice",
      }),
    );
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Dados sincronizados",
      }),
    );
    expect(offlineState.queue).toHaveLength(0);
    unmount();
  }, 15000);
});

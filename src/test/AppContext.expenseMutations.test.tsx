import React from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProvider } from "@/context/AppContext";
import { useApp } from "@/context/app-context";
import { projectExpenseChanges } from "@/lib/pendingExpenseChanges";

const offlineState = vi.hoisted(() => ({
  queue: [] as Array<{
    id: string;
    type: string;
    payload: Record<string, unknown>;
  }>,
  online: true,
}));

const sharedMocks = vi.hoisted(() => ({
  toastMock: vi.fn(),
  fromMock: vi.fn(),
}));

const dbErrors = vi.hoisted(() => ({
  trips_delete: null as string | null,
  expenses_insert: null as string | null,
  personal_expenses_insert: null as string | null,
  expenses_update: null as string | null,
  personal_expenses_update: null as string | null,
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

vi.mock("@/lib/fieldValidation", () => ({
  getKmBounds: vi.fn((kms: unknown) => kms),
  getNumericWarnings: vi.fn().mockReturnValue([]),
  validateKmByContext: vi.fn().mockReturnValue({ isValid: true, warnings: [] }),
  validatePercent: vi.fn().mockReturnValue({ isValid: true }),
  validatePositiveNumber: vi.fn().mockReturnValue({ isValid: true }),
}));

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
      payload: action.type === "addExpense" ? {...action.payload,id:`record-${offlineState.queue.length + 1}`} : action.payload,
    });
    window.dispatchEvent(new CustomEvent("copiloto-offline-queue-enqueued", { detail: "user-1" }));
  },
  ensureOfflineRecordId: async (action: {payload: Record<string,unknown>}) => String(action.payload.id),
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
      current_km: 100,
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
    {
      id: "trip-finished",
      user_id: "user-1",
      vehicle_id: "vehicle-1",
      status: "finished",
      created_at: "2026-03-01T10:00:00.000Z",
      finished_at: "2026-03-02T10:00:00.000Z",
      estimated_distance: 300,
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
  dbState.expenses = [
    {
      id: "expense-1",
      user_id: "user-1",
      trip_id: "trip-1",
      category: "pedagio",
      description: "Pedágio",
      value: 100,
      date: "2026-03-22",
      receipt_url: null,
    },
  ];
  dbState.fuelings = [];
  dbState.maintenance_services = [];
  dbState.personal_expenses = [];
  dbState.profiles = [{ user_id: "user-1", personal_expenses_enabled: true }];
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
    mode: "select" as "select" | "update" | "delete",
    updateValues: null as Row | null,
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
    if (state.mode === "update" && table === "expenses" && dbErrors.expenses_update) {
      return { data: [], error: { message: dbErrors.expenses_update } };
    }
    if (state.mode === "update" && table === "personal_expenses" && dbErrors.personal_expenses_update) {
      return { data: [], error: { message: dbErrors.personal_expenses_update } };
    }
    if (state.mode === "delete" && table === "trips" && dbErrors.trips_delete) {
      return { data: [], error: { message: dbErrors.trips_delete } };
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
    insert: vi.fn(async (values: Row | Row[]) => {
      if (table === "expenses" && dbErrors.expenses_insert) {
        return { data: [], error: { message: dbErrors.expenses_insert } };
      }
      if (table === "personal_expenses" && dbErrors.personal_expenses_insert) {
        return { data: [], error: { message: dbErrors.personal_expenses_insert } };
      }
      const arr = (Array.isArray(values) ? values : [values]).map((v, i) => ({
        id: v.id ?? `${table}-${dbState[table].length + i + 1}`,
        created_at: v.created_at ?? now,
        ...v,
      }));
      dbState[table].push(...arr);
      return { data: arr, error: null };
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
      const result = await executeSelect();
      return result.data[0]
        ? { data: result.data[0], error: null }
        : { data: null, error: { message: "Not found" } };
    }),
    then: (
      resolve: (value: { data: Row[]; error: null | { message: string } }) => unknown,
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
  return { get app() { return captured!; }, unmount: rendered.unmount };
}

const expensePayload = () => ({
  category: "pedagio" as const,
  description: "Pedágio SP",
  value: 50,
  date: "2026-03-22",
});

describe("AppContext expense mutations", () => {
  beforeEach(() => {
    seedDb();
    offlineState.queue = [];
    offlineState.online = true;
    sharedMocks.toastMock.mockReset();
    sharedMocks.fromMock.mockClear();
    dbErrors.trips_delete = null;
    dbErrors.expenses_insert = null;
    dbErrors.personal_expenses_insert = null;
    dbErrors.expenses_update = null;
    dbErrors.personal_expenses_update = null;
  });

  afterEach(() => {
    vi.clearAllMocks();
    cleanup();
  });

  it("addExpense offline enfileira", async () => {
    offlineState.online = false;
    const { app, unmount } = await renderApp();
    await app.addExpense("trip-1", expensePayload());
    expect(offlineState.queue).toHaveLength(1);
    expect(offlineState.queue[0].type).toBe("addExpense");
    unmount();
  });

  it("mostra inclusão imediatamente, reconcilia pelo mesmo ID e não duplica no replay", async () => {
    const view = await renderApp();
    offlineState.online = false;
    await act(async () => { await view.app.addExpense("trip-1",expensePayload()); });
    const id = offlineState.queue[0].payload.id;
    const trip = view.app.data.trips.find(t => t.id === "trip-1")!;
    const pending = projectExpenseChanges(trip.expenses,view.app.pendingExpenseChanges ?? [],trip.id);
    expect(pending.visible).toHaveLength(2);
    expect(pending.visible.find(e => e.id === id)?.description).toBe("Pedágio SP");
    expect(pending.addedIds.has(String(id))).toBe(true);
    expect(dbState.expenses).toHaveLength(1);
    expect(projectExpenseChanges([],view.app.pendingExpenseChanges ?? [],"other-trip").visible).toEqual([]);
    offlineState.online = true;
    await act(async () => {window.dispatchEvent(new Event("online"));});
    await waitFor(() => expect(view.app.pendingExpenseChanges).toHaveLength(0));
    const confirmed = view.app.data.trips.find(t => t.id === "trip-1")!.expenses;
    expect(confirmed.filter(e => e.id === id)).toHaveLength(1);
    expect(dbState.expenses.filter(e => e.id === id)).toHaveLength(1);
    expect(confirmed).toHaveLength(2);
    view.unmount();
  });

  it("addExpense online persiste e mostra sucesso", async () => {
    const beforeCount = dbState.expenses.length;
    const { app, unmount } = await renderApp();
    await app.addExpense("trip-1", expensePayload());
    expect(dbState.expenses.length).toBeGreaterThan(beforeCount);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Despesa salva" }),
    );
    unmount();
  });

  it("addExpense online com erro do Supabase não anuncia sucesso", async () => {
    dbErrors.expenses_insert = "RLS bloqueou";
    const beforeCount = dbState.expenses.length;
    const { app, unmount } = await renderApp();

    await app.addExpense("trip-1", expensePayload());

    expect(dbState.expenses.length).toBe(beforeCount);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Não foi possível salvar a despesa",
        variant: "destructive",
      }),
    );
    expect(sharedMocks.toastMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: "Despesa salva" }),
    );
    unmount();
  });

  it("updateExpense offline enfileira", async () => {
    offlineState.online = false;
    const { app, unmount } = await renderApp();
    await app.updateExpense("trip-1", "expense-1", expensePayload());
    expect(offlineState.queue).toHaveLength(1);
    expect(offlineState.queue[0].type).toBe("updateExpense");
    unmount();
  });

  it("publica edição pendente imediatamente, mantém dados confirmados e reconcilia após replay", async () => {
    const view = await renderApp();
    offlineState.online = false;
    await act(async () => { await view.app.updateExpense("trip-1", "expense-1", expensePayload()); });
    const confirmed = view.app.data.trips.find(t => t.id === "trip-1")!.expenses;
    expect(confirmed[0].value).toBe(100);
    expect(projectExpenseChanges(confirmed, view.app.pendingExpenseChanges ?? []).visible[0].value).toBe(50);
    expect(view.app.pendingExpenseChanges).toHaveLength(1);
    expect(dbState.expenses[0].value).toBe(100);

    offlineState.online = true;
    await expect(view.app.deleteExpense("trip-1", "expense-1")).rejects.toThrow("aguardando sincronização");
    expect(offlineState.queue).toHaveLength(1);
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(view.app.pendingExpenseChanges).toHaveLength(0));
    expect(view.app.data.trips.find(t => t.id === "trip-1")!.expenses[0].value).toBe(50);
    expect(dbState.expenses[0].value).toBe(50);
  });

  it("remove despesa da lista após enfileirar e só libera projeção após atualização confirmada", async () => {
    const view = await renderApp();
    offlineState.online = false;
    await act(async () => { await view.app.deleteExpense("trip-1", "expense-1"); });
    const trip = view.app.data.trips.find(t => t.id === "trip-1")!;
    const projection = projectExpenseChanges(trip.expenses, view.app.pendingExpenseChanges ?? []);
    expect(projection.visible).toHaveLength(0);
    expect(projection.deleted.map(e => e.id)).toEqual(["expense-1"]);
    expect(dbState.expenses).toHaveLength(1);
    offlineState.online = true;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(view.app.pendingExpenseChanges).toHaveLength(0));
    expect(view.app.data.trips.find(t => t.id === "trip-1")!.expenses).toHaveLength(0);
  });

  it("preserva a edição pendente quando o replay falha", async () => {
    const view = await renderApp();
    offlineState.online = false;
    await act(async () => { await view.app.updateExpense("trip-1", "expense-1", expensePayload()); });
    dbErrors.expenses_update = "RLS bloqueou";
    offlineState.online = true;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(sharedMocks.toastMock).toHaveBeenCalledWith(expect.objectContaining({title:"Sincronização parcial"})));
    expect(offlineState.queue).toHaveLength(1);
    expect(view.app.pendingExpenseChanges).toHaveLength(1);
    expect(dbState.expenses[0].value).toBe(100);
  });

  it("updateExpense com erro do Supabase mostra toast de erro", async () => {
    dbErrors.expenses_update = "RLS bloqueou";
    const originalValue = (dbState.expenses.find((e) => e.id === "expense-1") as Row)?.value;
    const { app, unmount } = await renderApp();
    await app.updateExpense("trip-1", "expense-1", { ...expensePayload(), value: 999 });
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    const expense = dbState.expenses.find((e) => e.id === "expense-1") as Row;
    expect(expense.value).toBe(originalValue);
    unmount();
  });

  it("updateExpense sucesso atualiza e mostra toast", async () => {
    const { app, unmount } = await renderApp();
    await app.updateExpense("trip-1", "expense-1", { ...expensePayload(), value: 200 });
    const expense = dbState.expenses.find((e) => e.id === "expense-1") as Row;
    expect(expense.value).toBe(200);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Despesa atualizada" }),
    );
    unmount();
  });

  it("updatePersonalExpense com erro do Supabase mostra toast de erro", async () => {
    dbState.personal_expenses.push({
      id: "pe-1",
      user_id: "user-1",
      trip_id: "trip-1",
      category: "banho",
      description: "Banho",
      value: 30,
      date: "2026-03-22",
    });
    dbErrors.personal_expenses_update = "DB error";

    const { app, unmount } = await renderApp();
    await app.updatePersonalExpense("trip-1", "pe-1", {
      category: "banho",
      description: "Banho",
      value: 999,
      date: "2026-03-22",
    });
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    unmount();
  });

  it("clearHistory com viagens finalizadas remove em lote", async () => {
    dbState.trips.push({
      id: "trip-finished-2",
      user_id: "user-1",
      vehicle_id: "vehicle-1",
      status: "finished",
      created_at: "2026-03-03T10:00:00.000Z",
      finished_at: "2026-03-04T10:00:00.000Z",
      estimated_distance: 200,
    });

    const { app, unmount } = await renderApp();
    await app.clearHistory();

    const remaining = dbState.trips;
    expect(remaining.every((t) => t.status !== "finished")).toBe(true);
    expect(remaining.some((t) => t.status === "open")).toBe(true);
    unmount();
  });

  it("clearHistory sem finalizadas não faz requisição de delete", async () => {
    dbState.trips = dbState.trips.filter((t) => t.status !== "finished");

    const { app, unmount } = await renderApp();
    const tripsBefore = dbState.trips.length;
    await app.clearHistory();
    expect(dbState.trips.length).toBe(tripsBefore);
    unmount();
  });

  it("clearHistory com erro do Supabase mostra toast de erro", async () => {
    dbErrors.trips_delete = "Permissão negada";

    const { app, unmount } = await renderApp();
    await app.clearHistory();
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.stringMatching(/histórico/i),
        variant: "destructive",
      }),
    );
    unmount();
  });

  it("deleteExpense offline enfileira", async () => {
    offlineState.online = false;
    const { app, unmount } = await renderApp();
    await app.deleteExpense("trip-1", "expense-1");
    expect(offlineState.queue).toHaveLength(1);
    expect(offlineState.queue[0].type).toBe("deleteExpense");
    unmount();
  });

  it("deleteExpense online exclui", async () => {
    const { app, unmount } = await renderApp();
    await app.deleteExpense("trip-1", "expense-1");
    expect(dbState.expenses.find((e) => e.id === "expense-1")).toBeUndefined();
    unmount();
  });

  it("deleteExpense online de registro inexistente mostra toast de falha", async () => {
    const beforeCount = dbState.expenses.length;
    const { app, unmount } = await renderApp();
    await app.deleteExpense("trip-1", "expense-inexistente");
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    expect(dbState.expenses.length).toBe(beforeCount);
    unmount();
  });

  it("updateExpense online de registro inexistente mostra toast de falha", async () => {
    const { app, unmount } = await renderApp();
    await app.updateExpense("trip-1", "expense-inexistente", expensePayload());
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    unmount();
  });

  it("addExpense com valor inválido mostra toast de erro e não persiste", async () => {
    const { validatePositiveNumber } = await import("@/lib/fieldValidation");
    vi.mocked(validatePositiveNumber).mockReturnValueOnce({
      isValid: false,
      message: "Valor deve ser maior que zero",
    });

    const beforeCount = dbState.expenses.length;
    const { app, unmount } = await renderApp();
    await app.addExpense("trip-1", { ...expensePayload(), value: 0 });

    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    expect(dbState.expenses.length).toBe(beforeCount); // unchanged
    unmount();
  });

  it("addPersonalExpense offline enfileira", async () => {
    offlineState.online = false;
    const { app, unmount } = await renderApp();
    await app.addPersonalExpense("trip-1", {
      category: "banho",
      description: "Banho no posto",
      value: 30,
      date: "2026-03-22",
    });
    expect(offlineState.queue).toHaveLength(1);
    expect(offlineState.queue[0].type).toBe("addPersonalExpense");
    unmount();
  });

  it("addPersonalExpense online persiste e mostra sucesso", async () => {
    const before = dbState.personal_expenses.length;
    const { app, unmount } = await renderApp();
    await app.addPersonalExpense("trip-1", {
      category: "banho",
      description: "Banho no posto",
      value: 30,
      date: "2026-03-22",
    });
    expect(dbState.personal_expenses.length).toBeGreaterThan(before);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Gasto pessoal salvo" }),
    );
    unmount();
  });

  it("addPersonalExpense online com erro do Supabase não anuncia sucesso", async () => {
    dbErrors.personal_expenses_insert = "RLS bloqueou";
    const before = dbState.personal_expenses.length;
    const { app, unmount } = await renderApp();

    await app.addPersonalExpense("trip-1", {
      category: "banho",
      description: "Banho no posto",
      value: 30,
      date: "2026-03-22",
    });

    expect(dbState.personal_expenses.length).toBe(before);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Não foi possível salvar o gasto pessoal",
        variant: "destructive",
      }),
    );
    expect(sharedMocks.toastMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: "Gasto pessoal salvo" }),
    );
    unmount();
  });

  it("addPersonalExpense com valor inválido mostra erro e não persiste", async () => {
    const { validatePositiveNumber } = await import("@/lib/fieldValidation");
    vi.mocked(validatePositiveNumber).mockReturnValueOnce({
      isValid: false,
      message: "Valor inválido",
    });

    const before = dbState.personal_expenses.length;
    const { app, unmount } = await renderApp();
    await app.addPersonalExpense("trip-1", {
      category: "banho",
      description: "Banho",
      value: 0,
      date: "2026-03-22",
    });
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    expect(dbState.personal_expenses.length).toBe(before);
    unmount();
  });

  it("deletePersonalExpense offline enfileira", async () => {
    dbState.personal_expenses.push({
      id: "pe-offline",
      user_id: "user-1",
      trip_id: "trip-1",
      category: "alimentacao",
      description: "Almoço",
      value: 25,
      date: "2026-03-22",
    });

    offlineState.online = false;
    const { app, unmount } = await renderApp();
    await app.deletePersonalExpense("trip-1", "pe-offline");
    expect(offlineState.queue).toHaveLength(1);
    expect(offlineState.queue[0].type).toBe("deletePersonalExpense");
    unmount();
  });

  it("deletePersonalExpense online exclui", async () => {
    dbState.personal_expenses.push({
      id: "pe-del",
      user_id: "user-1",
      trip_id: "trip-1",
      category: "alimentacao",
      description: "Jantar",
      value: 40,
      date: "2026-03-22",
    });

    const { app, unmount } = await renderApp();
    await app.deletePersonalExpense("trip-1", "pe-del");
    expect(dbState.personal_expenses.find((p) => p.id === "pe-del")).toBeUndefined();
    unmount();
  });

  it("deletePersonalExpense online de registro inexistente mostra toast de falha", async () => {
    const before = dbState.personal_expenses.length;
    const { app, unmount } = await renderApp();

    await app.deletePersonalExpense("trip-1", "personal-expense-inexistente");

    expect(dbState.personal_expenses.length).toBe(before);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Não foi possível excluir o gasto pessoal",
        variant: "destructive",
      }),
    );
    unmount();
  });

  it("updatePersonalExpense offline enfileira", async () => {
    dbState.personal_expenses.push({
      id: "pe-upd",
      user_id: "user-1",
      trip_id: "trip-1",
      category: "alimentacao",
      description: "Café",
      value: 10,
      date: "2026-03-22",
    });

    offlineState.online = false;
    const { app, unmount } = await renderApp();
    await app.updatePersonalExpense("trip-1", "pe-upd", {
      category: "almoco_janta" as const,
      description: "Café da manhã",
      value: 15,
      date: "2026-03-22",
    });
    expect(offlineState.queue).toHaveLength(1);
    expect(offlineState.queue[0].type).toBe("updatePersonalExpense");
    unmount();
  });

  it("updatePersonalExpense online atualiza o gasto pessoal", async () => {
    dbState.personal_expenses.push({
      id: "pe-upd2",
      user_id: "user-1",
      trip_id: "trip-1",
      category: "alimentacao",
      description: "Almoço",
      value: 30,
      date: "2026-03-22",
    });

    const { app, unmount } = await renderApp();
    await app.updatePersonalExpense("trip-1", "pe-upd2", {
      category: "almoco_janta" as const,
      description: "Almoço atualizado",
      value: 35,
      date: "2026-03-22",
    });

    const pe = dbState.personal_expenses.find((p) => p.id === "pe-upd2");
    expect(pe?.value).toBe(35);
    unmount();
  });
});

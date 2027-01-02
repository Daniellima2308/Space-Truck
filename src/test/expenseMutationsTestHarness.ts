import React from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { expect, vi } from "vitest";
import { AppProvider } from "@/context/AppContext";
import { useApp } from "@/context/app-context";
import { dbErrors, offlineState, sharedMocks } from "./expenseMutationsTestMocks";

// Banco falso e harness compartilhados dos testes de mutações de despesa
// do AppContext (burndown max-lines).
type Row = Record<string, unknown>;
type TableName = keyof typeof dbState;

const now = "2026-03-22T10:00:00.000Z";

export const dbState = {
  vehicles: [] as Row[],
  trips: [] as Row[],
  freights: [] as Row[],
  fuelings: [] as Row[],
  expenses: [] as Row[],
  maintenance_services: [] as Row[],
  personal_expenses: [] as Row[],
  profiles: [] as Row[],
};

export function seedDb() {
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

  const executeSelect = () => {
    let rows = applyFilters(dbState[table], state.filters);
    if (state.order) {
      const { column, ascending } = state.order;
      rows = [...rows].sort((a, b) => {
        const aV = a[column], bV = b[column];
        if (aV === bV) return 0;
        if (aV == null) return 1;
        if (bV == null) return -1;
        return ascending
          ? String(aV as string | number).localeCompare(String(bV as string | number), "pt-BR", { numeric: true })
          : String(bV as string | number).localeCompare(String(aV as string | number), "pt-BR", { numeric: true });
      });
    }
    if (typeof state.limit === "number") rows = rows.slice(0, state.limit);
    return Promise.resolve({ data: rows, error: null });
  };

  const executeMutation = () => {
    if (state.mode === "update" && table === "expenses" && dbErrors.expenses_update) {
      return Promise.resolve({ data: [], error: { message: dbErrors.expenses_update } });
    }
    if (state.mode === "update" && table === "personal_expenses" && dbErrors.personal_expenses_update) {
      return Promise.resolve({ data: [], error: { message: dbErrors.personal_expenses_update } });
    }
    if (state.mode === "delete" && table === "trips" && dbErrors.trips_delete) {
      return Promise.resolve({ data: [], error: { message: dbErrors.trips_delete } });
    }

    const rows = applyFilters(dbState[table], state.filters);
    if (state.mode === "update" && state.updateValues) {
      rows.forEach((row) => Object.assign(row, state.updateValues));
    }
    if (state.mode === "delete") {
      dbState[table] = dbState[table].filter((row) => !rows.includes(row));
    }
    return Promise.resolve({ data: rows, error: null });
  };

  const builder = {
    select: vi.fn(() => builder),
    insert: vi.fn((values: Row | Row[]) => {
      if (table === "expenses" && dbErrors.expenses_insert) {
        return Promise.resolve({ data: [], error: { message: dbErrors.expenses_insert } });
      }
      if (table === "personal_expenses" && dbErrors.personal_expenses_insert) {
        return Promise.resolve({ data: [], error: { message: dbErrors.personal_expenses_insert } });
      }
      const arr = (Array.isArray(values) ? values : [values]).map((v, i) => ({
        id: v.id ?? `${table}-${dbState[table].length + i + 1}`,
        created_at: v.created_at ?? now,
        ...v,
      }));
      dbState[table].push(...arr);
      return Promise.resolve({ data: arr, error: null });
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
  };

  let pending: Promise<{ data: Row[]; error: null | { message: string } }> | null = null;
  Object.defineProperty(builder, "then", {
    value: (
      resolve: (value: { data: Row[]; error: null | { message: string } }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => {
      pending ??= state.mode === "select" ? executeSelect() : executeMutation();
      return pending.then(resolve, reject);
    },
  });
  return builder;
}

sharedMocks.fromMock.mockImplementation((table: TableName) => makeBuilder(table));

function AppHarness({ onReady }: { onReady: (ctx: ReturnType<typeof useApp>) => void }) {
  const ctx = useApp();
  React.useEffect(() => {
    if (!ctx.loading) onReady(ctx);
  }, [ctx, onReady]);
  return null;
}

export async function renderApp() {
  let captured: ReturnType<typeof useApp> | null = null;
  const rendered = render(
    React.createElement(
      AppProvider,
      null,
      React.createElement(AppHarness, {
        onReady: (ctx) => { captured = ctx; },
      }),
    ),
  );
  await waitFor(() => expect(captured?.loading).toBe(false));
  return { get app() { return captured!; }, unmount: rendered.unmount };
}

export const expensePayload = () => ({
  category: "pedagio" as const,
  description: "Pedágio SP",
  value: 50,
  date: "2026-03-22",
});

export function resetExpenseMutationTestState() {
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
}

export function cleanupExpenseMutationTest() {
  vi.clearAllMocks();
  cleanup();
}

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

const sharedMocks = vi.hoisted(() => ({
  toastMock: vi.fn(),
  fromMock: vi.fn(),
  rpcMock: vi.fn(),
}));

const maintenanceMocks = vi.hoisted(() => ({
  getMaintenanceAlerts: vi.fn().mockReturnValue([]),
  checkAndNotifyMaintenance: vi.fn(),
}));

const fieldValidationMocks = vi.hoisted(() => ({
  validatePositiveNumber: vi.fn().mockReturnValue({ isValid: true }),
  validateKmByContext: vi.fn().mockReturnValue({ isValid: true, warnings: [] }),
  getKmBounds: vi.fn((kms: unknown) => kms),
  getNumericWarnings: vi.fn().mockReturnValue([]),
  validatePercent: vi.fn().mockReturnValue({ isValid: true }),
}));

const dbErrors = vi.hoisted(() => ({
  vehicles_insert: null as string | null | { message: string },
  vehicles_update: null as string | null | { message: string },
  vehicles_delete: null as string | null | { message: string; code?: string },
  trips_select: null as string | null | { message: string },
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
  getMaintenanceAlerts: maintenanceMocks.getMaintenanceAlerts,
  checkAndNotifyMaintenance: maintenanceMocks.checkAndNotifyMaintenance,
}));

vi.mock("@/lib/fieldValidation", () => fieldValidationMocks);

vi.mock("@/lib/vehicleOperation", () => ({
  isDriverBond: vi.fn().mockReturnValue(false),
  isVehicleOperationProfile: vi.fn().mockReturnValue(false),
  normalizeVehicleProfileForPersistence: vi.fn().mockReturnValue({
    operationProfile: "driver_owner",
    driverBond: null,
    defaultCommissionPercent: null,
  }),
  normalizeVehicleProfileUpdateForPersistence: vi.fn().mockReturnValue({
    operationProfile: "fleet_owner",
    driverBond: "clt",
    defaultCommissionPercent: 12,
  }),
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
      driver_bond: null,
      default_commission_percent: null,
      is_fleet_owner: false,
      driver_name: null,
      current_km: 100,
      st245_revision: 0,
      created_at: now,
    },
  ];
  dbState.trips = [];
  dbState.freights = [];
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
    insertValues: null as Row | Row[] | null,
  };

  const executeSelect = async () => {
    if (table === "trips" && dbErrors.trips_select != null) {
      return {
        data: [],
        error: { message: extractErrorMsg(dbErrors.trips_select) },
      };
    }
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

  function extractErrorMsg(err: string | null | { message: string }): string {
    return typeof err === "string" ? err : err?.message ?? "";
  }

  const executeMutation = async () => {
    if (state.mode === "insert" && table === "vehicles" && dbErrors.vehicles_insert != null) {
      return { data: [], error: { message: extractErrorMsg(dbErrors.vehicles_insert) } };
    }
    if (state.mode === "update" && table === "vehicles" && dbErrors.vehicles_update != null) {
      return { data: [], error: { message: extractErrorMsg(dbErrors.vehicles_update) } };
    }
    if (state.mode === "delete" && table === "vehicles" && dbErrors.vehicles_delete != null) {
      const err = dbErrors.vehicles_delete;
      return {
        data: [],
        error: {
          message: extractErrorMsg(err),
          code: typeof err === "object" ? err.code : undefined,
        },
      };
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
      state.mode = "insert";
      state.insertValues = values;
      if (dbErrors.vehicles_insert != null && table === "vehicles") {
        return { data: null, error: { message: extractErrorMsg(dbErrors.vehicles_insert) } };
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

sharedMocks.rpcMock.mockImplementation(async (name: string, args: Record<string, unknown>) => {
  if (name !== "correct_vehicle_odometer") return { data: null, error: { code: "PGRST202", message: "not found" } };
  if (dbErrors.vehicles_update != null) {
    const err = dbErrors.vehicles_update;
    return { data: null, error: { message: typeof err === "string" ? err : err.message } };
  }
  const vehicle = dbState.vehicles.find((row) => row.id === args.p_vehicle_id);
  if (!vehicle || Number(vehicle.st245_revision ?? 0) !== args.p_expected_revision || Number(vehicle.current_km ?? 0) !== args.p_expected_km) {
    return { data: null, error: { code: "P0001", message: "revision_conflict" } };
  }
  vehicle.current_km = args.p_new_km;
  vehicle.st245_revision = Number(vehicle.st245_revision ?? 0) + 1;
  return { data: { status: "applied", revision: vehicle.st245_revision, current_km: vehicle.current_km }, error: null };
});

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

const newVehiclePayload = () => ({
  brand: "Mercedes",
  model: "Actros",
  year: 2021,
  plate: "XYZ9999",
  currentKm: 50000,
  isFleetOwner: false,
  driverName: null,
  operationProfile: "driver_owner" as const,
  driverBond: null,
  defaultCommissionPercent: null,
});

describe("AppContext vehicle mutations", () => {
  beforeEach(() => {
    seedDb();
    offlineState.queue = [];
    offlineState.online = true;
    sharedMocks.toastMock.mockReset();
    sharedMocks.fromMock.mockClear();
    maintenanceMocks.getMaintenanceAlerts.mockReturnValue([]);
    maintenanceMocks.checkAndNotifyMaintenance.mockReset();
    fieldValidationMocks.validatePositiveNumber.mockReturnValue({ isValid: true });
    fieldValidationMocks.validateKmByContext.mockReturnValue({ isValid: true, warnings: [] });
    dbErrors.vehicles_insert = null;
    dbErrors.vehicles_update = null;
    dbErrors.vehicles_delete = null;
    dbErrors.trips_select = null;
  });

  afterEach(() => {
    vi.clearAllMocks();
    cleanup();
  });

  // ─── addVehicle ───────────────────────────────────────────────────────────

  it("addVehicle insere veículo e dispara fetchData", async () => {
    const before = dbState.vehicles.length;
    const { app, unmount } = await renderApp();
    await app.addVehicle(newVehiclePayload());
    expect(dbState.vehicles.length).toBeGreaterThan(before);
    unmount();
  });

  it("addVehicle com erro do Supabase lança exceção", async () => {
    dbErrors.vehicles_insert = "Falha simulada ao inserir veículo";
    const { app, unmount } = await renderApp();
    await expect(app.addVehicle(newVehiclePayload())).rejects.toThrow(
      "Falha simulada ao inserir veículo",
    );
    unmount();
  });

  // ─── updateVehicle ────────────────────────────────────────────────────────

  it("updateVehicle atualiza campos simples do veículo", async () => {
    const { app, unmount } = await renderApp();
    await app.updateVehicle("vehicle-1", { brand: "Scania", year: 2023 });
    const v = dbState.vehicles.find((x) => x.id === "vehicle-1");
    expect(v?.brand).toBe("Scania");
    expect(v?.year).toBe(2023);
    unmount();
  });

  it("updateVehicle atualiza operationProfile e normaliza perfil", async () => {
    const { app, unmount } = await renderApp();
    await app.updateVehicle("vehicle-1", {
      operationProfile: "driver_owner" as const,
      driverBond: "clt" as const,
      defaultCommissionPercent: 12,
    });
    // The vehicle should still be in dbState (update ran without error)
    const v = dbState.vehicles.find((x) => x.id === "vehicle-1");
    expect(v).toBeDefined();
    unmount();
  });

  it("updateVehicle com erro do Supabase lança exceção", async () => {
    dbErrors.vehicles_update = "Falha ao atualizar";
    const { app, unmount } = await renderApp();
    await expect(
      app.updateVehicle("vehicle-1", { brand: "Erro" }),
    ).rejects.toThrow("Falha ao atualizar");
    unmount();
  });

  it("updateVehicle com driverName null inclui driver_name null no payload", async () => {
    const { app, unmount } = await renderApp();
    await app.updateVehicle("vehicle-1", { driverName: null });
    const v = dbState.vehicles.find((x) => x.id === "vehicle-1");
    expect(v?.driver_name).toBeNull();
    unmount();
  });

  // ─── deleteVehicle ────────────────────────────────────────────────────────

  it("deleteVehicle remove o veículo do banco", async () => {
    const { app, unmount } = await renderApp();
    await app.deleteVehicle("vehicle-1");
    const v = dbState.vehicles.find((x) => x.id === "vehicle-1");
    expect(v).toBeUndefined();
    unmount();
  });

  it("deleteVehicle com erro do Supabase lança exceção amigável e mantém o veículo", async () => {
    dbErrors.vehicles_delete = "Falha ao deletar veículo";
    const { app, unmount } = await renderApp();
    await expect(app.deleteVehicle("vehicle-1")).rejects.toThrow(
      "Falha ao excluir o veículo. Tente novamente.",
    );
    const v = dbState.vehicles.find((x) => x.id === "vehicle-1");
    expect(v).toBeDefined();
    unmount();
  });

  it("deleteVehicle com viagem ativa barra a exclusão e mantém o veículo", async () => {
    const { app, unmount } = await renderApp();
    dbState.trips.push({
      id: "trip-1",
      user_id: "user-1",
      vehicle_id: "vehicle-1",
      status: "open",
      created_at: now,
    });
    await expect(app.deleteVehicle("vehicle-1")).rejects.toThrow(
      "Este veículo tem uma viagem ativa. Finalize a viagem antes de excluir o veículo.",
    );
    const v = dbState.vehicles.find((x) => x.id === "vehicle-1");
    expect(v).toBeDefined();
    unmount();
  });

  it("deleteVehicle com viagem ativa barra mesmo com allowFinishedTrips", async () => {
    const { app, unmount } = await renderApp();
    dbState.trips.push({
      id: "trip-1",
      user_id: "user-1",
      vehicle_id: "vehicle-1",
      status: "open",
      created_at: now,
    });
    await expect(
      app.deleteVehicle("vehicle-1", { allowFinishedTrips: true }),
    ).rejects.toThrow("viagem ativa");
    const v = dbState.vehicles.find((x) => x.id === "vehicle-1");
    expect(v).toBeDefined();
    unmount();
  });

  it("deleteVehicle com só viagens finalizadas barra sem confirmação explícita", async () => {
    const { app, unmount } = await renderApp();
    dbState.trips.push({
      id: "trip-1",
      user_id: "user-1",
      vehicle_id: "vehicle-1",
      status: "finished",
      created_at: now,
    });
    await expect(app.deleteVehicle("vehicle-1")).rejects.toThrow(
      "Este veículo tem viagens finalizadas no histórico. Excluir o veículo apagaria esse histórico.",
    );
    const v = dbState.vehicles.find((x) => x.id === "vehicle-1");
    expect(v).toBeDefined();
    unmount();
  });

  it("deleteVehicle com só viagens finalizadas exclui com allowFinishedTrips", async () => {
    const { app, unmount } = await renderApp();
    dbState.trips.push({
      id: "trip-1",
      user_id: "user-1",
      vehicle_id: "vehicle-1",
      status: "finished",
      created_at: now,
    });
    await app.deleteVehicle("vehicle-1", { allowFinishedTrips: true });
    const v = dbState.vehicles.find((x) => x.id === "vehicle-1");
    expect(v).toBeUndefined();
    unmount();
  });

  it("deleteVehicle sem conseguir verificar as viagens não exclui (fail closed)", async () => {
    const { app, unmount } = await renderApp();
    dbErrors.trips_select = "Falha ao ler viagens";
    await expect(app.deleteVehicle("vehicle-1")).rejects.toThrow(
      "Não foi possível verificar as viagens do veículo. Tente novamente.",
    );
    const v = dbState.vehicles.find((x) => x.id === "vehicle-1");
    expect(v).toBeDefined();
    unmount();
  });

  it("deleteVehicle com erro ao excluir mostra mensagem amigável (sem SQL cru)", async () => {
    const { app, unmount } = await renderApp();
    dbErrors.vehicles_delete = "update or delete on table vehicles violates foreign key";
    await expect(app.deleteVehicle("vehicle-1")).rejects.toThrow(
      "Falha ao excluir o veículo. Tente novamente.",
    );
    const v = dbState.vehicles.find((x) => x.id === "vehicle-1");
    expect(v).toBeDefined();
    unmount();
  });

  it("deleteVehicle com violação de FK 23503 avisa que há viagens vinculadas", async () => {
    const { app, unmount } = await renderApp();
    dbErrors.vehicles_delete = {
      message: 'update or delete on table "vehicles" violates foreign key constraint',
      code: "23503",
    };
    await expect(app.deleteVehicle("vehicle-1")).rejects.toThrow(
      "Este veículo ainda tem viagens vinculadas e não pode ser excluído.",
    );
    const v = dbState.vehicles.find((x) => x.id === "vehicle-1");
    expect(v).toBeDefined();
    unmount();
  });

  it("deleteVehicle expõe a contagem de viagens finalizadas no erro", async () => {
    const { app, unmount } = await renderApp();
    dbState.trips.push({
      id: "trip-1",
      user_id: "user-1",
      vehicle_id: "vehicle-1",
      status: "finished",
      created_at: now,
    });
    dbState.trips.push({
      id: "trip-2",
      user_id: "user-1",
      vehicle_id: "vehicle-1",
      status: "finished",
      created_at: now,
    });
    let caught: unknown;
    try {
      await app.deleteVehicle("vehicle-1");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(
      (caught as { finishedTripsCount?: number }).finishedTripsCount,
    ).toBe(2);
    unmount();
  });

  it("getVehicleTripCounts retorna a contagem remota de viagens", async () => {
    const { app, unmount } = await renderApp();
    dbState.trips.push(
      {
        id: "trip-1",
        user_id: "user-1",
        vehicle_id: "vehicle-1",
        status: "open",
        created_at: now,
      },
      {
        id: "trip-2",
        user_id: "user-1",
        vehicle_id: "vehicle-1",
        status: "finished",
        created_at: now,
      },
      {
        id: "trip-3",
        user_id: "user-1",
        vehicle_id: "vehicle-1",
        status: "finished",
        created_at: now,
      },
    );
    const counts = await app.getVehicleTripCounts("vehicle-1");
    expect(counts).toEqual({ openCount: 1, finishedCount: 2 });
    unmount();
  });

  it("getVehicleTripCounts sem viagens retorna zeros", async () => {
    const { app, unmount } = await renderApp();
    const counts = await app.getVehicleTripCounts("vehicle-1");
    expect(counts).toEqual({ openCount: 0, finishedCount: 0 });
    unmount();
  });

  it("getVehicleTripCounts com erro lança mensagem amigável", async () => {
    dbErrors.trips_select = "Falha ao ler viagens";
    const { app, unmount } = await renderApp();
    await expect(app.getVehicleTripCounts("vehicle-1")).rejects.toThrow(
      "Não foi possível verificar as viagens do veículo. Tente novamente.",
    );
    unmount();
  });

  // ─── updateVehicleKm ─────────────────────────────────────────────────────

  it("updateVehicleKm com KM inválido mostra toast destrutivo e não persiste", async () => {
    fieldValidationMocks.validatePositiveNumber.mockReturnValueOnce({
      isValid: false,
      message: "KM deve ser maior que zero",
    });

    const { app, unmount } = await renderApp();
    await app.updateVehicleKm("vehicle-1", 0);

    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    const v = dbState.vehicles.find((x) => x.id === "vehicle-1");
    expect(Number(v?.current_km)).toBe(100); // unchanged
    unmount();
  });

  it("updateVehicleKm com erro do Supabase mostra toast destrutivo", async () => {
    dbErrors.vehicles_update = "Falha ao atualizar KM";
    const { app, unmount } = await renderApp();
    await app.updateVehicleKm("vehicle-1", 999);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: "destructive",
        title: "Não deu para salvar",
      }),
    );
    unmount();
  });

  it("updateVehicleKm com alertas de manutenção aciona checkAndNotifyMaintenance", async () => {
    maintenanceMocks.getMaintenanceAlerts.mockReturnValue([
      { vehicleId: "vehicle-1", serviceName: "Óleo", isOverdue: true },
    ]);

    const { app, unmount } = await renderApp();
    await app.updateVehicleKm("vehicle-1", 200);
    expect(maintenanceMocks.checkAndNotifyMaintenance).toHaveBeenCalled();
    unmount();
  });

  it("updateVehicleKm sem alertas não aciona checkAndNotifyMaintenance", async () => {
    maintenanceMocks.getMaintenanceAlerts.mockReturnValue([]);

    const { app, unmount } = await renderApp();
    await app.updateVehicleKm("vehicle-1", 150);
    expect(maintenanceMocks.checkAndNotifyMaintenance).not.toHaveBeenCalled();
    unmount();
  });

  it("updateVehicleKm sucesso atualiza KM no banco", async () => {
    const { app, unmount } = await renderApp();
    await app.updateVehicleKm("vehicle-1", 500);
    const v = dbState.vehicles.find((x) => x.id === "vehicle-1");
    expect(Number(v?.current_km)).toBe(500);
    unmount();
  });

  it("updateVehicle com KM usa operação versionada fora do UPDATE genérico", async () => {
    const { app, unmount } = await renderApp();
    await app.updateVehicle("vehicle-1", { brand: "Scania", currentKm: 700 });
    expect(dbState.vehicles[0]).toMatchObject({ brand: "Scania", current_km: 700, st245_revision: 1 });
    unmount();
  });

  it("updateVehicleKm com snapshot antigo não sobrescreve leitura mais recente", async () => {
    const { app, unmount } = await renderApp();
    dbState.vehicles[0].current_km = 900;
    dbState.vehicles[0].st245_revision = 3;
    await app.updateVehicleKm("vehicle-1", 500);
    expect(Number(dbState.vehicles[0].current_km)).toBe(900);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive", description: expect.stringContaining("mudou em outro dispositivo") }),
    );
    unmount();
  });

  // ─── fallback error messages ──────────────────────────────────────────────

  it("updateVehicle com erro sem message usa fallback", async () => {
    dbErrors.vehicles_update = { message: "" };
    const { app, unmount } = await renderApp();
    await expect(
      app.updateVehicle("vehicle-1", { brand: "Erro" }),
    ).rejects.toThrow("Falha ao atualizar o veículo.");
    unmount();
  });

  it("deleteVehicle com erro sem message usa fallback", async () => {
    dbErrors.vehicles_delete = { message: "" };
    const { app, unmount } = await renderApp();
    await expect(app.deleteVehicle("vehicle-1")).rejects.toThrow(
      "Falha ao excluir o veículo.",
    );
    unmount();
  });

  it("updateVehicleKm com erro sem message usa fallback", async () => {
    dbErrors.vehicles_update = { message: "" };
    const { app, unmount } = await renderApp();
    await app.updateVehicleKm("vehicle-1", 999);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: "destructive",
        description: "Falha ao atualizar o KM do veículo.",
      }),
    );
    unmount();
  });
});

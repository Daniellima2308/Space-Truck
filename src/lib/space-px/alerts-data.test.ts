import { describe, expect, it, vi } from "vitest";
import {
  alertTypeLabel,
  createAlert,
  deleteOwnAlert,
  fetchActiveAlerts,
  isUrgentAlertType,
  setAlertVerdict,
  urgentAlerts,
  validateAlertInput,
} from "./alerts-data";
import type { SpacePxDb } from "./communities";

function fakeDb(
  results: Record<string, { data?: unknown; error?: { message: string; code?: string } | null }>,
) {
  const calls: Array<{ table: string; op: string; values?: unknown }> = [];
  const db = {
    from(table: string) {
      const call = { table, op: "select", values: undefined as unknown };
      calls.push(call);
      const result = results[table] ?? { data: [], error: null };
      const builder: Record<string, unknown> = {
        select: vi.fn(() => builder),
        insert: vi.fn((values: unknown) => {
          call.op = "insert";
          call.values = values;
          return builder;
        }),
        update: vi.fn((values: unknown) => {
          call.op = "update";
          call.values = values;
          return builder;
        }),
        delete: vi.fn(() => {
          call.op = "delete";
          return builder;
        }),
        eq: vi.fn(() => builder),
        in: vi.fn(() => builder),
        is: vi.fn(() => builder),
        gt: vi.fn(() => builder),
        or: vi.fn(() => builder),
        order: vi.fn(() => builder),
        limit: vi.fn(() => builder),
        single: vi.fn(async () => ({
          data: Array.isArray(result.data) ? (result.data[0] ?? null) : (result.data ?? null),
          error: result.error ?? null,
        })),
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({ data: result.data ?? [], error: result.error ?? null }).then(resolve),
      };
      return builder;
    },
  };
  return { db: db as unknown as SpacePxDb, calls };
}

const now = new Date("2026-12-17T20:00:00.000Z");
const alert = {
  id: "aviso-1",
  author_id: "autor-1",
  type: "policia" as const,
  route: "BR-101",
  city: "Osório",
  latitude: null,
  longitude: null,
  location_label: "km 90",
  status: "ativo" as const,
  created_at: "2026-12-17T19:30:00.000Z",
  expires_at: null,
  last_confirmed_at: null,
};

describe("avisos da estrada (Fase 5)", () => {
  it("valida tipo e local em pt-BR", () => {
    expect(validateAlertInput({ type: "policia" })).toMatch(/onde/);
    expect(validateAlertInput({ type: "fila", route: "BR-116" })).toBeNull();
    expect(validateAlertInput({ type: "buraco", city: "x".repeat(81) })).toMatch(/longo/);
  });

  it("urgente é polícia e assalto", () => {
    expect(isUrgentAlertType("policia")).toBe(true);
    expect(isUrgentAlertType("assalto")).toBe(true);
    expect(isUrgentAlertType("fila")).toBe(false);
    expect(isUrgentAlertType("buraco")).toBe(false);
  });

  it("lista só aviso vivo: fila de 2h atrás expirou (1h), polícia de 30min fica", async () => {
    const expiredFila = {
      ...alert,
      id: "aviso-2",
      type: "fila" as const,
      created_at: "2026-12-17T18:00:00.000Z",
    };
    const { db } = fakeDb({
      space_px_alerts: { data: [alert, expiredFila] },
      space_px_profiles: { data: [] },
      space_px_alert_confirmations: {
        data: [
          { id: "c1", alert_id: "aviso-1", user_id: "eu", verdict: "ainda_la", created_at: now.toISOString() },
          { id: "c2", alert_id: "aviso-1", user_id: "outro", verdict: "ja_saiu", created_at: now.toISOString() },
        ],
      },
    });
    const loaded = await fetchActiveAlerts("eu", db, now);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].stillThereCount).toBe(1);
    expect(loaded[0].goneCount).toBe(1);
    expect(loaded[0].myVerdict).toBe("ainda_la");
    expect(urgentAlerts(loaded)).toHaveLength(1);
  });

  it("buraco confirmado há 1h segue vivo mesmo criado há 20h (12h sem confirmação)", async () => {
    const buraco = {
      ...alert,
      type: "buraco" as const,
      created_at: "2026-12-17T00:00:00.000Z",
      last_confirmed_at: "2026-12-17T19:00:00.000Z",
    };
    const { db } = fakeDb({ space_px_alerts: { data: [buraco] } });
    expect(await fetchActiveAlerts("eu", db, now)).toHaveLength(1);
  });

  it("criar aviso grava tipo e local limpos", async () => {
    const { db, calls } = fakeDb({ space_px_alerts: { data: alert } });
    await createAlert("eu", { type: "policia", route: " BR-101 ", city: " Osório " }, "aviso-1", db);
    const insert = calls.find((call) => call.op === "insert");
    expect(insert?.values).toMatchObject({ author_id: "eu", route: "BR-101", city: "Osório" });
  });

  it("veredito: novo insere, mesmo desfaz, outro troca", async () => {
    const insertDb = fakeDb({});
    expect(await setAlertVerdict("eu", "aviso-1", "ja_saiu", null, insertDb.db)).toBe("ja_saiu");
    expect(insertDb.calls[0].op).toBe("insert");

    const deleteDb = fakeDb({});
    expect(await setAlertVerdict("eu", "aviso-1", "ja_saiu", "ja_saiu", deleteDb.db)).toBeNull();
    expect(deleteDb.calls[0].op).toBe("delete");

    const updateDb = fakeDb({});
    expect(await setAlertVerdict("eu", "aviso-1", "ainda_la", "ja_saiu", updateDb.db)).toBe("ainda_la");
    expect(updateDb.calls[0].op).toBe("update");
  });

  it("apaga o próprio e rotula tipo", async () => {
    const { db, calls } = fakeDb({ space_px_alerts: { data: [{ id: "aviso-1" }] } });
    expect(await deleteOwnAlert("eu", "aviso-1", db)).toBe(true);
    expect(calls[0].op).toBe("delete");
    expect(alertTypeLabel("assalto")).toMatch(/Assalto/);
    expect(alertTypeLabel("outro")).toMatch(/Outro/);
  });

  it("falha parcial de nomes/confirmações não derruba os avisos", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { db } = fakeDb({
      space_px_alerts: { data: [alert] },
      space_px_profiles: { error: { message: "profiles falhou" } },
      space_px_alert_confirmations: { error: { message: "confirmations falhou" } },
    });
    await expect(fetchActiveAlerts("eu", db, now)).resolves.toHaveLength(1);
    expect(errorSpy).toHaveBeenCalledWith(
      "Falha parcial ao montar os avisos do Space PX", expect.anything(),
    );
    errorSpy.mockRestore();
  });

  it("falha de carga vira erro tratado", async () => {
    const { db } = fakeDb({ space_px_alerts: { data: null, error: { message: "x" } } });
    await expect(fetchActiveAlerts("eu", db, now)).rejects.toThrow(/Falha ao carregar/);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockOfflineQueueWebLocks } from "./mockOfflineQueueWebLocks";

const supabaseMock = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: supabaseMock }));

import {
  adoptVerifiedLegacyActions,
  readLegacyRecoveryInventory,
  verifyLegacyReferences,
} from "@/lib/legacyOfflineRecovery";
import { getOfflineQueue } from "@/lib/offlineQueue";

const TRIP = "11111111-1111-4111-8111-111111111111";
const FREIGHT = "22222222-2222-4222-8222-222222222222";
const OTHER_TRIP = "33333333-3333-4333-8333-333333333333";

function seedLegacy(actions: unknown[]) {
  localStorage.setItem("copiloto-offline-queue", JSON.stringify(actions));
}

describe("recuperação assistida da fila legada (#245 fatia 5)", () => {
  beforeEach(() => {
    localStorage.clear();
    mockOfflineQueueWebLocks();
  });

  it("inventaria sem expor conteúdo e classifica o que não dá para comprovar", () => {
    seedLegacy([
      { id: "old-1", type: "addExpense", createdAt: "2026-12-01T10:00:00Z", payload: { trip_id: TRIP, value: 50 } },
      { id: "old-2", type: "addPersonalExpense", createdAt: "2026-12-01T10:01:00Z", payload: { value: 20 } },
      { id: "old-3", type: "completeFreight", createdAt: "2026-12-01T10:02:00Z", payload: { tripId: "sem-uuid", freightId: FREIGHT } },
      { id: "old-4", type: "tipoInventado", createdAt: "2026-12-01T10:03:00Z", payload: {} },
    ]);
    const inventory = readLegacyRecoveryInventory();
    expect(inventory.total).toBe(4);
    expect(inventory.items.map((item) => item.blockedReason)).toEqual([
      null,
      "sem referência comprovável",
      "identificador inválido",
      "tipo desconhecido",
    ]);
    expect(JSON.stringify(inventory)).not.toContain("value");
  });

  it("fila ilegível é preservada e sinalizada, sem adoção", async () => {
    localStorage.setItem("copiloto-offline-queue", "invalid");
    expect(readLegacyRecoveryInventory()).toEqual({ total: 0, unreadable: true, items: [] });
    await expect(
      adoptVerifiedLegacyActions("user-a", new Set(), true),
    ).rejects.toThrow();
    expect(localStorage.getItem("copiloto-offline-queue")).toBe("invalid");
  });

  it("sem confirmação da conta original, nada é atribuído", async () => {
    seedLegacy([
      { id: "old-1", type: "addExpense", createdAt: "2026-12-01T10:00:00Z", payload: { trip_id: TRIP } },
    ]);
    await expect(
      adoptVerifiedLegacyActions("user-a", new Set([`trips:${TRIP}`]), false),
    ).rejects.toThrow("conta original não confirmada");
    expect(getOfflineQueue("user-a")).toEqual([]);
    expect(localStorage.getItem("copiloto-offline-queue")).toContain("old-1");
  });

  it("adota só o comprovado na conta, preserva o resto e gera UUID de operação", async () => {
    seedLegacy([
      { id: "old-1", type: "addExpense", createdAt: "2026-12-01T10:00:00Z", payload: { trip_id: TRIP, value: 50 } },
      { id: "old-2", type: "addExpense", createdAt: "2026-12-01T10:01:00Z", payload: { trip_id: OTHER_TRIP, value: 70 } },
      { id: "old-3", type: "addPersonalExpense", createdAt: "2026-12-01T10:02:00Z", payload: { value: 20 } },
    ]);
    const result = await adoptVerifiedLegacyActions(
      "user-a",
      new Set([`trips:${TRIP}`]),
      true,
    );
    expect(result).toEqual({ adopted: 1, preserved: 2 });
    const queue = getOfflineQueue("user-a");
    expect(queue).toHaveLength(1);
    expect(queue[0].payload.trip_id).toBe(TRIP);
    expect(queue[0].id).toMatch(/^[0-9a-f-]{36}$/);
    const legacy = JSON.parse(localStorage.getItem("copiloto-offline-queue") ?? "[]");
    expect(legacy.map((entry: { id: string }) => entry.id)).toEqual(["old-2", "old-3"]);
  });

  it("preserva edição antiga que conflita com pendência mais recente da conta", async () => {
    const expense = "44444444-4444-4444-8444-444444444444";
    localStorage.setItem(
      "copiloto-offline-queue:v2:user-a",
      JSON.stringify([
        { id: "new-1", type: "updateExpense", createdAt: "2026-12-10T10:00:00Z", payload: { id: expense, value: 100 } },
      ]),
    );
    seedLegacy([
      { id: "old-1", type: "updateExpense", createdAt: "2026-11-01T10:00:00Z", payload: { id: expense, value: 50 } },
    ]);
    const result = await adoptVerifiedLegacyActions(
      "user-a",
      new Set([`expenses:${expense}`]),
      true,
    );
    expect(result).toEqual({ adopted: 0, preserved: 1 });
    expect(getOfflineQueue("user-a")).toHaveLength(1);
    expect(localStorage.getItem("copiloto-offline-queue")).toContain("old-1");
  });

  it("emite o evento de enfileiramento após adotar, para sincronizar sem recarregar", async () => {
    seedLegacy([
      { id: "old-1", type: "addExpense", createdAt: "2026-12-01T10:00:00Z", payload: { trip_id: TRIP } },
    ]);
    const listener = vi.fn();
    window.addEventListener("copiloto-offline-queue-enqueued", listener);
    await adoptVerifiedLegacyActions("user-a", new Set([`trips:${TRIP}`]), true);
    window.removeEventListener("copiloto-offline-queue-enqueued", listener);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("confere referências no servidor filtrando pela conta da sessão", async () => {
    const inMock = vi.fn().mockResolvedValue({ data: [{ id: TRIP }], error: null });
    const eqMock = vi.fn(() => ({ in: inMock }));
    supabaseMock.from.mockReturnValue({ select: vi.fn(() => ({ eq: eqMock })) });
    const verified = await verifyLegacyReferences("user-a", [
      { fingerprint: "x", type: "addExpense", references: [{ table: "trips", id: TRIP }], blockedReason: null },
    ]);
    expect(supabaseMock.from).toHaveBeenCalledWith("trips");
    expect(eqMock).toHaveBeenCalledWith("user_id", "user-a");
    expect(verified).toEqual(new Set([`trips:${TRIP}`]));
  });

  it("mapeia referências de todos os tipos conhecidos", () => {
    const vehicle = "55555555-5555-4555-8555-555555555555";
    seedLegacy([
      { id: "a", type: "finishTrip", createdAt: "2026-12-01T10:00:00Z", payload: { tripId: TRIP, vehicleId: vehicle, activeFreightId: FREIGHT } },
      { id: "b", type: "completeFreight", createdAt: "2026-12-01T10:01:00Z", payload: { tripId: TRIP, freightId: FREIGHT, promotionTargetId: null } },
      { id: "c", type: "recalculateVehicle", createdAt: "2026-12-01T10:02:00Z", payload: { vehicleId: vehicle, tripId: TRIP } },
      { id: "d", type: "deleteFreight", createdAt: "2026-12-01T10:03:00Z", payload: { tripId: TRIP, id: FREIGHT } },
      { id: "e", type: "startFreight", createdAt: "2026-12-01T10:04:00Z", payload: { freightId: FREIGHT } },
    ]);
    const inventory = readLegacyRecoveryInventory();
    expect(inventory.items.every((item) => item.blockedReason === null)).toBe(true);
    expect(inventory.items[0].references).toHaveLength(3);
  });

  it("erro do servidor na conferência não adota nada", async () => {
    const inMock = vi.fn().mockResolvedValue({ data: null, error: { message: "falha" } });
    supabaseMock.from.mockReturnValue({
      select: vi.fn(() => ({ eq: vi.fn(() => ({ in: inMock })) })),
    });
    await expect(verifyLegacyReferences("user-a", [
      { fingerprint: "x", type: "addExpense", references: [{ table: "trips", id: TRIP }], blockedReason: null },
    ])).rejects.toThrow("conferir os registros");
  });

  it("sem usuário autenticado, adoção é recusada", async () => {
    await expect(adoptVerifiedLegacyActions("", new Set(), true)).rejects.toThrow("não autenticado");
  });

  it("repetir a recuperação não duplica o que já foi adotado", async () => {
    const action = { id: "old-1", type: "addExpense", createdAt: "2026-12-01T10:00:00Z", payload: { trip_id: TRIP } };
    seedLegacy([action]);
    await adoptVerifiedLegacyActions("user-a", new Set([`trips:${TRIP}`]), true);
    // Simula fechamento entre gravar a fila da conta e limpar a legada.
    seedLegacy([action]);
    const result = await adoptVerifiedLegacyActions("user-a", new Set([`trips:${TRIP}`]), true);
    expect(result).toEqual({ adopted: 1, preserved: 0 });
    expect(getOfflineQueue("user-a")).toHaveLength(1);
    expect(localStorage.getItem("copiloto-offline-queue")).toBeNull();
  });
});

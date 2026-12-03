import { mockOfflineQueueWebLocks } from "./mockOfflineQueueWebLocks";
import { beforeEach, describe, expect, it } from "vitest";
import { hasLegacyOfflineWork, hasUnreadableOfflineQueue, readOfflineQueueStatus } from "@/lib/offlineStorageStatus";
import { getOfflineRecalculations, saveOfflineRecalculation, removeOfflineRecalculation } from "@/lib/offlineRecalculations";

import { addToOfflineQueue, removeFromQueue, getOfflineQueue } from "@/lib/offlineQueue";

describe("diagnóstico e recuperação de pendências offline", () => {
  beforeEach(() => {
    localStorage.clear();
    mockOfflineQueueWebLocks();
  });

  it("detecta fila legada sem modificar ou expor seus dados", () => {
    expect(hasLegacyOfflineWork()).toBe(false);
    localStorage.setItem("copiloto-offline-queue", "[]");
    expect(hasLegacyOfflineWork()).toBe(false);
    localStorage.setItem("copiloto-offline-queue", '[{"id":"old"}]');
    expect(hasLegacyOfflineWork()).toBe(true);
    expect(localStorage.getItem("copiloto-offline-queue")).toBe('[{"id":"old"}]');
    localStorage.setItem("copiloto-offline-queue", "invalid");
    expect(hasLegacyOfflineWork()).toBe(true);
  });

  it("detecta corrupção apenas na conta consultada", () => {
    localStorage.setItem("copiloto-offline-queue:v2:user-a", "invalid");
    expect(hasUnreadableOfflineQueue("user-a")).toBe(true);
    expect(hasUnreadableOfflineQueue("user-b")).toBe(false);
    expect(hasUnreadableOfflineQueue(null)).toBe(false);
  });

  it.each([
    '[{"id":"action-a","type":"addExpense","createdAt":"2026-12-03T12:00:00Z","payload":{}},null]',
    '[{"payload":{}}]',
    "",
  ])("preserva uma fila ilegível sem carregar nem confirmar suas ações (%j)", async (stored) => {
    const key = "copiloto-offline-queue:v2:user-a";
    localStorage.setItem(key, stored);

    expect(readOfflineQueueStatus("user-a")).toEqual({ count: 0, unreadable: true });
    expect(getOfflineQueue("user-a")).toEqual([]);
    await expect(addToOfflineQueue({ type: "addExpense", payload: {} }, "user-a")).rejects.toThrow();
    await expect(removeFromQueue("action-a", "user-a")).rejects.toThrow();
    expect(localStorage.getItem(key)).toBe(stored);
  });

  it("mantém a leitura do indicador consistente com a fila para identificadores codificados", async () => {
    const owner = "conta/a+b%";
    await addToOfflineQueue({ type: "addExpense", payload: {} }, owner);
    expect(localStorage.getItem("copiloto-offline-queue:v2:conta%2Fa%2Bb%25")).not.toBeNull();
    expect(readOfflineQueueStatus(owner)).toEqual({ count: 1, unreadable: false });
    expect(readOfflineQueueStatus("conta/a b%")).toEqual({ count: 0, unreadable: false });
    const [entry] = getOfflineQueue(owner);
    await removeFromQueue(entry.id, owner);
    expect(readOfflineQueueStatus(owner)).toEqual({ count: 0, unreadable: false });
  });

  it("mantém recálculos pendentes de forma independente por conta e operação", () => {
    saveOfflineRecalculation("user-a", "action-a", "trip-a");
    saveOfflineRecalculation("user-a", "action-b", "trip-b");
    saveOfflineRecalculation("user-b", "action-a", "trip-c");
    const entries = getOfflineRecalculations("user-a");
    expect(entries.map(entry => entry.tripId).sort()).toEqual(["trip-a", "trip-b"]);
    expect(entries.every(entry => !entry.allowKmDecrease)).toBe(true);
    expect(getOfflineRecalculations("user-b").map(entry => entry.tripId)).toEqual(["trip-c"]);
    removeOfflineRecalculation("user-b", entries[0].key);
    expect(getOfflineRecalculations("user-a")).toHaveLength(2);
    removeOfflineRecalculation("user-a", entries[0].key);
    expect(getOfflineRecalculations("user-a")).toHaveLength(1);
  });

  it("preserva quando um recálculo offline pode reduzir o odômetro", () => {
    saveOfflineRecalculation("user-a", "corrected-km", "trip-a", true);

    expect(getOfflineRecalculations("user-a")).toMatchObject([
      { tripId: "trip-a", allowKmDecrease: true },
    ]);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { hasLegacyOfflineWork, hasUnreadableOfflineQueue } from "@/lib/offlineStorageStatus";
import { getOfflineRecalculations, saveOfflineRecalculation, removeOfflineRecalculation } from "@/lib/offlineRecalculations";

describe("diagnóstico e recuperação de pendências offline", () => {
  beforeEach(() => localStorage.clear());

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

  it("mantém recálculos pendentes de forma independente por conta e operação", () => {
    saveOfflineRecalculation("user-a", "action-a", "trip-a");
    saveOfflineRecalculation("user-a", "action-b", "trip-b");
    saveOfflineRecalculation("user-b", "action-a", "trip-c");
    const entries = getOfflineRecalculations("user-a");
    expect(entries.map(entry => entry.tripId).sort()).toEqual(["trip-a", "trip-b"]);
    expect(getOfflineRecalculations("user-b").map(entry => entry.tripId)).toEqual(["trip-c"]);
    removeOfflineRecalculation("user-b", entries[0].key);
    expect(getOfflineRecalculations("user-a")).toHaveLength(2);
    removeOfflineRecalculation("user-a", entries[0].key);
    expect(getOfflineRecalculations("user-a")).toHaveLength(1);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import {
  addToOfflineQueue,
  clearOfflineQueue,
  getCachedData,
  getOfflineQueue,
  removeFromQueue,
  setCachedData,
} from "@/lib/offlineQueue";

describe("armazenamento offline por conta", () => {
  beforeEach(() => localStorage.clear());

  it("separa o cache e não o lê sem uma conta", () => {
    setCachedData({ trips: ["A"] }, "user-a");
    setCachedData({ trips: ["B"] }, "user-b");
    expect(getCachedData("user-a")).toEqual({ trips: ["A"] });
    expect(getCachedData("user-b")).toEqual({ trips: ["B"] });
    expect(getCachedData("user-c")).toBeNull();
    expect(getCachedData(null)).toBeNull();
  });

  it("mantém operações da conta anterior para quando ela retornar", () => {
    addToOfflineQueue({ type: "addExpense", payload: { value: 25 } }, "user-a");
    addToOfflineQueue({ type: "addExpense", payload: { value: 50 } }, "user-b");
    const [actionA] = getOfflineQueue("user-a");
    const [actionB] = getOfflineQueue("user-b");
    expect(actionA.payload.value).toBe(25);
    expect(actionB.payload.value).toBe(50);
    expect(getOfflineQueue(null)).toEqual([]);
    removeFromQueue(actionA.id, "user-b");
    expect(getOfflineQueue("user-a")).toEqual([actionA]);
    expect(getOfflineQueue("user-b")).toEqual([actionB]);
    clearOfflineQueue("user-b");
    expect(getOfflineQueue("user-b")).toEqual([]);
    expect(getOfflineQueue("user-a")).toEqual([actionA]);
    removeFromQueue(actionA.id, "user-a");
    expect(getOfflineQueue("user-a")).toEqual([]);
  });

  it("não atribui dados antigos sem proprietário a uma conta", () => {
    localStorage.setItem("copiloto-offline-queue", '[{"id":"legacy"}]');
    localStorage.setItem("copiloto-data-cache", '{"trips":["legacy"]}');
    expect(getOfflineQueue("user-a")).toEqual([]);
    expect(getCachedData("user-a")).toBeNull();
    addToOfflineQueue({ type: "addExpense", payload: {} }, "user-a");
    expect(localStorage.getItem("copiloto-offline-queue")).toBe('[{"id":"legacy"}]');
    expect(localStorage.getItem("copiloto-data-cache")).toBe('{"trips":["legacy"]}');
  });

  it("rejeita gravações sem conta", () => {
    expect(() => addToOfflineQueue({ type: "addExpense", payload: {} }, null)).toThrow();
    expect(() => setCachedData({}, undefined)).toThrow();
    expect(() => clearOfflineQueue(null)).toThrow();
    expect(() => removeFromQueue("id", null)).toThrow();
    expect(localStorage.length).toBe(0);
  });

  it("não sobrescreve fila corrompida", () => {
    const key = "copiloto-offline-queue:v2:user-a";
    localStorage.setItem(key, "invalid");
    expect(() => addToOfflineQueue({ type: "addExpense", payload: {} }, "user-a")).toThrow();
    expect(localStorage.getItem(key)).toBe("invalid");
  });
});

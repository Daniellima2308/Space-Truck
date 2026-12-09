import { mockOfflineQueueWebLocks } from "./mockOfflineQueueWebLocks";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addToOfflineQueue,
  clearOfflineQueue,
  getCachedData,
  getOfflineQueue,
  ensureOfflineRecordId,
  ensureOfflinePromotionTarget,
  removeFromQueue,
  setCachedData,
} from "@/lib/offlineQueue";

describe("armazenamento offline por conta", () => {
  beforeEach(() => {
    localStorage.clear();
    mockOfflineQueueWebLocks();
  });

  it("separa o cache e não o lê sem uma conta", () => {
    setCachedData({ trips: ["A"] }, "user-a");
    setCachedData({ trips: ["B"] }, "user-b");
    expect(getCachedData("user-a")).toEqual({ trips: ["A"] });
    expect(getCachedData("user-b")).toEqual({ trips: ["B"] });
    expect(getCachedData("user-c")).toBeNull();
    expect(getCachedData(null)).toBeNull();
  });

  it("mantém operações da conta anterior para quando ela retornar", async () => {
    await addToOfflineQueue({ type: "addExpense", payload: { value: 25 } }, "user-a");
    await addToOfflineQueue({ type: "addExpense", payload: { value: 50 } }, "user-b");
    const [actionA] = getOfflineQueue("user-a");
    const [actionB] = getOfflineQueue("user-b");
    expect(actionA.payload.value).toBe(25);
    expect(actionB.payload.value).toBe(50);
    expect(getOfflineQueue(null)).toEqual([]);
    await removeFromQueue(actionA.id, "user-b");
    expect(getOfflineQueue("user-a")).toEqual([actionA]);
    expect(getOfflineQueue("user-b")).toEqual([actionB]);
    await clearOfflineQueue("user-b");
    expect(getOfflineQueue("user-b")).toEqual([]);
    expect(getOfflineQueue("user-a")).toEqual([actionA]);
    await removeFromQueue(actionA.id, "user-a");
    expect(getOfflineQueue("user-a")).toEqual([]);
  });

  it("mantém o identificador da inclusão persistido antes da sincronização", async () => {
    await addToOfflineQueue({ type: "addExpense", payload: { value: 10 } }, "user-a");
    const [action] = getOfflineQueue("user-a");
    expect(action.payload.id).toBe(action.id);
    expect(await ensureOfflineRecordId(action, "user-a")).toBe(action.id);

    const key = "copiloto-offline-queue:v2:user-a";
    localStorage.setItem(key, JSON.stringify([{ id: "old", type: "addFreight",
      payload: { trip_id: "trip-1" }, createdAt: "2026-12-03" }]));
    const [legacy] = getOfflineQueue("user-a");
    const id = await ensureOfflineRecordId(legacy, "user-a");
    expect(getOfflineQueue("user-a")[0].payload.id).toBe(id);
    expect(await ensureOfflineRecordId(legacy, "user-a")).toBe(id);
  });

  it("preserva inclusão antiga com identificador inválido sem gerar outro", async () => {
    const key = "copiloto-offline-queue:v2:user-a";
    const raw = JSON.stringify([{ id: "old", type: "addExpense", payload: { id: 42, value: 10 }, createdAt: "2026-12-03" }]);
    localStorage.setItem(key, raw);
    await expect(ensureOfflineRecordId(getOfflineQueue("user-a")[0], "user-a")).rejects.toThrow("Identificador offline inválido");
    expect(localStorage.getItem(key)).toBe(raw);
  });

  it("persiste o primeiro destino de promoção, inclusive quando não existe próximo frete", async () => {
    await addToOfflineQueue({ type: "completeFreight", payload: { tripId: "trip-1" } }, "user-a");
    const [action] = getOfflineQueue("user-a");
    expect(await ensureOfflinePromotionTarget(action, "user-a", "freight-2")).toBe("freight-2");
    expect(await ensureOfflinePromotionTarget(action, "user-a", "freight-3")).toBe("freight-2");
    expect(getOfflineQueue("user-a")[0].payload.promotionTargetId).toBe("freight-2");

    await addToOfflineQueue({ type: "completeFreight", payload: { tripId: "trip-2" } }, "user-a");
    const second = getOfflineQueue("user-a")[1];
    expect(await ensureOfflinePromotionTarget(second, "user-a", null)).toBeNull();
    expect(await ensureOfflinePromotionTarget(second, "user-a", "freight-4")).toBeNull();
  });

  it("aguarda a trava compartilhada antes de ler ou modificar a fila da conta", async () => {
    let unblock!: () => void;
    const gate = new Promise<void>((resolve) => { unblock = resolve; });
    let tail: Promise<unknown> = gate;
    const request = vi.fn((_name: string, work: () => void) => {
      const next = tail.then(work);
      tail = next;
      return next;
    });
    const lock = Object.getOwnPropertyDescriptor(navigator, "locks");
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });

    try {
      const first = addToOfflineQueue({ type: "addExpense", payload: { value: 10 } }, "user-a");
      const second = addToOfflineQueue({ type: "addExpense", payload: { value: 20 } }, "user-a");
      expect(getOfflineQueue("user-a")).toEqual([]);
      expect(request).toHaveBeenCalledTimes(2);
      expect(request.mock.calls[0][0]).toBe(request.mock.calls[1][0]);
      unblock();
      await Promise.all([first, second]);
      expect(getOfflineQueue("user-a").map(({ payload }) => payload.value)).toEqual([10, 20]);
    } finally {
      unblock();
      if (lock) Object.defineProperty(navigator, "locks", lock);
      else Reflect.deleteProperty(navigator, "locks");
    }
  });

  it("não atribui dados antigos sem proprietário a uma conta", async () => {
    localStorage.setItem("copiloto-offline-queue", '[{"id":"legacy"}]');
    localStorage.setItem("copiloto-data-cache", '{"trips":["legacy"]}');
    expect(getOfflineQueue("user-a")).toEqual([]);
    expect(getCachedData("user-a")).toBeNull();
    await addToOfflineQueue({ type: "addExpense", payload: {} }, "user-a");
    expect(localStorage.getItem("copiloto-offline-queue")).toBe('[{"id":"legacy"}]');
    expect(localStorage.getItem("copiloto-data-cache")).toBe('{"trips":["legacy"]}');
  });

  it("rejeita gravações sem conta", async () => {
    await expect(addToOfflineQueue({ type: "addExpense", payload: {} }, null)).rejects.toThrow();
    expect(() => setCachedData({}, undefined)).toThrow();
    await expect(clearOfflineQueue(null)).rejects.toThrow();
    await expect(removeFromQueue("id", null)).rejects.toThrow();
    expect(localStorage).toHaveLength(0);
  });

  it("bloqueia edição/exclusão concorrente da mesma despesa na mesma conta", async () => {
    const first = {type:"updateExpense",payload:{id:"e1",value:20}};
    const attempts = await Promise.allSettled([
      addToOfflineQueue(first,"user-a"),
      addToOfflineQueue({type:"deleteExpense",payload:{id:"e1"}},"user-a"),
      addToOfflineQueue(first,"user-a"),
    ]);
    expect(attempts.map(a => a.status)).toEqual(["fulfilled","rejected","rejected"]);
    expect(getOfflineQueue("user-a")).toHaveLength(1);
    expect(getOfflineQueue("user-a")[0].payload.value).toBe(20);
    await addToOfflineQueue({type:"deleteExpense",payload:{id:"e1"}},"user-b");
    await addToOfflineQueue({type:"deleteExpense",payload:{id:"e2"}},"user-a");
    await addToOfflineQueue({type:"updatePersonalExpense",payload:{id:"e1"}},"user-a");
    expect(getOfflineQueue("user-b")).toHaveLength(1);
    expect(getOfflineQueue("user-a")).toHaveLength(3);
    await removeFromQueue(getOfflineQueue("user-a")[0].id,"user-a");
    await addToOfflineQueue(first,"user-a");
    expect(getOfflineQueue("user-a")).toHaveLength(3);
  });

  it("não sobrescreve fila corrompida", async () => {
    const key = "copiloto-offline-queue:v2:user-a";
    localStorage.setItem(key, "invalid");
    await expect(addToOfflineQueue({ type: "addExpense", payload: {} }, "user-a")).rejects.toThrow();
    expect(localStorage.getItem(key)).toBe("invalid");
  });
});

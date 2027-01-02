import React from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { AppProvider } from "@/context/AppContext";
import { AuthContext } from "@/context/auth-context";
import { useApp } from "@/context/app-context";
import { addToOfflineQueue, getOfflineQueue, removeFromQueue, setCachedData } from "@/lib/offlineQueue";
import { mockOfflineQueueWebLocks } from "./mockOfflineQueueWebLocks";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: mocks.from },
}));

function Probe() {
  const { data, pendingExpenseChanges, pendingFuelingCreations } = useApp();
  return <><div data-testid="vehicles">{data.vehicles.map(vehicle => vehicle.id).join(",")}</div><div data-testid="pending-expenses">{pendingExpenseChanges?.map(change => change.expenseId).join(",")}</div><div data-testid="pending-fuelings">{pendingFuelingCreations?.map(change => change.fueling.id).join(",")}</div></>;
}

function app(userId: string | null) {
  return (
    <AuthContext.Provider value={{
      user: userId ? ({ id: userId } as User) : null,
      session: null,
      loading: false,
      signOut: async () => {},
    }}>
      <AppProvider><Probe /></AppProvider>
    </AuthContext.Provider>
  );
}

describe("AppProvider: isolamento entre contas", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    mocks.from.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("troca o estado local ao mudar de conta ou sair, mesmo sem rede", () => {
    setCachedData({ vehicles: [{ id: "vehicle-a" }], trips: [], maintenanceServices: [] }, "user-a");
    setCachedData({ vehicles: [{ id: "vehicle-b" }], trips: [], maintenanceServices: [] }, "user-b");
    const view = render(app("user-a"));
    expect(screen.getByTestId("vehicles")).toHaveTextContent("vehicle-a");
    view.rerender(app("user-b"));
    expect(screen.getByTestId("vehicles")).toHaveTextContent("vehicle-b");
    expect(screen.getByTestId("vehicles")).not.toHaveTextContent("vehicle-a");
    view.rerender(app(null));
    expect(screen.getByTestId("vehicles")).toBeEmptyDOMElement();
    view.rerender(app("user-a"));
    expect(screen.getByTestId("vehicles")).toHaveTextContent("vehicle-a");
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("registra falha ao gravar cache e falha ao buscar dados sem derrubar a tela", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const read = {
      select: () => read,
      eq: () => read,
      order: () => read,
      range: async () => ({ data: [], error: null }),
      single: async () => ({ data: null, error: null }),
    };
    mocks.from.mockReturnValue(read);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (String(key).includes("cache")) throw new Error("storage cheio");
      return setItem.call(this, key, value);
    });
    const view = render(app("user-a"));
    await waitFor(() => expect(errorSpy).toHaveBeenCalledWith(
      "Falha ao gravar cache local:", expect.any(Error),
    ));
    view.unmount();

    mocks.from.mockImplementation((table: string) => {
      if (table === "vehicles") throw new Error("banco fora");
      return read;
    });
    render(app("user-a"));
    await waitFor(() => expect(errorSpy).toHaveBeenCalledWith(
      "Error fetching data:", expect.any(Error),
    ));
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: { request: () => Promise.reject(new Error("lock falhou")) },
    });
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(errorSpy).toHaveBeenCalledWith(
      "Falha na sincronização offline", expect.any(Error),
    ));
    errorSpy.mockRestore();
  });

  it("restaura pendências de despesa na reabertura e não as expõe a outra conta", async () => {
    await addToOfflineQueue({type:"updateExpense",payload:{id:"expense-a",category:"pedagio",description:"Editada",value:12,date:"2026-12-09",receipt_url:"data:image/png;base64,AAAA"}},"user-a");
    const view = render(app("user-a"));
    expect(screen.getByTestId("pending-expenses")).toHaveTextContent("expense-a");
    view.rerender(app("user-b"));
    expect(screen.getByTestId("pending-expenses")).toBeEmptyDOMElement();
    await act(async () => { await addToOfflineQueue({type:"deleteExpense",payload:{id:"expense-b"}},"user-b"); });
    expect(screen.getByTestId("pending-expenses")).toHaveTextContent("expense-b");
    view.rerender(app(null));
    expect(screen.getByTestId("pending-expenses")).toBeEmptyDOMElement();
    view.rerender(app("user-a"));
    expect(screen.getByTestId("pending-expenses")).toHaveTextContent("expense-a");
    expect(screen.getByTestId("pending-expenses")).not.toHaveTextContent("expense-b");
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("restaura novas despesas e abastecimentos da fila persistida apenas na conta original", async () => {
    await addToOfflineQueue({type:"addExpense",payload:{trip_id:"trip-a",category:"pedagio",description:"Local",value:12,date:"2026-12-09"}},"user-a");
    await addToOfflineQueue({type:"addFueling",payload:{id:"fuel-a",trip_id:"trip-a",station:"Posto",total_value:100,liters:20,price_per_liter:5,km_current:100,date:"2026-12-09",full_tank:true}},"user-a");
    const id = getOfflineQueue("user-a")[0].payload.id;
    const view = render(app("user-a"));
    expect(screen.getByTestId("pending-expenses")).toHaveTextContent(id);
    expect(screen.getByTestId("pending-fuelings")).toHaveTextContent("fuel-a");
    view.rerender(app("user-b"));
    expect(screen.getByTestId("pending-expenses")).toBeEmptyDOMElement();
    expect(screen.getByTestId("pending-fuelings")).toBeEmptyDOMElement();
    view.rerender(app("user-a"));
    expect(screen.getByTestId("pending-expenses")).toHaveTextContent(id);
    expect(screen.getByTestId("pending-fuelings")).toHaveTextContent("fuel-a");
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("reconcilia pendência removida em outra aba quando volta a ter rede", async () => {
    await addToOfflineQueue({type:"deleteExpense",payload:{id:"expense-a"}},"user-a");
    const read = {
      select: () => read,
      eq: () => read,
      order: () => read,
      range: async () => ({data:[],error:null}),
      single: async () => ({data:null,error:null}),
    };
    mocks.from.mockReturnValue(read);
    render(app("user-a"));
    expect(screen.getByTestId("pending-expenses")).toHaveTextContent("expense-a");
    await act(async () => {
      await removeFromQueue(getOfflineQueue("user-a")[0].id,"user-a");
      window.dispatchEvent(new StorageEvent("storage",{key:"copiloto-offline-queue:v2:user-a"}));
    });
    expect(screen.getByTestId("pending-expenses")).toHaveTextContent("expense-a");
    await act(async () => {
      vi.spyOn(navigator,"onLine","get").mockReturnValue(true);
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(screen.getByTestId("pending-expenses")).toBeEmptyDOMElement());
  });

  it("não envia fila legada válida nem a atribui à conta durante uma reconexão", async () => {
    const original = JSON.stringify([{
      id: "legacy", type: "addExpense", createdAt: "2026-12-03T10:00:00Z",
      payload: { trip_id: "old-trip", value: 100 },
    }]);
    localStorage.setItem("copiloto-offline-queue", original);
    const insert = vi.fn().mockResolvedValue({ error: null });
    const read = {
      select: () => read,
      eq: () => read,
      order: () => read,
      range: async () => ({ data: [], error: null }),
      single: async () => ({ data: null, error: null }),
      insert,
    };
    mocks.from.mockReturnValue(read);
    const view = render(app("user-a"));
    await act(async () => {
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
      window.dispatchEvent(new Event("online"));
    });
    await act(async () => { view.rerender(app("user-b")); });
    expect(insert).not.toHaveBeenCalled();
    expect(getOfflineQueue("user-a")).toEqual([]);
    expect(getOfflineQueue("user-b")).toEqual([]);
    expect(localStorage.getItem("copiloto-offline-queue")).toBe(original);
  });

  it("sincroniza uma gravação tardia da conta ativa após a reconexão", async () => {
    mockOfflineQueueWebLocks();
    const insert = vi.fn().mockResolvedValue({ error: null });
    const read = {
      select: () => read,
      eq: () => read,
      order: () => read,
      range: async () => ({ data: [], error: null }),
      single: async () => ({ data: null, error: null }),
      insert,
    };
    mocks.from.mockReturnValue(read);
    render(app("user-a"));

    await act(async () => {
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
      window.dispatchEvent(new Event("online"));
    });
    await act(async () => {
      await addToOfflineQueue({ type: "addExpense", payload: { value: 20 } }, "user-b");
      await addToOfflineQueue({ type: "addExpense", payload: { value: 10 } }, "user-a");
    });

    await waitFor(() => expect(getOfflineQueue("user-a")).toEqual([]));
    expect(insert.mock.calls).toEqual([[{ value: 10, user_id: "user-a", id: expect.any(String) }]]);
    expect(getOfflineQueue("user-b")).toHaveLength(1);
  });
});

import React from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { AppProvider } from "@/context/AppContext";
import { AuthContext } from "@/context/auth-context";
import { useApp } from "@/context/app-context";
import { addToOfflineQueue, getOfflineQueue, setCachedData } from "@/lib/offlineQueue";
import { mockOfflineQueueWebLocks } from "./mockOfflineQueueWebLocks";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: mocks.from },
}));

function Probe() {
  const { data } = useApp();
  return <div data-testid="vehicles">{data.vehicles.map(vehicle => vehicle.id).join(",")}</div>;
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
      order: async () => ({ data: [], error: null }),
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
      order: async () => ({ data: [], error: null }),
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

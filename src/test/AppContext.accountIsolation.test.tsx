import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { AppProvider } from "@/context/AppContext";
import { AuthContext } from "@/context/auth-context";
import { useApp } from "@/context/app-context";
import { setCachedData } from "@/lib/offlineQueue";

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
});

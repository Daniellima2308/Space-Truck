import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TollDiagnosticFloatingPanel } from "@/components/TollDiagnosticFloatingPanel";

vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "user-1" } }),
}));
vi.mock("@/features/access/useAccessProfile", () => ({
  useAccessProfile: () => ({ data: null }),
}));
vi.mock("@/components/TomTomTollDiagnosticMap", () => ({
  TomTomTollDiagnosticMap: () => null,
}));

describe("TollDiagnosticFloatingPanel", () => {
  it("registra o relatório de erro em desenvolvimento", () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    window.__SPACE_TRUCK_LAST_TOLL_DIAGNOSTIC__ = {
      total: 10,
      tollCount: 0,
      source: "internal",
      routeCorridorKm: 0.1,
      routePath: [],
      routeSegments: [],
      items: [],
      nearMissItems: [],
    } as never;
    render(<TollDiagnosticFloatingPanel />);
    act(() => fireEvent(window, new Event("space-truck:open-toll-diagnostic")));
    fireEvent.click(screen.getByRole("button", { name: "Reportar erro" }));
    fireEvent.click(screen.getByRole("button", { name: "Enviar relatório" }));
    expect(infoSpy).toHaveBeenCalledWith(
      "[Space Truck] Toll issue report payload",
      expect.objectContaining({ type: "wrong_value" }),
    );
    expect(screen.getByText(/Relatório registrado para revisão/)).toBeInTheDocument();
    infoSpy.mockRestore();
  });
});

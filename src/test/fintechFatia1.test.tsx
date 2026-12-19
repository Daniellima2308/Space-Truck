import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { SummaryCards } from "@/components/SummaryCards";
import { PeriodFilter } from "@/components/PeriodFilter";
import { MaintenanceAlerts } from "@/components/MaintenanceAlerts";
import { NotificationPrompt } from "@/components/NotificationPrompt";
import { OperationQuickStats } from "@/components/operation/OperationQuickStats";
import { OperationAlerts } from "@/components/operation/OperationAlerts";
import type { MaintenanceAlert, Trip, Vehicle } from "@/types";

vi.mock("@/context/app-context", () => ({
  useApp: () => ({ finishTrip: vi.fn(), deleteTrip: vi.fn(), data: { vehicles: [] } }),
}));

describe("Fintech fatia 1", () => {
  it("SummaryCards: dinheiro com cor e sinal, zero sem sinal", () => {
    render(<SummaryCards grossRevenue={12200} netRevenue={-500} totalExpenses={4082.6} totalCommissions={0} />);
    expect(screen.getByText(/\+ R\$\s*12\.200,00/)).toBeInTheDocument();
    expect(screen.getByText(/− R\$\s*500,00/)).toBeInTheDocument();
    expect(screen.getByText(/− R\$\s*4\.082,60/)).toBeInTheDocument();
    expect(screen.getByText(/R\$\s*0,00/)).toBeInTheDocument();
  });

  it("PeriodFilter troca o período", () => {
    const onChange = vi.fn();
    render(<PeriodFilter value="month" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Hoje" }));
    expect(onChange).toHaveBeenCalledWith("today");
  });

  it("MaintenanceAlerts mostra alerta e some sem alertas", () => {
    const alert = {
      service: { id: "s1", serviceName: "Óleo do motor" },
      vehicle: { brand: "Scania", model: "R 450", plate: "ABC1D23" },
      kmSinceChange: 9000,
      kmRemaining: -500,
      status: "overdue",
    } as unknown as MaintenanceAlert;
    const { rerender, container } = render(<MaintenanceAlerts alerts={[alert]} />);
    expect(screen.getByText(/Óleo do motor/)).toBeInTheDocument();
    rerender(<MaintenanceAlerts alerts={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("OperationQuickStats sem viagens", () => {
    render(<OperationQuickStats activeTrips={[]} todayTrips={[]} />);
    expect(screen.getAllByText("0").length).toBeGreaterThan(0);
  });

  it("OperationAlerts avisa frete em andamento", () => {
    const trip = {
      id: "t1",
      vehicleId: "v1",
      status: "open",
      freights: [{ id: "f1", origin: "Osório, RS", destination: "São Paulo, SP", status: "in_progress" }],
      expenses: [],
      fuelings: [],
    } as unknown as Trip;
    const vehicle = { id: "v1", brand: "Scania", model: "R 450" } as Vehicle;
    render(
      <MemoryRouter>
        <OperationAlerts activeTrips={[trip]} vehicles={[vehicle]} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Frete em andamento/)).toBeInTheDocument();
    expect(screen.getByText(/Osório, RS → São Paulo, SP/)).toBeInTheDocument();
  });

  it("NotificationPrompt aparece e dispensa", () => {
    vi.stubGlobal("Notification", { permission: "default", requestPermission: vi.fn(async () => "denied") });
    sessionStorage.removeItem("notif-dismissed");
    render(<NotificationPrompt />);
    expect(screen.getByText("Alertas de manutenção")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Não" }));
    expect(screen.queryByText("Alertas de manutenção")).not.toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

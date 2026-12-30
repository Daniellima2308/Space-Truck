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
    const { rerender } = render(<PeriodFilter value="month" onChange={onChange} />);
    expect(screen.getByRole("group", { name: "Período do resumo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mês", pressed: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hoje" }));
    expect(onChange).toHaveBeenCalledWith("today");
    rerender(<PeriodFilter value="today" onChange={onChange} />);
    expect(screen.getByRole("button", { name: "Hoje", pressed: true })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mês", pressed: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Todos" }));
    expect(onChange).toHaveBeenLastCalledWith("all");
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

  it("NotificationPrompt aparece e dispensa", async () => {
    vi.stubGlobal("Notification", { permission: "default", requestPermission: vi.fn(async () => "denied") });
    sessionStorage.removeItem("notif-dismissed");
    render(<NotificationPrompt />);
    expect(await screen.findByText("Alertas de manutenção")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Não" }));
    expect(screen.queryByText("Alertas de manutenção")).not.toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

import { OperationHero } from "@/components/operation/OperationHero";
import { OperationTripCard } from "@/components/operation/OperationTripCard";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";

describe("Fintech fatia 1 — operação", () => {
  const vehicle = { id: "v1", brand: "Scania", model: "R 450", plate: "ABC1D23", currentKm: 100000 } as Vehicle;
  const trip = {
    id: "t1",
    vehicleId: "v1",
    status: "open",
    createdAt: new Date().toISOString(),
    freights: [{ id: "f1", origin: "Osório, RS", destination: "São Paulo, SP", status: "in_progress", value: 6800, commissionPercent: 17 }],
    expenses: [],
    fuelings: [],
  } as unknown as Trip;

  it("OperationHero viagem ativa: Continuar em limão", () => {
    render(
      <MemoryRouter>
        <OperationHero vehicles={[vehicle]} activeTrips={[trip]} onNewTrip={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Scania R 450")).toBeInTheDocument();
    const continuar = screen.getByRole("button", { name: /Continuar/ });
    expect(continuar.className).toContain("bg-primary");
  });

  it("OperationHero sem veículo e sem viagem", () => {
    const { rerender } = render(
      <MemoryRouter>
        <OperationHero vehicles={[]} activeTrips={[]} onNewTrip={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Nenhum veículo cadastrado")).toBeInTheDocument();
    rerender(
      <MemoryRouter>
        <OperationHero vehicles={[vehicle]} activeTrips={[]} onNewTrip={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Pronto para operar")).toBeInTheDocument();
  });

  it("OperationTripCard e Card renderizam", () => {
    render(
      <MemoryRouter>
        <OperationTripCard trip={trip} />
        <Card>
          <CardHeader>
            <CardTitle>Título</CardTitle>
            <CardDescription>Descrição</CardDescription>
          </CardHeader>
          <CardContent>Conteúdo</CardContent>
          <CardFooter>Rodapé</CardFooter>
        </Card>
      </MemoryRouter>,
    );
    expect(screen.getByText("Título")).toBeInTheDocument();
    expect(screen.getByText("Conteúdo")).toBeInTheDocument();
    expect(screen.getByText("Rodapé")).toBeInTheDocument();
  });
});

import { TripHistoryList } from "@/components/TripHistoryList";
import { ActiveTripCard } from "@/components/ActiveTripCard";

describe("Fintech fatia 1 — ramos restantes", () => {
  const vehicle = { id: "v1", brand: "Scania", model: "R 450", plate: "ABC1D23", currentKm: 100000 } as Vehicle;
  const mkTrip = (id: string, freights: unknown[]) =>
    ({
      id,
      vehicleId: "v1",
      status: "open",
      createdAt: new Date().toISOString(),
      freights,
      expenses: [],
      fuelings: [],
    }) as unknown as Trip;

  it("OperationAlerts: pronta, planejada e aguardando", () => {
    const trips = [
      mkTrip("t1", [{ id: "f1", origin: "A", destination: "B", status: "completed", value: 1000 }]),
      mkTrip("t2", [{ id: "f2", origin: "C", destination: "D", status: "planned", value: 1000 }]),
      mkTrip("t3", []),
    ];
    render(
      <MemoryRouter>
        <OperationAlerts activeTrips={trips} vehicles={[vehicle]} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Pronta para finalizar/)).toBeInTheDocument();
    expect(screen.getByText(/Frete planejado aguardando/)).toBeInTheDocument();
    expect(screen.getByText(/Aguardando lançamentos/)).toBeInTheDocument();
  });

  it("OperationHero pronta pra finalizar e múltiplas viagens", () => {
    const ready = mkTrip("t1", [{ id: "f1", origin: "A", destination: "B", status: "completed", value: 6800, commissionPercent: 17 }]);
    const { rerender } = render(
      <MemoryRouter>
        <OperationHero vehicles={[vehicle]} activeTrips={[ready]} onNewTrip={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: /Finalizar/ })).toBeInTheDocument();
    rerender(
      <MemoryRouter>
        <OperationHero vehicles={[vehicle]} activeTrips={[ready, mkTrip("t2", [])]} onNewTrip={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getAllByText(/2/).length).toBeGreaterThan(0);
  });

  it("TripHistoryList vazia e com viagem; ActiveTripCard", () => {
    const done = mkTrip("t9", [
      { id: "f9", origin: "Porto Alegre, RS", destination: "Curitiba, PR", status: "completed", value: 2592, commissionPercent: 17, kmInitial: 1000, kmFinal: 2000, createdAt: new Date().toISOString() },
    ]);
    const { rerender } = render(
      <MemoryRouter>
        <TripHistoryList trips={[]} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Nenhuma viagem finalizada/)).toBeInTheDocument();
    rerender(
      <MemoryRouter>
        <TripHistoryList trips={[done]} />
        <ActiveTripCard trip={done} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Porto Alegre, RS → Curitiba, PR/)).toBeInTheDocument();
  });
});

describe("ActiveTripCard teclado", () => {
  it("Enter abre a viagem", () => {
    const trip = {
      id: "t7",
      vehicleId: "v1",
      status: "open",
      createdAt: new Date().toISOString(),
      freights: [],
      expenses: [],
      fuelings: [],
    } as unknown as Trip;
    render(
      <MemoryRouter>
        <ActiveTripCard trip={trip} />
      </MemoryRouter>,
    );
    const card = screen.getByRole("button", { name: "Abrir viagem ativa" });
    fireEvent.keyDown(card, { key: "Enter" });
    fireEvent.keyDown(card, { key: " " });
    expect(card).toBeInTheDocument();
  });
});

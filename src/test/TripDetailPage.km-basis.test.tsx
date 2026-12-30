import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import TripDetailPage from "@/pages/TripDetailPage";
import type { AppContextType } from "@/context/app-context";
import type { Trip, Vehicle } from "@/types";

const appContextMock = vi.hoisted(() => ({
  useApp: vi.fn(),
}));

vi.mock("@/context/app-context", () => ({
  useApp: appContextMock.useApp,
}));

vi.mock("@/lib/exportPdf", () => ({
  exportSingleTripPdf: vi.fn(),
}));

vi.mock("@/components/FinishTripModal", () => ({
  FinishTripModal: ({
    open,
    onConfirm,
  }: {
    open: boolean;
    onConfirm: (params: { km: number; allowPendingPlanned: boolean }) => Promise<void>;
  }) => open
    ? <button onClick={() => void onConfirm({ km: 1200, allowPendingPlanned: false })}>Confirmar encerramento mock</button>
    : null,
}));

vi.mock("@/components/TripHeroCard", () => ({
  TripHeroCard: ({ trip, vehicle }: { trip: { freights: Array<{ origin: string; destination: string; status: string }> }; vehicle?: { currentKm: number } }) => (
    <div>
      Hero mock {trip.freights.map((f) => `${f.origin} → ${f.destination} (${f.status})`).join(" · ")} odômetro {vehicle?.currentKm ?? 0}
    </div>
  ),
}));

vi.mock("@/components/trip/FreightTab", () => ({
  FreightTab: ({ showForm }: { showForm: boolean }) => (
    <div>Freight tab mock {showForm ? "form aberto" : "form fechado"}</div>
  ),
}));

vi.mock("@/components/trip/FuelTab", () => ({
  FuelTab: () => <div>Fuel tab mock</div>,
}));

vi.mock("@/components/trip/ExpenseTab", () => ({
  ExpenseTab: ({ showForm }: { showForm: boolean }) => (
    <div>Expense tab mock {showForm ? "form aberto" : "form fechado"}</div>
  ),
}));

const vehicle: Vehicle = {
  id: "vehicle-1",
  brand: "Volvo",
  model: "FH",
  year: 2024,
  plate: "ABC1D23",
  operationProfile: "driver_owner",
  currentKm: 1000,
};

const trip: Trip = {
  id: "trip-1",
  vehicleId: "vehicle-1",
  status: "open",
  createdAt: "2026-03-18T00:00:00.000Z",
  estimatedDistance: 4177,
  fuelings: [],
  expenses: [
    {
      id: "expense-1",
      tripId: "trip-1",
      category: "pedagio",
      description: "Pedágio",
      value: 200,
      date: "2026-03-18",
    },
  ],
  personalExpenses: [
    {
      id: "personal-1",
      tripId: "trip-1",
      category: "almoco_janta",
      description: "Almoço",
      value: 100,
      date: "2026-03-18",
    },
  ],
  freights: [
    {
      id: "freight-1",
      tripId: "trip-1",
      origin: "São Paulo",
      destination: "Goiânia",
      kmInitial: 1000,
      grossValue: 2000,
      commissionPercent: 10,
      commissionValue: 200,
      status: "in_progress",
      estimatedDistance: 1138,
      createdAt: "2026-03-18T00:00:00.000Z",
    amountReceived: 0,
    },
    {
      id: "freight-2",
      tripId: "trip-1",
      origin: "Goiânia",
      destination: "Belém",
      kmInitial: 0,
      grossValue: 5000,
      commissionPercent: 10,
      commissionValue: 500,
      status: "planned",
      estimatedDistance: 3039,
      createdAt: "2026-03-18T00:00:00.000Z",
    amountReceived: 0,
    },
  ],
};

function buildContext(tripOverride: Trip = trip): AppContextType {
  return {
    data: { vehicles: [vehicle], trips: [tripOverride], maintenanceServices: [] },
    loading: false,
    personalExpensesEnabled: true,
    setPersonalExpensesEnabled: vi.fn(),
    addVehicle: vi.fn(),
    updateVehicle: vi.fn(),
    deleteVehicle: vi.fn(),
    getVehicleTripCounts: vi.fn(),
    updateVehicleKm: vi.fn(),
    addTrip: vi.fn(),
    finishTrip: vi.fn(),
    deleteTrip: vi.fn(),
    getActiveTrips: vi.fn(() => [tripOverride]),
    addFreight: vi.fn(),
    updateFreight: vi.fn(),
    deleteFreight: vi.fn(),
    startFreight: vi.fn(),
    completeFreight: vi.fn(),
    addFueling: vi.fn(),
    updateFueling: vi.fn(),
    deleteFueling: vi.fn(),
    addExpense: vi.fn(),
    updateExpense: vi.fn(),
    deleteExpense: vi.fn(),
    addPersonalExpense: vi.fn(),
    updatePersonalExpense: vi.fn(),
    deletePersonalExpense: vi.fn(),
    clearHistory: vi.fn(),
    refreshData: vi.fn(),
    addMaintenanceService: vi.fn(),
    deleteMaintenanceService: vi.fn(),
  };
}

describe("TripDetailPage KM basis", () => {
  it("mantém 'até agora' operacional e separa do total previsto no resumo", async () => {
    appContextMock.useApp.mockReturnValue(buildContext());

    render(
      <MemoryRouter initialEntries={["/trip/trip-1"]}>
        <Routes>
          <Route path="/trip/:id" element={<TripDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Quanto sobrou até agora")).toBeInTheDocument();
    // Barra fecha com o saldo: receita 2.000 − custo 400 (200 pedágio + 200 comissão); pessoal 100 fora.
    expect(screen.getByRole("img", { name: /Bruto de frete R\$\s*2\.000,00, custo R\$\s*400,00/ })).toBeInTheDocument();
    expect(screen.getByText("Bruto de frete")).toBeInTheDocument();
    // Frete atual e cabeçalho antigo visíveis sem toque
    expect(screen.getByText(/Hero mock .*odômetro/)).toBeInTheDocument();
    expect(screen.getByText("Viagem")).toBeInTheDocument();
    expect(screen.getByText("Placa ABC1D23")).toBeInTheDocument();
    expect(screen.getByText("Viagem em andamento")).toBeInTheDocument();
    expect(screen.getByText(/Acompanhe o trecho que está rodando agora/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /PDF/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Finalizar viagem/ })).toBeInTheDocument();
    expect(screen.getByText("Lançamentos da viagem")).toBeInTheDocument();
    expect(screen.getByText(/Alterne entre fretes, abastecimentos e despesas/)).toBeInTheDocument();
    // Resumo técnico não é mais recolhível: título é heading e o conteúdo já está na tela
    expect(screen.getByRole("heading", { name: "Resumo técnico" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /resumo técnico/i })).not.toBeInTheDocument();
    expect(screen.getByText("Viagem até agora")).toBeInTheDocument();
    expect(screen.getByText("Bruto lançado")).toBeInTheDocument();
    expect(screen.getByText("Comissão lançada")).toBeInTheDocument();
    expect(screen.getAllByText("Líquido até agora").length).toBeGreaterThan(0);
    expect(screen.getByText("Gastos da viagem")).toBeInTheDocument();
    expect(screen.getByText("Média")).toBeInTheDocument();
    expect(screen.getByText("Km vazio")).toBeInTheDocument();
    expect(screen.getByText("Situação da viagem")).toBeInTheDocument();
    expect(screen.getByText(/Freight tab mock form fechado/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "+ Lançar frete" }));
    expect(screen.getByText(/Freight tab mock form aberto/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "+ Lançar gasto" }));
    expect(screen.getByText(/Expense tab mock form aberto/)).toBeInTheDocument();
    expect(screen.getByText("KM considerado até agora")).toBeInTheDocument();
    expect(screen.getByText("1.138 km")).toBeInTheDocument();
    expect(
      screen.getAllByText(
        "Conta feita com a rota dos trechos já em andamento/concluídos.",
      ).length,
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /entender esta leitura/i }));

    expect(
      await screen.findByText(/1\.138 km estimados só dos trechos em andamento\/concluídos/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/4\.177 km previstos da viagem inteira/i),
    ).toBeInTheDocument();
  });

  it("mantém o modal aberto quando a RPC não confirma e navega só após conclusão", async () => {
    const context = buildContext();
    const finishTrip = vi.fn()
      .mockResolvedValueOnce({ completed: false, queued: false, pendingPlannedFreights: 0 })
      .mockResolvedValueOnce({ completed: true, queued: false, pendingPlannedFreights: 0 });
    context.finishTrip = finishTrip;
    appContextMock.useApp.mockReturnValue(context);

    render(
      <MemoryRouter initialEntries={["/trip/trip-1"]}>
        <Routes>
          <Route path="/trip/:id" element={<TripDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const menuButton = screen.getByRole("button", { name: "Mais ações da viagem" });
    menuButton.focus();
    fireEvent.keyDown(menuButton, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Finalizar viagem/ }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar encerramento mock" }));

    expect(finishTrip).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Confirmar encerramento mock" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Confirmar encerramento mock" }));

    expect(finishTrip).toHaveBeenCalledTimes(2);
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Confirmar encerramento mock" })).not.toBeInTheDocument();
    });
  });

  it("viagem fechada com saldo negativo mostra total e sem botões de lançar", () => {
    const closedTrip: Trip = {
      ...trip,
      status: "finished",
      freights: trip.freights.map((f) => ({ ...f, status: "completed" as const })),
      expenses: [{ ...trip.expenses[0], value: 7000 }],
    };
    appContextMock.useApp.mockReturnValue(buildContext(closedTrip));
    render(
      <MemoryRouter initialEntries={["/trip/trip-1"]}>
        <Routes>
          <Route path="/trip/:id" element={<TripDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Quanto sobrou da viagem")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+ Lançar gasto" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+ Lançar frete" })).not.toBeInTheDocument();
    // Viagem finalizada também mostra o último frete e o resumo inteiro, sem toque,
    // com odômetro do fechamento (0 = sem km global posterior do veículo)
    expect(screen.getByText(/Hero mock .*odômetro 0/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Último frete" })).toBeInTheDocument();
    expect(screen.getByText("Viagem finalizada")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /PDF/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Finalizar viagem/ })).not.toBeInTheDocument();
    expect(screen.getAllByText(/− R\$\s*700,00/).length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "Resumo técnico" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /resumo técnico/i })).not.toBeInTheDocument();
    expect(screen.getByText("Viagem até agora")).toBeInTheDocument();
    expect(screen.getByText("Situação da viagem")).toBeInTheDocument();
  });
});

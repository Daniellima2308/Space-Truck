import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { ActiveTripCard } from "@/components/ActiveTripCard";
import { useApp } from "@/context/app-context";
import type { Trip, Vehicle } from "@/types";

const appContextMock = vi.hoisted(() => ({
  useApp: vi.fn(),
}));

vi.mock("@/context/app-context", () => ({
  useApp: appContextMock.useApp,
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
  estimatedDistance: 1000,
  fuelings: [],
  expenses: [],
  personalExpenses: [],
  freights: [{
    id: "freight-1",
    tripId: "trip-1",
    origin: "São Paulo",
    destination: "Goiânia",
    kmInitial: 1000,
    grossValue: 2000,
    commissionPercent: 10,
    commissionValue: 200,
    status: "in_progress",
    estimatedDistance: 1000,
    createdAt: "2026-03-18T00:00:00.000Z",
    amountReceived: 0,
  }],
};

function renderCard(finishTrip = vi.fn(), deleteTrip = vi.fn()) {
  appContextMock.useApp.mockReturnValue({
    data: { vehicles: [vehicle], trips: [trip], maintenanceServices: [] },
    finishTrip,
    deleteTrip,
  } as unknown as ReturnType<typeof useApp>);

  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route path="/" element={<ActiveTripCard trip={trip} />} />
        <Route path="/trip/:id" element={<div>Detalhes da viagem</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("ActiveTripCard finish flow", () => {
  it("mantém o modal aberto até finishTrip confirmar a conclusão", async () => {
    const finishTrip = vi.fn()
      .mockResolvedValueOnce({ completed: false, queued: false, pendingPlannedFreights: 0 })
      .mockResolvedValueOnce({ completed: true, queued: false, pendingPlannedFreights: 0 });
    renderCard(finishTrip);

    fireEvent.click(screen.getByRole("button", { name: "Finalizar" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar encerramento mock" }));

    expect(finishTrip).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Confirmar encerramento mock" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Confirmar encerramento mock" }));

    expect(finishTrip).toHaveBeenCalledTimes(2);
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Confirmar encerramento mock" })).not.toBeInTheDocument();
    });
  });

  it("navega para a viagem ao clicar no cartão", () => {
    renderCard();

    fireEvent.click(screen.getByText("Viagem Ativa"));

    expect(screen.getByText("Detalhes da viagem")).toBeInTheDocument();
  });

  it("exclui a viagem somente após confirmação", async () => {
    const deleteTrip = vi.fn();
    renderCard(vi.fn(), deleteTrip);
    fireEvent.click(screen.getByRole("button", { name: "Excluir" }));
    expect(deleteTrip).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(deleteTrip).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Excluir" }));
    fireEvent.click(screen.getByRole("button", { name: "Excluir viagem" }));
    await waitFor(() => expect(deleteTrip).toHaveBeenCalledWith("trip-1"));
    expect(deleteTrip).toHaveBeenCalledTimes(1);
  });
});

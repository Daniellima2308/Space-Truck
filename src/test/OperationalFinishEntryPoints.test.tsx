import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { ActiveTripCard } from "@/components/ActiveTripCard";
import { OperationHero } from "@/components/operation/OperationHero";
import { OperationAlerts } from "@/components/operation/OperationAlerts";
import { OperationTripCard } from "@/components/operation/OperationTripCard";
import type { Trip, Vehicle } from "@/types";

const mocks = vi.hoisted(() => ({ useApp: vi.fn() }));
vi.mock("@/context/app-context", () => ({ useApp: mocks.useApp }));

const vehicle: Vehicle = { id: "vehicle-1", brand: "Volvo", model: "FH", year: 2020, plate: "TST0001", currentKm: 1000, operationProfile: "driver_owner" };
const trip: Trip = {
  id: "trip-1", vehicleId: vehicle.id, status: "open", createdAt: "2026-12-01T00:00:00Z",
  estimatedDistance: 400, fuelings: [], expenses: [], personalExpenses: [],
  freights: [{
    id: "freight-1", tripId: "trip-1", origin: "A", destination: "B", status: "completed",
    kmInitial: 1000, grossValue: 2000, commissionPercent: 10, commissionValue: 200,
    amountReceived: 0, estimatedDistance: 400, createdAt: "2026-12-01T00:00:00Z",
  }],
};

describe("Entradas de encerramento de viagem", () => {
  const entries = [
    ["cartão ativo", () => <ActiveTripCard trip={trip} />],
    ["cartão operacional", () => <OperationTripCard trip={trip} />],
    ["painel principal", () => <OperationHero vehicles={[vehicle]} activeTrips={[trip]} onNewTrip={vi.fn()} />],
    ["alerta operacional", () => <OperationAlerts vehicles={[vehicle]} activeTrips={[trip]} />],
  ] as const;

  it.each(entries)("%s preserva os dados se bloqueado e só fecha após confirmação", async (_name, view) => {
    const finishTrip = vi.fn().mockResolvedValueOnce({ blocked: true }).mockResolvedValueOnce({});
    mocks.useApp.mockReturnValue({ data: { vehicles: [vehicle], trips: [trip], maintenanceServices: [] }, finishTrip, deleteTrip: vi.fn() });
    render(<MemoryRouter>{view()}</MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /^Finalizar$/i }));
    const input = screen.getByPlaceholderText(/KM do painel agora/i);
    fireEvent.change(input, { target: { value: "1400" } });
    fireEvent.click(screen.getByRole("button", { name: "Finalizar viagem" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/não foi possível confirmar/i);
    expect(input).toHaveValue(1400);
    expect(finishTrip).toHaveBeenCalledWith(trip.id, { arrivalKm: 1400, allowPendingPlanned: false });
    fireEvent.click(screen.getByRole("button", { name: "Finalizar viagem" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(finishTrip).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["painel", (trips: Trip[]) => <OperationHero vehicles={[vehicle]} activeTrips={trips} onNewTrip={vi.fn()} />],
    ["alertas", (trips: Trip[]) => <OperationAlerts vehicles={[vehicle]} activeTrips={trips} />],
  ] as const)("%s preserva o KM mesmo após a viagem sair das ativas e não repete encerramento", async (_name, view) => {
    let release!: (value: { blocked: true; odometerUnconfirmed: true }) => void;
    const finishTrip = vi.fn(() => new Promise<{ blocked: true; odometerUnconfirmed: true }>((resolve) => { release = resolve; }));
    mocks.useApp.mockReturnValue({ data: { vehicles: [vehicle], trips: [trip], maintenanceServices: [] }, finishTrip });
    const { rerender } = render(<MemoryRouter>{view([trip])}</MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /^Finalizar$/i }));
    fireEvent.change(screen.getByPlaceholderText(/KM do painel agora/i), { target: { value: "1400" } });
    fireEvent.click(screen.getByRole("button", { name: "Finalizar viagem" }));
    mocks.useApp.mockReturnValue({ data: { vehicles: [vehicle], trips: [{ ...trip, status: "finished" }], maintenanceServices: [] }, finishTrip });
    rerender(<MemoryRouter>{view([])}</MemoryRouter>);
    await act(async () => release({ blocked: true, odometerUnconfirmed: true }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/viagem foi encerrada, mas o KM não foi confirmado/i);
    expect(screen.getByPlaceholderText(/KM do painel agora/i)).toHaveValue(1400);
    expect(screen.getByRole("button", { name: "Viagem encerrada" })).toBeDisabled();
    expect(screen.getByRole("link", { name: /relatar problema ao suporte/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(finishTrip).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

});

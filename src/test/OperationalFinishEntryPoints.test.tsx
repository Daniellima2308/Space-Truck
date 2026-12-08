import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { ActiveTripCard } from "@/components/ActiveTripCard";
import { OperationHero } from "@/components/operation/OperationHero";
import { OperationAlerts } from "@/components/operation/OperationAlerts";
import { OperationTripCard } from "@/components/operation/OperationTripCard";
import Dashboard from "@/pages/Dashboard";
import OperationPage from "@/pages/OperationPage";
import type { Trip, Vehicle } from "@/types";

const mocks = vi.hoisted(() => ({ useApp: vi.fn() }));
vi.mock("@/context/app-context", () => ({ useApp: mocks.useApp }));
vi.mock("@/components/ConnectionIndicator", () => ({ ConnectionIndicator: () => null }));
vi.mock("@/lib/exportPdf", () => ({ exportMultipleTripsPdf: vi.fn() }));
vi.mock("@/hooks/use-brand-asset", () => ({ useBrandAsset: () => "/logo.png" }));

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


  it.each([
    ["dashboard", Dashboard, "Operação em andamento", false],
    ["operação", OperationPage, "Viagens em andamento", true],
  ] as const)("%s mantém o diálogo quando o cartão original sai da lista", async (_name, Page, sectionLabel, multiple) => {
    const otherVehicle = { ...vehicle, id: "vehicle-2", plate: "TST0002" };
    const otherTrip: Trip = { ...trip, id: "trip-2", vehicleId: otherVehicle.id, createdAt: "2026-11-30T00:00:00Z",
      freights: trip.freights.map((freight) => ({ ...freight, id: "freight-2", tripId: "trip-2" })) };
    const vehicles = multiple ? [vehicle, otherVehicle] : [vehicle];
    const trips = multiple ? [trip, otherTrip] : [trip];
    let release!: (value: { blocked: true; odometerUnconfirmed: true }) => void;
    const finishTrip = vi.fn(() => new Promise<{ blocked: true; odometerUnconfirmed: true }>((resolve) => { release = resolve; }));
    mocks.useApp.mockReturnValue({ data: { vehicles, trips, maintenanceServices: [] }, loading: false, finishTrip, deleteTrip: vi.fn() });
    const { rerender } = render(<MemoryRouter><Page /></MemoryRouter>);
    const section = screen.getByText(sectionLabel).closest("section")!;
    fireEvent.click(within(section).getAllByRole("button", { name: /^Finalizar$/i })[0]);
    fireEvent.change(screen.getByPlaceholderText(/KM do painel agora/i), { target: { value: "1400" } });
    fireEvent.click(screen.getByRole("button", { name: "Finalizar viagem" }));
    expect(finishTrip).toHaveBeenCalledWith(trip.id, { arrivalKm: 1400, allowPendingPlanned: false });
    mocks.useApp.mockReturnValue({ data: { vehicles, trips: trips.map((item) => item.id === trip.id ? { ...item, status: "finished" } : item), maintenanceServices: [] }, loading: false, finishTrip });
    rerender(<MemoryRouter><Page /></MemoryRouter>);
    await act(async () => release({ blocked: true, odometerUnconfirmed: true }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/viagem foi encerrada, mas o KM não foi confirmado/i);
    expect(screen.getByPlaceholderText(/KM do painel agora/i)).toHaveValue(1400);
    expect(screen.getByRole("button", { name: "Viagem encerrada" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(finishTrip).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it.each(entries)("%s mostra validação sem encaminhar ao suporte", async (_name, view) => {
    const finishTrip = vi.fn().mockResolvedValue({ blocked: true, validationMessage: "Confira o KM informado." });
    mocks.useApp.mockReturnValue({ data: { vehicles: [vehicle], trips: [trip], maintenanceServices: [] }, finishTrip, deleteTrip: vi.fn() });
    render(<MemoryRouter>{view()}</MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /^Finalizar$/i }));
    const input = screen.getByPlaceholderText(/KM do painel agora/i);
    fireEvent.change(input, { target: { value: "1400" } });
    fireEvent.click(screen.getByRole("button", { name: "Finalizar viagem" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Confira o KM informado.");
    expect(screen.queryByRole("link", { name: /relatar problema ao suporte/i })).not.toBeInTheDocument();
    expect(input).toHaveValue(1400);
  });

  it("painel não envia novo encerramento quando a viagem já foi fechada", async () => {
    const finishTrip = vi.fn();
    mocks.useApp.mockReturnValue({ data: { vehicles: [vehicle], trips: [trip], maintenanceServices: [] }, finishTrip });
    const { rerender } = render(<MemoryRouter><OperationHero vehicles={[vehicle]} activeTrips={[trip]} onNewTrip={vi.fn()} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /^Finalizar$/i }));
    fireEvent.change(screen.getByPlaceholderText(/KM do painel agora/i), { target: { value: "1400" } });
    mocks.useApp.mockReturnValue({ data: { vehicles: [vehicle], trips: [{ ...trip, status: "finished" }], maintenanceServices: [] }, finishTrip });
    rerender(<MemoryRouter><OperationHero vehicles={[vehicle]} activeTrips={[]} onNewTrip={vi.fn()} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Finalizar viagem" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/já foi encerrada/i);
    expect(finishTrip).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Viagem encerrada" })).toBeDisabled();
  });
});

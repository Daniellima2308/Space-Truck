import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TripHeroCard } from "@/components/TripHeroCard";
import type { Trip, Vehicle } from "@/types";

const vehicle: Vehicle = {
  id: "vehicle-1",
  brand: "Mercedes-Benz",
  model: "1513",
  year: 1995,
  plate: "TST1B26",
  operationProfile: "driver_owner",
  currentKm: 201800,
};

const trip: Trip = {
  id: "trip-1",
  vehicleId: "vehicle-1",
  status: "open",
  createdAt: "2026-12-16T00:00:00.000Z",
  estimatedDistance: 1035,
  fuelings: [],
  expenses: [],
  personalExpenses: [],
  freights: [
    {
      id: "freight-1",
      tripId: "trip-1",
      origin: "Osório",
      destination: "São Paulo",
      kmInitial: 200000,
      grossValue: 9000,
      commissionPercent: 17,
      commissionValue: 1530,
      status: "in_progress",
      estimatedDistance: 1035,
      createdAt: "2026-12-16T00:00:00.000Z",
      amountReceived: 0,
    },
  ],
};

describe("TripHeroCard", () => {
  it("rodado pelo odômetro não trava na rota estimada", () => {
    render(<TripHeroCard trip={trip} vehicle={vehicle} />);
    expect(
      screen.getByText(/1\.800 km rodados de ≈1\.035 km estimados/),
    ).toBeInTheDocument();
    expect(screen.getByText("passou da rota estimada")).toBeInTheDocument();
  });

  it("sem km inicial válido mostra só a estimativa, rotulada", () => {
    const semKm: Trip = {
      ...trip,
      freights: [{ ...trip.freights[0], kmInitial: 0 }],
    };
    render(<TripHeroCard trip={semKm} vehicle={vehicle} />);
    expect(screen.getByText(/Rota estimada de ≈1\.035 km/)).toBeInTheDocument();
  });
});

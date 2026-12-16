import type { Freight, Trip } from "@/types";
import { getWeightedTripAverageConsumption } from "@/lib/fueling";
import { getOperationalFreights } from "@/domain/operation/baseSelectors";
import {
  getTripNetRevenue,
  getTripNetRevenueToDate,
  getTripTotalCommissions,
  getTripTotalCommissionsToDate,
  getTripTotalExpenses,
} from "@/domain/operation/financialSummaries";

export interface KmBasis {
  km: number;
  source: "actual" | "estimated" | "none";
}

export interface TripOperationalSummary {
  averageConsumption: number;
  freightEstimatedKmTotal: number;
  estimatedKmToDate: number;
  estimatedKmTotal: number;
  actualKmToDate: number;
  actualKmTotal: number;
  latestCheckpointKm: number;
  finalDistanceSnapshot: number;
  kmBasisToDate: KmBasis;
  kmBasisTotal: KmBasis;
  costPerKmTotal: number;
  costPerKmToDate: number;
  profitPerKmTotal: number;
  profitPerKmToDate: number;
}

function getFreightEstimatedKmSum(freights: Freight[]): number {
  return freights.reduce((sum, freight) => sum + Math.max(freight.estimatedDistance, 0), 0);
}

function getKmFromCheckpoints(checkpoints: number[]): number {
  const validCheckpoints = checkpoints.filter((km) => km > 0);
  if (validCheckpoints.length < 2) return 0;

  const startKm = Math.min(...validCheckpoints);
  const endKm = Math.max(...validCheckpoints);
  return Math.max(endKm - startKm, 0);
}

export function getTripFreightEstimatedKmTotal(trip: Trip): number {
  return getFreightEstimatedKmSum(trip.freights);
}

export function getTripActualKmToDate(trip: Trip, vehicleCurrentKm = 0): number {
  const checkpoints = [
    ...trip.fuelings.map((f) => f.kmCurrent),
    ...getOperationalFreights(trip).map((f) => f.kmInitial),
  ].filter((km) => km > 0);
  // Km lançado só no veículo (edição manual) também é odômetro real:
  // entra como checkpoint quando está à frente do início da viagem.
  if (vehicleCurrentKm > 0 && checkpoints.length > 0 && vehicleCurrentKm > Math.min(...checkpoints)) {
    checkpoints.push(vehicleCurrentKm);
  }
  return getKmFromCheckpoints(checkpoints);
}

export function getTripActualKmTotal(trip: Trip): number {
  // Só odômetro lançado é km rodado. O snapshot final pode ter nascido
  // da estimativa de rota: ele entra na base como estimado, nunca aqui.
  return getTripActualKmToDate(trip);
}

export function getTripLatestCheckpointKm(trip: Trip): number {
  const checkpoints = [
    ...trip.fuelings.map((f) => f.kmCurrent),
    ...getOperationalFreights(trip).map((f) => f.kmInitial),
  ].filter((km) => km > 0);

  if (checkpoints.length === 0) return 0;
  return Math.max(...checkpoints);
}

export function getTripAverageConsumption(trip: Trip): number {
  return getWeightedTripAverageConsumption(
    trip.fuelings.map((fueling) => ({
      liters: fueling.liters,
      fullTank: fueling.fullTank ?? false,
      average: fueling.average,
      segmentLiters: fueling.segmentLiters,
    })),
  );
}

export function getTripEstimatedKmToDate(trip: Trip): number {
  return getOperationalFreights(trip).reduce(
    (sum, freight) => sum + Math.max(freight.estimatedDistance, 0),
    0,
  );
}

export function getTripKmBasisToDate(trip: Trip, vehicleCurrentKm = 0): KmBasis {
  const actual = getTripActualKmToDate(trip, vehicleCurrentKm);
  if (actual > 0) return { km: actual, source: "actual" };

  const estimated = getTripEstimatedKmToDate(trip);
  if (estimated > 0) return { km: estimated, source: "estimated" };

  return { km: 0, source: "none" };
}

export function getTripEstimatedKmTotal(trip: Trip): number {
  const freightEstimatedTotal = getTripFreightEstimatedKmTotal(trip);

  if (trip.status === "finished") {
    return freightEstimatedTotal;
  }

  if (trip.estimatedDistance > 0) {
    return trip.estimatedDistance;
  }

  return freightEstimatedTotal;
}

export function getTripFinalDistanceSnapshot(trip: Trip): number {
  return trip.status === "finished" && trip.estimatedDistance > 0 ? trip.estimatedDistance : 0;
}

export function getTripKmBasisTotal(trip: Trip): KmBasis {
  const actual = getTripActualKmTotal(trip);
  // Snapshot final sem odômetro que o sustente continua sendo estimativa.
  const estimated = Math.max(
    getTripEstimatedKmTotal(trip),
    getTripFinalDistanceSnapshot(trip),
  );
  // Viagem encerrada com odômetro lançado: o rodado é o total real.
  // Aberta: odômetro manda quando já passou da estimativa; abaixo dela
  // o número maior é projeção e sai rotulado estimado.
  if (actual > 0 && (trip.status === "finished" || actual >= estimated)) {
    return { km: actual, source: "actual" };
  }
  if (estimated > 0) return { km: estimated, source: "estimated" };
  if (actual > 0) return { km: actual, source: "actual" };
  return { km: 0, source: "none" };
}

export function getTripCostPerKm(trip: Trip): number {
  const { km } = getTripKmBasisTotal(trip);
  if (km === 0) return 0;
  const totalCost = getTripTotalExpenses(trip) + getTripTotalCommissions(trip);
  return Math.round((totalCost / km) * 100) / 100;
}

export function getTripCostPerKmToDate(trip: Trip, vehicleCurrentKm = 0): number {
  const { km } = getTripKmBasisToDate(trip, vehicleCurrentKm);
  if (km === 0) return 0;
  // Mantém despesas totais da viagem por serem custos já incorridos no período da operação.
  // Apenas as comissões são limitadas ao recorte "to date" (fretes operacionais até o momento).
  const totalCost = getTripTotalExpenses(trip) + getTripTotalCommissionsToDate(trip);
  return Math.round((totalCost / km) * 100) / 100;
}

export function getTripProfitPerKm(trip: Trip): number {
  const { km } = getTripKmBasisTotal(trip);
  if (km === 0) return 0;
  return Math.round((getTripNetRevenue(trip) / km) * 100) / 100;
}

export function getTripProfitPerKmToDate(trip: Trip, vehicleCurrentKm = 0): number {
  const { km } = getTripKmBasisToDate(trip, vehicleCurrentKm);
  if (km === 0) return 0;
  return Math.round((getTripNetRevenueToDate(trip) / km) * 100) / 100;
}

export function getTripOperationalSummary(
  trip: Trip,
  vehicleCurrentKm = 0,
): TripOperationalSummary {
  const kmBasisToDate = getTripKmBasisToDate(trip, vehicleCurrentKm);
  const kmBasisTotal = getTripKmBasisTotal(trip);

  return {
    averageConsumption: getTripAverageConsumption(trip),
    freightEstimatedKmTotal: getTripFreightEstimatedKmTotal(trip),
    estimatedKmToDate: getTripEstimatedKmToDate(trip),
    estimatedKmTotal: getTripEstimatedKmTotal(trip),
    actualKmToDate: getTripActualKmToDate(trip, vehicleCurrentKm),
    actualKmTotal: getTripActualKmTotal(trip),
    latestCheckpointKm: getTripLatestCheckpointKm(trip),
    finalDistanceSnapshot: getTripFinalDistanceSnapshot(trip),
    kmBasisToDate,
    kmBasisTotal,
    costPerKmTotal: kmBasisTotal.km > 0 ? getTripCostPerKm(trip) : 0,
    costPerKmToDate: kmBasisToDate.km > 0 ? getTripCostPerKmToDate(trip, vehicleCurrentKm) : 0,
    profitPerKmTotal: kmBasisTotal.km > 0 ? getTripProfitPerKm(trip) : 0,
    profitPerKmToDate: kmBasisToDate.km > 0 ? getTripProfitPerKmToDate(trip, vehicleCurrentKm) : 0,
  };
}

export interface EmptyKmStatus {
  /** Km rodado sem frete, só quando a conta fecha. Null quando falta dado. */
  emptyKm: number | null;
  /** Fretes operacionais sem km inicial ou sem distância: travam a conta. */
  freightsMissingKm: number;
  actualKm: number;
  freightKm: number;
}

/**
 * Km vazio = km real rodado menos km dos fretes. Se algum frete operacional
 * está sem km, a conta não fecha: melhor avisar do que mostrar número pela
 * metade em silêncio.
 */
export function getEmptyKmStatus(trip: Trip): EmptyKmStatus {
  const operational = getOperationalFreights(trip);
  const freightsMissingKm = operational.filter(
    (freight) => !(freight.kmInitial > 0) || !(freight.estimatedDistance > 0),
  ).length;
  const actualKm = getTripActualKmTotal(trip);
  const freightKm = operational.reduce(
    (sum, freight) => sum + Math.max(freight.estimatedDistance, 0),
    0,
  );
  const emptyKm =
    freightsMissingKm === 0 && actualKm > 0 && operational.length > 0
      ? Math.max(Math.round(actualKm - freightKm), 0)
      : null;
  return { emptyKm, freightsMissingKm, actualKm, freightKm };
}

import { supabase } from "@/integrations/supabase/client";
import { Trip, Fueling, Freight, FreightStatus } from "@/types";
import { getKmBounds } from "@/lib/fieldValidation";
import { mapFreightRow, type FreightRow } from "@/lib/mappers";
import { normalizeTripFreights } from "@/lib/freightStatus";
import { fetchAllRows } from "@/lib/pagination";
import { correctVehicleOdometer, isOdometerRevisionConflict } from "@/lib/odometerCorrection";
import { asTripStatus } from "./helpersTripRoute";

export async function ensureMutation<T extends { message?: string } | null>(
  mutation: PromiseLike<{ data: unknown; error: T }>,
  fallbackMessage: string,
) {
  const result = await mutation;
  if (result.error) {
    throw new Error(result.error.message || fallbackMessage);
  }

  return result;
}

// Somente uma colisão de chave primária confirmada na mesma conta/viagem
// representa uma inclusão já persistida. Outros erros continuam pendentes.
export async function ensureReplayInsert(
  insert: PromiseLike<{ error: { message?: string; code?: string } | null }>,
  findExisting: () => PromiseLike<{ data: { id: string } | null; error: { message?: string } | null }>,
  fallbackMessage: string,
) {
  const result = await insert;
  if (!result.error) return;
  if (result.error.code === "23505") {
    const existing = await findExisting();
    if (existing.error) throw new Error(existing.error.message || fallbackMessage);
    if (existing.data) return;
  }
  throw new Error(result.error.message || fallbackMessage);
}

export interface VehicleFuelingSnapshot {
  trips: Trip[];
  tripIds: string[];
  fuelings: Array<{
    id: string;
    trip_id: string;
    station: string;
    total_value: number;
    liters: number;
    km_current: number;
    full_tank: boolean | null;
    date: string;
    receipt_url: string | null;
    original_total_value: number | null;
  }>;
}

export async function getVehicleFuelingSnapshot(vehicleId: string): Promise<VehicleFuelingSnapshot> {
  // Paginado: sem range(), o PostgREST corta em 1.000 linhas e o recálculo
  // enxergaria só parte do histórico do veículo.
  const vehicleTrips = await fetchAllRows<{
    id: string;
    status: string;
    created_at: string;
    finished_at: string | null;
    estimated_distance: number | null;
  }>((from, to) =>
    supabase
      .from("trips")
      .select("id,status,created_at,finished_at,estimated_distance")
      .eq("vehicle_id", vehicleId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to) as never,
  );

  const tripIds = vehicleTrips.map((trip) => trip.id);
  if (tripIds.length === 0) {
    return { trips: [], tripIds: [], fuelings: [] };
  }

  const [freights, fuelings] = await Promise.all([
    fetchAllRows<Record<string, unknown> & { trip_id: string }>((from, to) =>
      supabase
        .from("freights")
        .select("id,trip_id,origin,destination,km_initial,gross_value,commission_percent,commission_value,status,estimated_distance,payment_due_date,receivable_mode,receivable_plan_type,amount_received,advance_amount,payer_name,delivery_proof_status,balance_release_mode,balance_adjustments,created_at")
        .in("trip_id", tripIds)
        .order("created_at", { ascending: true })
        .range(from, to) as never,
    ),
    fetchAllRows<VehicleFuelingSnapshot["fuelings"][number]>((from, to) =>
      supabase
        .from("fuelings")
        .select("id,trip_id,station,total_value,liters,km_current,full_tank,date,receipt_url,original_total_value")
        .in("trip_id", tripIds)
        .order("created_at", { ascending: true })
        .range(from, to) as never,
    ),
  ]);

  const freightsByTrip = new Map<string, Freight[]>();
  freights.forEach((freight) => {
    const normalized = mapFreightRow(freight as unknown as FreightRow);
    const existing = freightsByTrip.get(freight.trip_id);
    if (existing) {
      existing.push(normalized);
    } else {
      freightsByTrip.set(freight.trip_id, [normalized]);
    }
  });

  const fuelingsByTrip = new Map<string, Fueling[]>();
  (fuelings || []).forEach((fueling) => {
    const normalized: Fueling = {
      id: fueling.id,
      tripId: fueling.trip_id,
      stationName: fueling.station,
      totalValue: fueling.total_value,
      liters: fueling.liters,
      pricePerLiter: 0,
      kmCurrent: fueling.km_current,
      fullTank: fueling.full_tank ?? false,
      average: 0,
      date: fueling.date,
      receiptUrl: fueling.receipt_url || undefined,
      originalTotalValue: fueling.original_total_value ?? undefined,
    };

    const existing = fuelingsByTrip.get(fueling.trip_id);
    if (existing) {
      existing.push(normalized);
    } else {
      fuelingsByTrip.set(fueling.trip_id, [normalized]);
    }
  });

  const trips: Trip[] = (vehicleTrips || []).map((trip) => ({
    id: trip.id,
    vehicleId,
    status: asTripStatus(trip.status),
    freights: normalizeTripFreights(freightsByTrip.get(trip.id) || []),
    fuelings: fuelingsByTrip.get(trip.id) || [],
    expenses: [],
    personalExpenses: [],
    createdAt: trip.created_at,
    finishedAt: trip.finished_at,
    estimatedDistance: trip.estimated_distance || 0,
  }));

  return {
    trips,
    tripIds,
    fuelings: fuelings || [],
  };
}

export function getFreightCreationFeedback(status: FreightStatus) {
  if (status === "in_progress") {
    return {
      title: "Frete iniciado",
      description: "Este trecho já virou o trecho atual da viagem.",
      variant: "success" as const,
    };
  }

  return {
    title: "Próximo frete adicionado",
    description: "Trecho salvo e aguardando início.",
    variant: "notice" as const,
  };
}

export function getVehicleCurrentKmFromSources(params: {
  freightKms: Array<number | null | undefined>;
  fuelingKms: Array<number | null | undefined>;
}) {
  const validFreightKms = params.freightKms.filter(
    (km): km is number => typeof km === "number" && Number.isFinite(km) && km >= 0,
  );
  const validFuelingKms = params.fuelingKms.filter(
    (km): km is number => typeof km === "number" && Number.isFinite(km) && km >= 0,
  );
  const maxKm = Math.max(0, ...validFreightKms, ...validFuelingKms);

  return {
    maxKm,
    hasKmRecords: validFreightKms.length > 0 || validFuelingKms.length > 0,
  };
}

async function loadVehicleKmSnapshot(vehicleId: string) {
  const { data: vehicle, error: vehicleError } = await supabase
    .from("vehicles")
    .select("current_km,st245_revision")
    .eq("id", vehicleId)
    .maybeSingle();
  if (vehicleError) throw new Error(vehicleError.message || "Falha ao consultar o veículo.");
  if (!vehicle) return null;

  const { data: vehicleTrips, error: tripsError } = await supabase
    .from("trips")
    .select("id")
    .eq("vehicle_id", vehicleId);
  if (tripsError) throw new Error(tripsError.message || "Falha ao consultar viagens do veículo.");
  const tripIds = (vehicleTrips || []).map((t) => t.id);
  if (tripIds.length === 0) return null;

  const [{ data: fuelings, error: fuelingsError }, { data: freights, error: freightsError }] =
    await Promise.all([
      supabase.from("fuelings").select("km_current").in("trip_id", tripIds),
      supabase
        .from("freights")
        .select("km_initial,status")
        .in("trip_id", tripIds)
        .in("status", ["in_progress", "completed"]),
    ]);
  if (fuelingsError) throw new Error(fuelingsError.message || "Falha ao consultar abastecimentos.");
  if (freightsError) throw new Error(freightsError.message || "Falha ao consultar fretes.");

  const { maxKm, hasKmRecords } = getVehicleCurrentKmFromSources({
    fuelingKms: (fuelings || []).map((fueling) => fueling.km_current),
    freightKms: (freights || []).map((freight) => freight.km_initial),
  });
  return hasKmRecords ? { vehicle, maxKm } : null;
}

export async function recalculateVehicleKm(vehicleId: string, preserveRecordedKm = false) {
  // Snapshot ANTES das fontes: se uma correção mais recente entrar no
  // meio, a revisão muda e este recálculo perde, em vez de sobrescrever.
  // Um conflito refaz a leitura uma vez com o estado novo.
  for (let attempt = 0; attempt < 2; attempt++) {
    const snapshot = await loadVehicleKmSnapshot(vehicleId);
    if (!snapshot) return;
    const { vehicle, maxKm } = snapshot;
    const expectedKm = vehicle.current_km || 0;
    // Retry após conflito nunca reduz: a revisão nova pode ser uma
    // correção manual mais recente que este recálculo antigo.
    if ((preserveRecordedKm || attempt > 0) && maxKm < expectedKm) return;
    try {
      await correctVehicleOdometer({
        vehicleId,
        expectedRevision: vehicle.st245_revision ?? 0,
        expectedKm,
        newKm: maxKm,
        allowDecrease: !preserveRecordedKm && attempt === 0,
      });
      return;
    } catch (error) {
      if (isOdometerRevisionConflict(error) && attempt === 0) continue;
      throw error;
    }
  }
}

export async function getVehicleTimelineKms(
  vehicleId: string,
  exclude?: { fuelingId?: string; freightId?: string },
) {
  const { data: vehicleTrips } = await supabase
    .from("trips")
    .select("id")
    .eq("vehicle_id", vehicleId);

  const tripIds = (vehicleTrips || []).map((t) => t.id);
  if (tripIds.length === 0) return [];

  const [{ data: fuelings }, { data: freights }] = await Promise.all([
    supabase.from("fuelings").select("id,km_current").in("trip_id", tripIds),
    supabase.from("freights").select("id,km_initial").in("trip_id", tripIds),
  ]);

  const fuelingKms = (fuelings || [])
    .filter((f) => !exclude?.fuelingId || f.id !== exclude.fuelingId)
    .map((f) => f.km_current);

  const freightKms = (freights || [])
    .filter((f) => !exclude?.freightId || f.id !== exclude.freightId)
    .map((f) => f.km_initial);

  return getKmBounds([...fuelingKms, ...freightKms]);
}

import { logger } from "@/lib/logger";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { addToOfflineQueue } from "@/lib/offlineQueue";
import { Trip, Fueling, Freight, FreightStatus, TripStatus } from "@/types";
import {
  getKmBounds,
} from "@/lib/fieldValidation";
import {
  buildFuelingFinancialPlan,
  buildTripStartKmMap,
  calculateFuelingPricePerLiter,
  getFuelingOriginalTotalValue,
} from "@/lib/fueling";
import { mapFreightRow, type FreightRow } from "@/lib/mappers";
import { normalizeTripFreights } from "@/lib/freightStatus";
import { fetchAllRows } from "@/lib/pagination";
import { saveOfflineRecalculation } from "@/lib/offlineRecalculations";
import { correctVehicleOdometer, isOdometerRevisionConflict } from "@/lib/odometerCorrection";

const VALID_TRIP_STATUSES: ReadonlySet<string> = new Set<TripStatus>(["open", "finished"]);

export function asTripStatus(value: string): TripStatus {
  if (VALID_TRIP_STATUSES.has(value)) return value as TripStatus;
  return "open";
}

export const round2 = (value: number) => Math.round(value * 100) / 100;

export function getTripMaxRealKm(trip: Trip | undefined, vehicleCurrentKm = 0) {
  if (!trip) return vehicleCurrentKm;

  return Math.max(
    vehicleCurrentKm,
    ...trip.fuelings.map((fueling) => fueling.kmCurrent || 0),
    ...trip.freights
      .filter((freight) => freight.status === "in_progress" || freight.status === "completed")
      .map((freight) => freight.kmInitial || 0),
  );
}

export function getTripStartKm(trip: Trip | undefined) {
  if (!trip) return null;

  const checkpoints = [
    ...trip.fuelings.map((fueling) => fueling.kmCurrent),
    ...trip.freights
      .filter((freight) => freight.status === "in_progress" || freight.status === "completed")
      .map((freight) => freight.kmInitial),
  ].filter((km): km is number => Number.isFinite(km) && km >= 0);

  if (checkpoints.length === 0) return null;
  return Math.min(...checkpoints);
}

export function getTripPendingPlannedFreights(trip: Trip | undefined) {
  return (trip?.freights || []).filter((freight) => freight.status === "planned");
}

export function showActionSuccess(title: string, description?: string) {
  toast({ title, description });
}

export function showActionNotice(title: string, description?: string) {
  toast({
    title,
    description,
    variant: "notice",
  });
}

export function showActionError(title: string, description?: string) {
  toast({
    title,
    description: description || "Tenta novamente.",
    variant: "destructive",
  });
}

export function showOfflineSaved(title: string) {
  showActionNotice(
    title,
    "Salvo no celular. Quando houver sinal, o app envia para a nuvem.",
  );
}

export function buildRouteFailureDetails(params: {
  reason: string | null;
  originQueryUsed?: string;
  destinationQueryUsed?: string;
}): string {
  return (
    params.reason ||
    "A rota foi salva, mas a previsão ainda não foi liberada."
  );
}

export function buildOfflineSyncRouteToast(
  routeSyncFailures: string[],
): { title: string; description: string } | null {
  if (routeSyncFailures.length === 0) return null;
  if (routeSyncFailures.length === 1) {
    return {
      title: "Sincronização parcial",
      description:
        "Um frete foi salvo, mas a previsão da rota ainda está em ajuste.",
    };
  }

  return {
    title: "Sincronização parcial",
    description: `${routeSyncFailures.length} fretes foram salvos e ainda têm rota em ajuste.`,
  };
}

export interface FreightRouteResolution {
  estimatedDistance: number;
  diagnostic: {
    distanceKm: number | null;
    reason: string | null;
    originQueryUsed?: string;
    destinationQueryUsed?: string;
    source?: "cache" | "provider";
  };
}

export async function resolveFreightEstimatedDistance(params: {
  userId: string;
  origin: string;
  destination: string;
}): Promise<FreightRouteResolution> {
  const { getRouteDistanceDiagnosticWithCache } =
    await import("@/lib/routeApi");
  const diagnostic = await getRouteDistanceDiagnosticWithCache({
    origin: params.origin,
    destination: params.destination,
    userId: params.userId,
  });

  return {
    estimatedDistance:
      diagnostic.distanceKm && diagnostic.distanceKm > 0
        ? diagnostic.distanceKm
        : 0,
    diagnostic,
  };
}

export async function refreshFreightEstimatedDistance(params: {
  userId: string;
  origin: string;
  destination: string;
}): Promise<FreightRouteResolution> {
  const { refreshRouteDistanceCache } = await import("@/lib/routeApi");
  const diagnostic = await refreshRouteDistanceCache({
    origin: params.origin,
    destination: params.destination,
    userId: params.userId,
  });

  return {
    estimatedDistance:
      diagnostic.distanceKm && diagnostic.distanceKm > 0
        ? diagnostic.distanceKm
        : 0,
    diagnostic,
  };
}

export async function updateTripEstimatedDistanceBySum(tripId: string, onlyOpen = false): Promise<void> {
  const { data: dbFreights, error: freightsError } = await supabase
    .from("freights")
    .select("estimated_distance")
    .eq("trip_id", tripId);

  if (freightsError) {
    throw new Error(
      freightsError.message ||
        "Falha ao carregar fretes para somar distância estimada.",
    );
  }

  const totalEstimated = (dbFreights || []).reduce(
    (sum, freight) => sum + (freight.estimated_distance || 0),
    0,
  );

  const update = supabase.from("trips").update({ estimated_distance: totalEstimated }).eq("id", tripId);
  const { error: tripUpdateError } = await (onlyOpen ? update.eq("status", "open") : update);

  if (tripUpdateError) {
    throw new Error(
      tripUpdateError.message ||
        "Falha ao salvar distância estimada da viagem.",
    );
  }
}

export async function recalculateTripEstimatedDistance(tripId: string): Promise<void> {
  try {
    await updateTripEstimatedDistanceBySum(tripId, true);
  } catch (error) {
    toast({
      title: "Falha ao recalcular rota estimada",
      description:
        error instanceof Error
          ? error.message
          : "Erro inesperado ao atualizar distância da viagem.",
      variant: "destructive",
    });
  }
}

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

export async function recalculateVehicleKm(vehicleId: string, preserveRecordedKm = false) {
  // Snapshot ANTES das fontes: se uma correção mais recente entrar no
  // meio, a revisão muda e este recálculo perde, em vez de sobrescrever.
  // Um conflito refaz a leitura uma vez com o estado novo.
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data: vehicle, error: vehicleError } = await supabase
      .from("vehicles")
      .select("current_km,st245_revision")
      .eq("id", vehicleId)
      .maybeSingle();
    if (vehicleError) throw new Error(vehicleError.message || "Falha ao consultar o veículo.");
    if (!vehicle) return;

    const { data: vehicleTrips, error: tripsError } = await supabase
      .from("trips")
      .select("id")
      .eq("vehicle_id", vehicleId);
    if (tripsError) throw new Error(tripsError.message || "Falha ao consultar viagens do veículo.");
    const tripIds = (vehicleTrips || []).map((t) => t.id);
    if (tripIds.length === 0) return;

    const [{ data: fuelings, error: fuelingsError }, { data: freights, error: freightsError }] = await Promise.all([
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
    if (!hasKmRecords) return;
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

export function showWarnings(warnings: string[]) {
  warnings.forEach((warning) => {
    toast({ title: "Confere esse número rapidinho", description: warning });
  });
}

export async function reprocessVehicleFuelings(params: {
  userId: string;
  vehicleId: string;
}) {
  const snapshot = await getVehicleFuelingSnapshot(params.vehicleId);
  if (snapshot.tripIds.length === 0) return;

  const tripStartKmMap = buildTripStartKmMap(snapshot.trips);
  const financialPlan = buildFuelingFinancialPlan({
    fuelings: snapshot.fuelings.map((fueling) => ({
      id: fueling.id,
      tripId: fueling.trip_id,
      stationName: fueling.station,
      totalValue: getFuelingOriginalTotalValue({
        totalValue: fueling.total_value,
        originalTotalValue: fueling.original_total_value,
      }),
      liters: fueling.liters,
      kmCurrent: fueling.km_current,
      fullTank: fueling.full_tank ?? false,
      date: fueling.date,
      receiptUrl: fueling.receipt_url,
      originalTotalValue: fueling.original_total_value,
    })),
    tripStartKmMap,
  });

  const fuelingIds = snapshot.fuelings.map((fueling) => fueling.id);
  if (fuelingIds.length > 0) {
    await ensureMutation(
      supabase.from("expenses").delete().in("source_fueling_id", fuelingIds),
      "Falha ao limpar rateios anteriores do combustível.",
    );
  }

  for (const computed of financialPlan) {
    await ensureMutation(
      supabase
        .from("fuelings")
        .update({
          total_value: computed.effectiveTripValue,
          price_per_liter: computed.pricePerLiter,
          average: computed.average,
          allocated_value: computed.allocatedValue,
          original_total_value: computed.originalTotalValue,
        })
        .eq("id", computed.id),
      "Falha ao recalcular um abastecimento do veículo.",
    );
  }

  const rateioExpenses = financialPlan.flatMap((computed) =>
    computed.rateioExpenses.map((expense) => ({
      trip_id: expense.tripId,
      user_id: params.userId,
      category: "combustivel_rateio",
      description: expense.description,
      value: expense.value,
      date: expense.date,
      source_fueling_id: expense.sourceFuelingId,
    })),
  );

  if (rateioExpenses.length > 0) {
    await ensureMutation(
      supabase.from("expenses").insert(rateioExpenses),
      "Falha ao recriar os rateios do combustível.",
    );
  }
}

// Uma gravação primária confirmada não deve ser repetida por falha de cálculo.
export async function recalculateAfterConfirmedWrite(params: {
  userId: string;
  vehicleId: string;
  tripId?: string;
  reprocessFuelings?: boolean;
  offlineReplay?: boolean;
  allowKmDecrease?: boolean;
}) {
  try {
    if (params.reprocessFuelings) {
      await reprocessVehicleFuelings(params);
    }
    if (params.tripId) await updateTripEstimatedDistanceBySum(params.tripId, true);
    await recalculateVehicleKm(
      params.vehicleId,
      // Replay antigo não reduz odômetro: correção versionada da fatia 3
      // só aceita redução de recálculo atual, nunca de fila atrasada.
      params.offlineReplay === true,
    );
    return true;
  } catch (error) {
    if (params.offlineReplay) throw error;
    let persisted = false;
    try {
      await addToOfflineQueue({
        type: "recalculateVehicle",
        payload: {
          vehicleId: params.vehicleId,
          tripId: params.tripId,
          reprocessFuelings: params.reprocessFuelings === true,
          ...(params.allowKmDecrease === true ? { allowKmDecrease: true } : {}),
        },
      }, params.userId);
      persisted = true;
    } catch (storageError) {
      logger.error("Falha ao preservar recálculo de gravação confirmada.", storageError);
    }
    showActionNotice(
      "Registro salvo, atualização pendente",
      persisted
        ? "Os cálculos serão refeitos em uma próxima sincronização."
        : "Não foi possível preservar o recálculo. Confira os valores e o odômetro antes de continuar.",
    );
    return false;
  }
}

/**
 * Recalcula média/rateio do veículo da viagem (ex.: lançamento
 * confirmado pelo Bino, que grava direto no servidor). Falha aqui
 * entra na fila de recálculo, nunca desfaz o lançamento.
 */
export async function reprocessFuelingsForTrip(params: {
  userId: string;
  tripId: string;
}): Promise<void> {
  const { data: trip, error } = await supabase
    .from("trips")
    .select("vehicle_id")
    .eq("id", params.tripId)
    .maybeSingle();
  if (error || !trip?.vehicle_id) {
    // Sem o veículo não dá pra recalcular agora: entra na fila de
    // recálculo pra próxima sincronização, nunca some em silêncio.
    try {
      saveOfflineRecalculation(params.userId, `bino-${params.tripId}`, params.tripId);
    } catch (storageError) {
      logger.error("Falha ao preservar recálculo do Bino.", storageError);
    }
    showActionNotice(
      "Registro salvo, atualização pendente",
      "Os cálculos serão refeitos em uma próxima sincronização.",
    );
    return;
  }
  await recalculateAfterConfirmedWrite({
    userId: params.userId,
    vehicleId: trip.vehicle_id,
    tripId: params.tripId,
    reprocessFuelings: true,
  });
}

export interface FuelingInputData {
  stationName: string;
  totalValue: number;
  liters: number;
  kmCurrent: number;
  date: string;
  fullTank: boolean;
  receiptUrl?: string;
}

export async function getTripVehicleId(tripId: string) {
  const { data, error } = await supabase
    .from("trips")
    .select("vehicle_id")
    .eq("id", tripId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message || "Falha ao localizar o veículo da viagem.");
  }

  if (!data?.vehicle_id) {
    throw new Error("Viagem não encontrada para este abastecimento.");
  }

  return data.vehicle_id;
}

export async function persistFuelingAdd(params: {
  userId: string;
  tripId: string;
  fuelingId: string;
  fueling: FuelingInputData;
  offlineReplay?: boolean;
}) {
  const originalTotalValue = round2(params.fueling.totalValue);
  const vehicleId = await getTripVehicleId(params.tripId);

  await ensureReplayInsert(
    supabase.from("fuelings").insert({
      id: params.fuelingId,
      trip_id: params.tripId,
      user_id: params.userId,
      station: params.fueling.stationName,
      total_value: originalTotalValue,
      liters: params.fueling.liters,
      price_per_liter: calculateFuelingPricePerLiter(
        originalTotalValue,
        params.fueling.liters,
      ),
      km_current: params.fueling.kmCurrent,
      full_tank: params.fueling.fullTank,
      average: 0,
      date: params.fueling.date,
      receipt_url: params.fueling.receiptUrl || null,
      allocated_value: null,
      original_total_value: null,
    }),
    () => supabase.from("fuelings").select("id")
      .eq("id", params.fuelingId).eq("user_id", params.userId)
      .eq("trip_id", params.tripId).maybeSingle(),
    "Falha ao salvar o abastecimento.",
  );

  return recalculateAfterConfirmedWrite({
    userId: params.userId, vehicleId, reprocessFuelings: true, offlineReplay: params.offlineReplay,
  });
}

export async function persistFuelingUpdate(params: {
  userId: string;
  tripId: string;
  fuelingId: string;
  fueling: FuelingInputData;
  offlineReplay?: boolean;
}) {
  const vehicleId = await getTripVehicleId(params.tripId);
  const originalTotalValue = round2(params.fueling.totalValue);
  let allowKmDecrease = false;
  if (params.offlineReplay) {
    const { data: currentFueling, error: fuelingError } = await supabase
      .from("fuelings")
      .select("km_current")
      .eq("id", params.fuelingId)
      .eq("user_id", params.userId)
      .eq("trip_id", params.tripId)
      .maybeSingle();
    if (fuelingError) {
      throw new Error(fuelingError.message || "Falha ao consultar o abastecimento.");
    }
    allowKmDecrease =
      typeof currentFueling?.km_current === "number" &&
      currentFueling.km_current > params.fueling.kmCurrent;
  }

  const update = supabase
      .from("fuelings")
      .update({
        station: params.fueling.stationName,
        total_value: originalTotalValue,
        liters: params.fueling.liters,
        price_per_liter: calculateFuelingPricePerLiter(
          originalTotalValue,
          params.fueling.liters,
        ),
        km_current: params.fueling.kmCurrent,
        full_tank: params.fueling.fullTank,
        average: 0,
        date: params.fueling.date,
        receipt_url: params.fueling.receiptUrl || null,
        allocated_value: null,
        original_total_value: null,
      })
      .eq("id", params.fuelingId);
  const result = await ensureMutation(
    update.eq("user_id", params.userId).eq("trip_id", params.tripId).select("id"),
    "Falha ao atualizar o abastecimento.",
  );
  if (!Array.isArray(result.data) || result.data.length === 0) {
    throw new Error("Abastecimento não encontrado ou inacessível.");
  }

  return recalculateAfterConfirmedWrite({
    userId: params.userId, vehicleId, reprocessFuelings: true, offlineReplay: params.offlineReplay,
    allowKmDecrease,
  });
}

export async function persistFuelingDelete(params: {
  userId: string;
  tripId: string;
  fuelingId: string;
  offlineReplay?: boolean;
}) {
  const vehicleId = await getTripVehicleId(params.tripId);

  await ensureMutation(
    supabase.from("expenses").delete().eq("source_fueling_id", params.fuelingId),
    "Falha ao limpar rateios ligados a este abastecimento.",
  );
  await ensureMutation(
    supabase.from("fuelings").delete().eq("id", params.fuelingId),
    "Falha ao excluir o abastecimento.",
  );

  return recalculateAfterConfirmedWrite({
    userId: params.userId, vehicleId, reprocessFuelings: true, offlineReplay: params.offlineReplay,
    allowKmDecrease: true,
  });
}

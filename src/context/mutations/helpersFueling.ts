import { logger } from "@/lib/logger";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { addToOfflineQueue } from "@/lib/offlineQueue";
import {
  buildFuelingFinancialPlan,
  buildTripStartKmMap,
  calculateFuelingPricePerLiter,
  getFuelingOriginalTotalValue,
} from "@/lib/fueling";
import { saveOfflineRecalculation } from "@/lib/offlineRecalculations";
import {
  round2,
  showActionNotice,
  updateTripEstimatedDistanceBySum,
} from "./helpersTripRoute";
import {
  ensureMutation,
  ensureReplayInsert,
  getVehicleFuelingSnapshot,
  recalculateVehicleKm,
} from "./helpersVehicleKm";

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

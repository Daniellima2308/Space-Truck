import { supabase } from "@/integrations/supabase/client";
import { ensureOfflineRecordId, getOfflineQueue, removeFromQueue, type OfflineAction } from "@/lib/offlineQueue";
import {
  getOfflineRecalculations,
  removeOfflineRecalculation,
  saveOfflineRecalculation,
} from "@/lib/offlineRecalculations";
import {
  buildRouteFailureDetails,
  ensureReplayInsert,
  persistFuelingAdd,
  persistFuelingDelete,
  persistFuelingUpdate,
  recalculateVehicleKm,
  refreshFreightEstimatedDistance,
  resolveFreightEstimatedDistance,
  updateTripEstimatedDistanceBySum,
  type FreightRouteResolution,
} from "./helpers";

type CheckedRequest = <T extends { error: { message?: string } | null }>(
  request: () => PromiseLike<T>,
) => Promise<T>;

interface SyncContext {
  userId: string;
  isCancelled: () => boolean;
  checked: CheckedRequest;
  routeSyncFailures: string[];
}

function getOfflineOrderKeys(action: OfflineAction): string[] {
  const key = (kind: string, id: unknown) =>
    typeof id === "string" && id.length > 0 ? [`${kind}:${id}`] : [];

  switch (action.type) {
    case "startFreight":
    case "completeFreight":
    case "updateFreight":
      return key("freight", action.payload?.freightId);
    case "deleteFreight":
      return key("freight", action.payload?.id);
    case "finishTrip":
      return [
        ...key("trip", action.payload?.tripId),
        ...key("freight", action.payload?.activeFreightId),
      ];
    case "addFueling":
    case "updateFueling":
    case "deleteFueling":
      return key("fueling", action.payload?.id);
    case "updateExpense":
    case "deleteExpense":
      return key("expense", action.payload?.id);
    case "updatePersonalExpense":
    case "deletePersonalExpense":
      return key("personal-expense", action.payload?.id);
    default:
      // Inclusões sem identificador estável não bloqueiam outros registros.
      return [];
  }
}

function withReceivableDefaults<T extends Record<string, unknown>>(payload: T): T {
  const hasReceivablePlanType = Object.hasOwn
    ? Object.hasOwn(payload, "receivable_plan_type")
    : Object.prototype.hasOwnProperty.call(
      payload,
      "receivable_plan_type",
    );
  return {
    ...payload,
    advance_amount: (payload.advance_amount as number) ?? 0,
    payer_name: (payload.payer_name as string) ?? null,
    delivery_proof_status: (payload.delivery_proof_status as string) ?? "not_required",
    balance_release_mode: (payload.balance_release_mode as string) ?? "none",
    balance_adjustments: payload.balance_adjustments ?? [],
    ...(hasReceivablePlanType
      ? { receivable_plan_type: (payload.receivable_plan_type as string) ?? "undefined" }
      : {}),
  };
}

function recordRouteFailure(
  action: OfflineAction,
  diagnostic: FreightRouteResolution["diagnostic"],
  failures: string[],
) {
  if (diagnostic.distanceKm !== null) return;
  const { origin, destination, tripId, trip_id, freightId } = action.payload;
  const { reason, originQueryUsed, destinationQueryUsed } = diagnostic;
  failures.push(buildRouteFailureDetails({ reason, originQueryUsed, destinationQueryUsed }));
  console.error("Falha ao resolver rota durante sincronização offline de frete", {
    action: action.type,
    tripId: tripId ?? trip_id,
    freightId,
    origin,
    destination,
    reason,
    originQueryUsed,
    destinationQueryUsed,
  });
}

async function addOfflineFreight(action: OfflineAction, context: SyncContext) {
  const { checked, userId, routeSyncFailures } = context;
  const { estimatedDistance, diagnostic } =
    await resolveFreightEstimatedDistance({
      userId,
      origin: action.payload.origin,
      destination: action.payload.destination,
    });

  const id = await ensureOfflineRecordId(action, userId);
  if (context.isCancelled()) throw new Error("Sincronização interrompida.");
  await ensureReplayInsert(
    supabase.from("freights").insert(withReceivableDefaults({
      ...action.payload,
      id,
      user_id: userId,
      estimated_distance: estimatedDistance,
    })),
    () => checked(() => supabase.from("freights").select("id")
      .eq("id", id).eq("user_id", userId).eq("trip_id", action.payload.trip_id).maybeSingle()),
    "Falha ao sincronizar inclusão de frete.",
  );

  saveOfflineRecalculation(userId, action.id, action.payload.trip_id);

  recordRouteFailure(action, diagnostic, routeSyncFailures);
}

async function updateOfflineFreight(action: OfflineAction, context: SyncContext) {
  const { checked, userId, routeSyncFailures } = context;
  const { data: currentFreight } = await checked(() => supabase
    .from("freights")
    .select("origin, destination, estimated_distance, trip_id")
    .eq("id", action.payload.freightId)
    .maybeSingle());

  if (!currentFreight) throw new Error("Frete não encontrado para sincronização.");

  const routeChanged =
    currentFreight.origin !== action.payload.origin ||
    currentFreight.destination !== action.payload.destination;
  const shouldRefreshRoute =
    routeChanged || action.payload.forceRouteRefresh;
  let nextEstimatedDistance = currentFreight.estimated_distance || 0;

  if (shouldRefreshRoute) {
    const { estimatedDistance, diagnostic } =
      await refreshFreightEstimatedDistance({
        origin: action.payload.origin,
        destination: action.payload.destination,
        userId,
      });

    recordRouteFailure(action, diagnostic, routeSyncFailures);
    nextEstimatedDistance = estimatedDistance;
  }

  await confirmUpdatedRow(checked(() => supabase
    .from("freights")
    .update(withReceivableDefaults({
      origin: action.payload.origin,
      destination: action.payload.destination,
      km_initial: action.payload.km_initial,
      gross_value: action.payload.gross_value,
      commission_percent: action.payload.commission_percent,
      commission_value: action.payload.commission_value,
      estimated_distance: nextEstimatedDistance,
      payment_due_date: action.payload.payment_due_date ?? null,
      amount_received: action.payload.amount_received ?? 0,
      advance_amount: action.payload.advance_amount,
      payer_name: action.payload.payer_name,
      delivery_proof_status: action.payload.delivery_proof_status,
      balance_release_mode: action.payload.balance_release_mode,
      balance_adjustments: action.payload.balance_adjustments,
      receivable_plan_type: action.payload.receivable_plan_type,
    }))
    .eq("id", action.payload.freightId).eq("user_id", userId).select("id")));

  saveOfflineRecalculation(userId, action.id, currentFreight.trip_id);
}

async function deleteOfflineFreight(action: OfflineAction, { checked, userId }: SyncContext) {
  const { data: freight } = await checked(() => supabase
    .from("freights")
    .select("trip_id")
    .eq("id", action.payload.id)
    .maybeSingle());

  // Guarde a viagem enquanto o frete ainda pode ser consultado numa nova tentativa.
  if (freight?.trip_id) {
    saveOfflineRecalculation(userId, action.id, freight.trip_id);
  }
  await checked(() => supabase.from("freights").delete().eq("id", action.payload.id));
}

async function confirmUpdatedRow(
  result: Promise<{ data: { id: string }[] | null }>,
) {
  const { data } = await result;
  if (!data?.length) throw new Error("Registro não encontrado ou inacessível; alteração offline preservada.");
}

function updateFreightStatus(
  { checked, userId }: SyncContext,
  freightId: string,
  status: "in_progress" | "completed",
) {
  return confirmUpdatedRow(checked(() => supabase.from("freights").update({ status })
    .eq("id", freightId).eq("user_id", userId).select("id")));
}

async function completeOfflineFreight(action: OfflineAction, context: SyncContext) {
  const { checked } = context;
  const { freightId, tripId, option } = action.payload;
  await updateFreightStatus(context, freightId, "completed");

  if (option !== "start_next_if_planned") return;
  const { data: nextPlanned } = await checked(() => supabase
    .from("freights")
    .select("id")
    .eq("trip_id", tripId)
    .eq("status", "planned")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle());

  if (nextPlanned?.id) {
    await updateFreightStatus(context, nextPlanned.id, "in_progress");
  }
}

async function finishOfflineTrip(action: OfflineAction, context: SyncContext) {
  const { checked, userId } = context;
  const { activeFreightId, tripId, finalTripDistance, arrivalKm, vehicleId } = action.payload;
  if (activeFreightId) {
    await updateFreightStatus(context, activeFreightId, "completed");
  }

  await confirmUpdatedRow(checked(() => supabase
    .from("trips")
    .update({
      status: "finished",
      finished_at: new Date().toISOString(),
      estimated_distance: finalTripDistance,
    })
    .eq("id", tripId).eq("user_id", userId).select("id")));

  if (arrivalKm != null) {
    await confirmUpdatedRow(checked(() => supabase
      .from("vehicles")
      .update({ current_km: arrivalKm })
      .eq("id", vehicleId).eq("user_id", userId).select("id")));
  }
}

async function saveOfflineFueling(action: OfflineAction, userId: string) {
  const payload = action.payload;
  const persist = action.type === "addFueling" ? persistFuelingAdd : persistFuelingUpdate;

  await persist({
    userId,
    tripId: payload.trip_id,
    fuelingId: payload.id,
    fueling: {
      stationName: payload.station,
      totalValue: payload.total_value,
      liters: payload.liters,
      kmCurrent: payload.km_current,
      date: payload.date,
      fullTank: payload.full_tank ?? true,
      receiptUrl: payload.receipt_url || undefined,
    },
  });
}

async function addOfflineExpense(
  action: OfflineAction,
  { userId, checked, isCancelled }: SyncContext,
  table: "expenses" | "personal_expenses",
) {
  const id = await ensureOfflineRecordId(action, userId);
  if (isCancelled()) throw new Error("Sincronização interrompida.");
  await ensureReplayInsert(
    supabase.from(table).insert({ ...action.payload, id, user_id: userId }),
    () => checked(() => supabase.from(table).select("id")
      .eq("id", id).eq("user_id", userId).maybeSingle()),
    "Falha ao sincronizar inclusão de despesa.",
  );
}

function applyOfflineAction(action: OfflineAction, context: SyncContext): Promise<unknown> {
  const { checked, userId } = context;
  const { payload } = action;
  switch (action.type) {
    case "addExpense":
    case "addPersonalExpense": {
      const table = action.type === "addExpense" ? "expenses" : "personal_expenses";
      return addOfflineExpense(action, context, table);
    }
    case "updateExpense":
    case "updatePersonalExpense": {
      const table = action.type === "updateExpense" ? "expenses" : "personal_expenses";
      return confirmUpdatedRow(checked(() => supabase.from(table).update({
        category: payload.category,
        description: payload.description,
        value: payload.value,
        date: payload.date,
        receipt_url: payload.receipt_url,
      }).eq("id", payload.id).eq("user_id", userId).select("id")));
    }
    case "deleteExpense":
    case "deletePersonalExpense": {
      const table = action.type === "deleteExpense" ? "expenses" : "personal_expenses";
      return checked(() => supabase.from(table).delete().eq("id", payload.id));
    }
    case "addFueling":
    case "updateFueling":
      return saveOfflineFueling(action, userId);
    case "deleteFueling":
      return persistFuelingDelete({ userId, tripId: payload.trip_id, fuelingId: payload.id });
    case "addFreight":
      return addOfflineFreight(action, context);
    case "updateFreight":
      return updateOfflineFreight(action, context);
    case "deleteFreight":
      return deleteOfflineFreight(action, context);
    case "startFreight":
      return updateFreightStatus(context, payload.freightId, "in_progress");
    case "completeFreight":
      return completeOfflineFreight(action, context);
    case "finishTrip":
      return finishOfflineTrip(action, context);
    default:
      throw new Error("Tipo de operação offline desconhecido.");
  }
}

function inOrder<T>(items: Iterable<T>, run: (item: T) => Promise<void>): Promise<void> {
  // Cada etapa pode depender dos dados confirmados pela anterior.
  return Array.from(items).reduce(
    (previous, item) => previous.then(() => run(item)),
    Promise.resolve(),
  );
}

async function replayQueue(queue: OfflineAction[], context: SyncContext) {
  const blockedRecords = new Set<string>();
  let errors = 0;
  await inOrder(queue, async (action) => {
    if (context.isCancelled()) return;
    const orderKeys = getOfflineOrderKeys(action);
    if (orderKeys.some((key) => blockedRecords.has(key))) return;

    try {
      await applyOfflineAction(action, context);
      if (context.isCancelled()) return;
      await removeFromQueue(action.id, context.userId);
    } catch (error) {
      // Preserva a ordem do registro sem impedir o avanço dos demais.
      orderKeys.forEach((key) => blockedRecords.add(key));
      console.error("Failed to sync action:", action, error);
      errors++;
    }
  });
  return errors;
}

async function recalculatePendingTrips(
  pendingByTrip: Map<string, string[]>,
  { userId, isCancelled, checked }: SyncContext,
) {
  const pendingByVehicle = new Map<string, string[]>();
  let errors = 0;
  await inOrder(pendingByTrip, async ([tripId, keys]) => {
    if (isCancelled()) return;
    try {
      const { data: trip } = await checked(() => supabase
        .from("trips")
        .select("id, vehicle_id")
        .eq("id", tripId)
        .eq("user_id", userId)
        .maybeSingle());
      if (isCancelled()) return;
      if (!trip) {
        // Não há dados derivados a recalcular para uma viagem que não existe na conta.
        keys.forEach((key) => removeOfflineRecalculation(userId, key));
        return;
      }

      await updateTripEstimatedDistanceBySum(tripId);
      if (isCancelled()) return;
      const vehicleKeys = pendingByVehicle.get(trip.vehicle_id) ?? [];
      pendingByVehicle.set(trip.vehicle_id, [...vehicleKeys, ...keys]);
    } catch (error) {
      console.error("Falha no recálculo da viagem após sincronização offline", error);
      errors++;
    }
  });
  return { pendingByVehicle, errors };
}

async function recalculatePendingVehicles(
  pendingByVehicle: Map<string, string[]>,
  { userId, isCancelled }: SyncContext,
) {
  let errors = 0;
  await inOrder(pendingByVehicle, async ([vehicleId, keys]) => {
    if (isCancelled()) return;
    try {
      await recalculateVehicleKm(vehicleId);
      if (isCancelled()) return;
      keys.forEach((key) => removeOfflineRecalculation(userId, key));
    } catch (error) {
      console.error("Falha no recálculo do veículo após sincronização offline", error);
      errors++;
    }
  });
  return errors;
}

function makeCheckedRequest(isCancelled: () => boolean): CheckedRequest {
  return async (request) => {
    if (isCancelled()) throw new Error("Sincronização interrompida.");
    const result = await request();
    if (result.error) throw new Error(result.error.message || "Falha ao sincronizar.");
    return result;
  };
}

export async function syncOfflineQueue(userId: string, isCancelled: () => boolean) {
  const queue = getOfflineQueue(userId);
  if (queue.length === 0 && getOfflineRecalculations(userId).length === 0) return;

  const context: SyncContext = {
    userId,
    isCancelled,
    checked: makeCheckedRequest(isCancelled),
    routeSyncFailures: [],
  };
  const replayErrors = await replayQueue(queue, context);
  if (isCancelled()) return;

  const pendingByTrip = new Map<string, string[]>();
  for (const { key, tripId } of getOfflineRecalculations(userId)) {
    const keys = pendingByTrip.get(tripId) ?? [];
    keys.push(key);
    pendingByTrip.set(tripId, keys);
  }

  const { pendingByVehicle, errors: tripErrors } = await recalculatePendingTrips(pendingByTrip, context);
  const vehicleErrors = await recalculatePendingVehicles(pendingByVehicle, context);
  return { errors: replayErrors + tripErrors + vehicleErrors, routeFailures: context.routeSyncFailures };
}

import { persistReceipt } from "@/lib/receiptStorage";
import {
  completeFreightViaRpc,
  isRpcUnavailable,
  isUuid,
} from "@/lib/freightCompletionRpc";
import { supabase } from "@/integrations/supabase/client";
import { hasUnreadableOfflineQueue } from "@/lib/offlineStorageStatus";
import { ensureOfflinePromotionTarget, ensureOfflineRecordId, getOfflineQueue, removeFromQueue, type OfflineAction } from "@/lib/offlineQueue";
import {
  getOfflineRecalculations,
  removeOfflineRecalculation,
  saveOfflineRecalculation,
  type OfflineRecalculation,
} from "@/lib/offlineRecalculations";
import {
  buildRouteFailureDetails,
  ensureReplayInsert,
  persistFuelingAdd,
  persistFuelingDelete,
  persistFuelingUpdate,
  recalculateVehicleKm,
  recalculateAfterConfirmedWrite,
  reprocessVehicleFuelings,
  refreshFreightEstimatedDistance,
  resolveFreightEstimatedDistance,
  updateTripEstimatedDistanceBySum,
  type FreightRouteResolution,
} from "./helpers";

type CheckedRequest = <T extends { error: { message?: string } | null }>(
  request: () => PromiseLike<T>,
  committedWrite?: boolean,
) => Promise<T>;

interface SyncContext {
  userId: string;
  isCancelled: () => boolean;
  checked: CheckedRequest;
  routeSyncFailures: string[];
  blockedRecords: Set<string>;
}

function getOfflineOrderKeys(action: OfflineAction): string[] {
  const key = (kind: string, id: unknown) =>
    typeof id === "string" && id.length > 0 ? [`${kind}:${id}`] : [];

  switch (action.type) {
    case "updateFreight":
      return key("freight", action.payload?.freightId);
    case "startFreight":
    case "completeFreight":
      return [
        ...key("trip", action.payload?.tripId),
        ...key("freight", action.payload?.freightId),
        ...key("freight", action.payload?.promotionTargetId),
      ];
    case "addFreight":
      return [...key("trip", action.payload?.trip_id), ...key("freight", action.payload?.id)];
    case "deleteFreight":
      return [...key("trip", action.payload?.tripId), ...key("freight", action.payload?.id)];
    case "finishTrip":
      return [
        ...key("trip", action.payload?.tripId),
        ...key("freight", action.payload?.activeFreightId),
      ];
    case "addFueling":
    case "updateFueling":
    case "deleteFueling":
      return key("fueling", action.payload?.id);
    case "addExpense":
    case "updateExpense":
    case "deleteExpense":
      return key("expense", action.payload?.id);
    case "addPersonalExpense":
    case "updatePersonalExpense":
    case "deletePersonalExpense":
      return key("personal-expense", action.payload?.id);
    default:
      // Operações desconhecidas ficam preservadas sem bloquear registros independentes.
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
    .select("origin, destination, estimated_distance, trip_id, km_initial")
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
    .eq("id", action.payload.freightId).eq("user_id", userId).select("id"), true));

  saveOfflineRecalculation(
    userId,
    action.id,
    currentFreight.trip_id,
    currentFreight.km_initial > action.payload.km_initial,
  );
}

async function deleteOfflineFreight(action: OfflineAction, { checked, userId }: SyncContext) {
  const { data: freight } = await checked(() => supabase
    .from("freights")
    .select("trip_id, status")
    .eq("id", action.payload.id).eq("user_id", userId)
    .maybeSingle());

  // Guarde a viagem enquanto o frete ainda pode ser consultado numa nova tentativa.
  if (freight?.trip_id) {
    saveOfflineRecalculation(
      userId,
      action.id,
      freight.trip_id,
      freight.status === "in_progress" || freight.status === "completed",
    );
  }
  await checked(() => supabase.from("freights").delete().eq("id", action.payload.id).eq("user_id", userId), true);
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
    .eq("id", freightId).eq("user_id", userId).select("id"), true));
}

/**
 * Replay do início de frete (fatia 2 da #245): condicional a partir de
 * "planned". Se o próprio frete já está em andamento (resposta perdida
 * ou outro dispositivo iniciou o mesmo), é sucesso idempotente. Se
 * outro frete da viagem está ativo, o índice único parcial recusa e o
 * erro preserva a ação na fila — nunca dois em andamento.
 */
async function startOfflineFreight(
  { checked, userId }: SyncContext,
  freightId: string,
) {
  const { data } = await checked(() => supabase.from("freights")
    .update({ status: "in_progress" })
    .eq("id", freightId).eq("user_id", userId).eq("status", "planned")
    .select("id"), true);
  if (data?.length) return;
  const { data: current } = await checked(() => supabase.from("freights")
    .select("id, status").eq("id", freightId).eq("user_id", userId)
    .maybeSingle(), true);
  // "completed" também é desfecho já aplicado: o início aconteceu e
  // outro dispositivo concluiu antes do replay; travar a fila aqui
  // bloquearia as ações seguintes da viagem sem ganho nenhum.
  if (current?.status === "in_progress" || current?.status === "completed") return;
  throw new Error("Registro não encontrado ou inacessível; alteração offline preservada.");
}

/**
 * Tenta a conclusão transacional (fatia 1 da #245). Retorna false só quando
 * a RPC ainda não existe em produção ou os IDs são legados sem UUID — aí o
 * replay segue pelo caminho antigo. Conflito real sobe e preserva a fila.
 */
async function tryCompleteFreightRpc(
  action: OfflineAction,
  promoteNext: boolean,
  promotionTargetId: string | null,
): Promise<boolean> {
  const { freightId, tripId } = action.payload;
  if (!isUuid(action.id) || !isUuid(tripId) || !isUuid(freightId)) return false;
  if (promotionTargetId !== null && !isUuid(promotionTargetId)) return false;
  try {
    await completeFreightViaRpc({
      operationId: action.id,
      tripId,
      freightId,
      promoteNext,
      promotionTargetId,
    });
    return true;
  } catch (error) {
    if (isRpcUnavailable(error)) return false;
    throw error;
  }
}

async function completeOfflineFreight(action: OfflineAction, context: SyncContext) {
  const { checked, userId, blockedRecords } = context;
  const { freightId, tripId, option } = action.payload;
  if (option !== "start_next_if_planned") {
    if (await tryCompleteFreightRpc(action, false, null)) return;
    await updateFreightStatus(context, freightId, "completed");
    return;
  }

  // Escolha e registre o próximo trecho antes de alterar o estado remoto.
  // Se uma tentativa anterior já promoveu esse trecho, não avance outro.
  let target: string | null = action.payload.promotionTargetId ?? null;
  if (action.payload.promotionTargetId === undefined) {
    const { data: nextPlanned } = await checked(() => supabase
      .from("freights")
      .select("id")
      .eq("trip_id", tripId).eq("user_id", userId)
      .eq("status", "planned")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle());
    if (nextPlanned?.id && (nextPlanned.id === freightId || blockedRecords.has(`freight:${nextPlanned.id}`))) {
      throw new Error("A promoção depende de uma alteração de frete ainda pendente.");
    }
    target = await ensureOfflinePromotionTarget(action, userId, nextPlanned?.id ?? null);
  }

  if (target && (target === freightId || blockedRecords.has(`freight:${target}`))) {
    throw new Error("A promoção depende de uma alteração de frete ainda pendente.");
  }

  // Fatia 1 da #245: concluir + promover numa transação, com o ID da fila
  // como chave idempotente — replay após resposta perdida devolve o recibo.
  // Destino nulo registrado significa "nenhum trecho escolhido": concluir
  // sem promover, nunca deixar a RPC escolher outro trecho depois.
  if (await tryCompleteFreightRpc(action, target !== null, target)) return;

  await updateFreightStatus(context, freightId, "completed");
  if (!target) return;

  const { data: next } = await checked(() => supabase.from("freights")
    .select("id,status").eq("id", target).eq("trip_id", tripId).eq("user_id", userId).maybeSingle());
  if (!next) {
    // A conclusão já foi aplicada; não escolha outro destino para promoção.
    return;
  }
  if (next.status === "in_progress" || next.status === "completed") return;
  if (next.status !== "planned") throw new Error("Estado inválido do frete escolhido.");

  const { data: active } = await checked(() => supabase.from("freights")
    .select("id").eq("trip_id", tripId).eq("user_id", userId)
    .eq("status", "in_progress").limit(1).maybeSingle());
  if (active) throw new Error("Outro frete está em andamento; promoção preservada na fila.");
  await confirmUpdatedRow(checked(() => supabase.from("freights").update({ status: "in_progress" })
    .eq("id", target).eq("user_id", userId).eq("status", "planned").select("id"), true));
}

async function finishOfflineTrip(action: OfflineAction, context: SyncContext) {
  const { checked, userId } = context;
  const payload = action.payload;
  const tripId = payload.tripId;

  if (typeof tripId !== "string" || tripId.length === 0) {
    throw new Error("A viagem da fila offline não foi identificada.");
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(action.id)) {
    throw new Error("A chave da operação offline está inválida; a fila foi preservada.");
  }

  const { data: trip } = await checked(() => supabase.from("trips")
    .select("id,vehicle_id,status,estimated_distance,st245_revision")
    .eq("id", tripId).eq("user_id", userId).maybeSingle());
  if (!trip) throw new Error("Viagem não encontrada para sincronização.");

  const vehicleId = typeof payload.vehicleId === "string" ? payload.vehicleId : trip.vehicle_id;
  if (vehicleId !== trip.vehicle_id) {
    throw new Error("O veículo da viagem mudou; a operação offline foi preservada.");
  }

  const { data: vehicle } = await checked(() => supabase.from("vehicles")
    .select("id,current_km,st245_revision")
    .eq("id", vehicleId).eq("user_id", userId).maybeSingle());
  if (!vehicle) throw new Error("Veículo não encontrado para sincronização.");

  const [{ data: freightRows }, { data: fuelingRows }] = await Promise.all([
    checked(() => supabase.from("freights")
      .select("id,status,km_initial")
      .eq("trip_id", tripId).eq("user_id", userId)),
    checked(() => supabase.from("fuelings")
      .select("km_current")
      .eq("trip_id", tripId).eq("user_id", userId)),
  ]);

  const freights = freightRows ?? [];
  const fuelings = fuelingRows ?? [];
  const plannedNow = freights
    .filter(freight => freight.status === "planned")
    .map(freight => freight.id)
    .sort((a, b) => a.localeCompare(b, "en"));
  const activeNow = freights
    .filter(freight => freight.status === "in_progress")
    .map(freight => freight.id)
    .sort((a, b) => a.localeCompare(b, "en"));

  const hasQueuedPlannedIds = Array.isArray(payload.plannedFreightIds);
  if (!hasQueuedPlannedIds && plannedNow.length > 0) {
    throw new Error("A fila antiga não registra a confirmação dos trechos pendentes. Abra a viagem e confirme novamente; a fila foi preservada.");
  }
  const plannedFreightIds = hasQueuedPlannedIds
    ? [...payload.plannedFreightIds].filter((id): id is string => typeof id === "string").sort((a, b) => a.localeCompare(b, "en"))
    : [];

  if (hasQueuedPlannedIds && plannedFreightIds.length !== payload.plannedFreightIds.length) {
    throw new Error("A lista de trechos da fila offline está inválida; a fila foi preservada.");
  }

  const hasQueuedActiveId = Object.prototype.hasOwnProperty.call(payload, "activeFreightId");
  if (!hasQueuedActiveId && activeNow.length > 0) {
    throw new Error("A fila antiga não registra o frete em andamento. Abra a viagem e finalize novamente; a fila foi preservada.");
  }
  const activeFreightId =
    typeof payload.activeFreightId === "string" ? payload.activeFreightId : null;

  const checkpoints = [
    ...fuelings.map(fueling => fueling.km_current),
    ...freights
      .filter(freight => freight.status === "in_progress" || freight.status === "completed")
      .map(freight => freight.km_initial),
  ].filter((km): km is number =>
    typeof km === "number" && Number.isFinite(km) && km >= 0
  );
  const computedStartKm = checkpoints.length > 0 ? Math.min(...checkpoints) : null;
  const computedMaxKm = Math.max(vehicle.current_km || 0, ...checkpoints);

  const expectedTripRevision =
    typeof payload.expectedTripRevision === "number"
      ? payload.expectedTripRevision
      : trip.st245_revision ?? 0;
  const expectedVehicleRevision =
    typeof payload.expectedVehicleRevision === "number"
      ? payload.expectedVehicleRevision
      : vehicle.st245_revision ?? 0;
  const expectedVehicleKm =
    typeof payload.expectedVehicleKm === "number"
      ? payload.expectedVehicleKm
      : vehicle.current_km || 0;
  const expectedTripDistance =
    typeof payload.expectedTripDistance === "number"
      ? payload.expectedTripDistance
      : trip.estimated_distance || 0;
  const expectedStartKm = Object.prototype.hasOwnProperty.call(payload, "expectedStartKm")
    ? payload.expectedStartKm
    : computedStartKm;
  const expectedMaxKm =
    typeof payload.expectedMaxKm === "number" ? payload.expectedMaxKm : computedMaxKm;

  if (
    typeof expectedTripRevision !== "number" ||
    typeof expectedVehicleRevision !== "number" ||
    typeof expectedVehicleKm !== "number" ||
    typeof expectedTripDistance !== "number" ||
    (expectedStartKm !== null && typeof expectedStartKm !== "number") ||
    typeof expectedMaxKm !== "number"
  ) {
    throw new Error("O snapshot de encerramento offline está incompleto; a fila foi preservada.");
  }

  const queuedArrivalKm = payload.arrivalKm == null || payload.arrivalKm === 0 ? null : payload.arrivalKm;
  if (queuedArrivalKm !== null && (
    typeof queuedArrivalKm !== "number" || !Number.isFinite(queuedArrivalKm) || queuedArrivalKm <= 0
  )) {
    throw new Error("O KM de chegada da fila offline está inválido; a fila foi preservada.");
  }

  // Uma fila antiga não pode rebaixar um odômetro que já avançou em outro
  // dispositivo. Nesse caso, encerra sem nova escrita de KM e preserva o
  // valor atual, mas mantém o snapshot da viagem e o distance informado na fila.
  const staleArrival = queuedArrivalKm !== null && queuedArrivalKm < computedMaxKm;
  const arrivalKm = staleArrival ? null : queuedArrivalKm;
  const rpcExpectedVehicleRevision = staleArrival
    ? vehicle.st245_revision ?? 0
    : expectedVehicleRevision;
  const rpcExpectedVehicleKm = staleArrival
    ? vehicle.current_km || 0
    : expectedVehicleKm;
  const rpcExpectedMaxKm = staleArrival ? computedMaxKm : expectedMaxKm;
  const finalTripDistance =
    typeof payload.finalTripDistance === "number"
      ? payload.finalTripDistance
      : arrivalKm !== null && expectedStartKm !== null
        ? Math.max(arrivalKm - expectedStartKm, 0)
        : expectedTripDistance;
  const finishedAt =
    typeof payload.finishedAt === "string" && Number.isFinite(Date.parse(payload.finishedAt))
      ? payload.finishedAt
      : typeof action.createdAt === "string" && Number.isFinite(Date.parse(action.createdAt))
        ? action.createdAt
        : new Date().toISOString();

  const { data: result } = await checked(() => supabase.rpc("finish_trip", {
    p_operation_id: action.id,
    p_trip_id: tripId,
    p_expected_trip_revision: expectedTripRevision,
    p_expected_vehicle_revision: rpcExpectedVehicleRevision,
    p_expected_vehicle_km: rpcExpectedVehicleKm,
    p_expected_trip_distance: expectedTripDistance,
    p_final_trip_distance: finalTripDistance,
    p_finished_at: finishedAt,
    p_expected_start_km: expectedStartKm,
    p_expected_max_km: rpcExpectedMaxKm,
    p_arrival_km: arrivalKm,
    p_active_freight_id: activeFreightId,
    p_planned_freight_ids: plannedFreightIds,
  }), true);

  if (!result || typeof result !== "object" || Array.isArray(result) || result.status !== "applied") {
    throw new Error("A RPC não confirmou o encerramento offline; a fila foi preservada.");
  }
}

async function saveOfflineFueling(action: OfflineAction, userId: string) {
  const payload = action.payload;
  const params = {
    userId,
    tripId: payload.trip_id,
    fuelingId: payload.id,
    fueling: {
      stationName: payload.station,
      totalValue: payload.total_value,
      liters: payload.liters,
      kmCurrent: payload.km_current,
      date: payload.date,
      fullTank: payload.full_tank ?? false,
      receiptUrl: payload.receipt_url || undefined,
    },
  };
  if (action.type === "addFueling") {
    await persistFuelingAdd({ ...params, offlineReplay: true });
  } else {
    await persistFuelingUpdate({ ...params, offlineReplay: true });
  }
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

async function replayDerivedCalculation(action: OfflineAction, context: SyncContext) {
  const { checked, userId } = context;
  const { vehicleId, tripId, reprocessFuelings, allowKmDecrease } = action.payload;
  const { data: vehicle } = await checked(() => supabase.from("vehicles")
    .select("id").eq("id", vehicleId).eq("user_id", userId).maybeSingle());
  // Sem veículo ou viagem na conta, não há dados derivados a recalcular.
  if (!vehicle) return;
  if (tripId) {
    const { data: trip } = await checked(() => supabase.from("trips")
      .select("id,status").eq("id", tripId).eq("user_id", userId).eq("vehicle_id", vehicleId).maybeSingle());
    if (!trip) return;
    if (trip.status === "finished") {
      // Um rateio pendente pode ser necessário mesmo após o encerramento.
      if (reprocessFuelings === true) await reprocessVehicleFuelings({ userId, vehicleId });
      return;
    }
  }
  await recalculateAfterConfirmedWrite({
    userId, vehicleId, tripId, reprocessFuelings: reprocessFuelings === true,
    offlineReplay: true, allowKmDecrease: allowKmDecrease === true,
  });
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
      }).eq("id", payload.id).eq("user_id", userId).select("id"), true));
    }
    case "deleteExpense":
    case "deletePersonalExpense": {
      const table = action.type === "deleteExpense" ? "expenses" : "personal_expenses";
      return checked(() => supabase.from(table).delete().eq("id", payload.id).eq("user_id", userId), true);
    }
    case "recalculateVehicle":
      return replayDerivedCalculation(action, context);
    case "addFueling":
    case "updateFueling":
      return saveOfflineFueling(action, userId);
    case "deleteFueling":
      return persistFuelingDelete({ userId, tripId: payload.trip_id, fuelingId: payload.id, offlineReplay: true });
    case "addFreight":
      return addOfflineFreight(action, context);
    case "updateFreight":
      return updateOfflineFreight(action, context);
    case "deleteFreight":
      return deleteOfflineFreight(action, context);
    case "startFreight":
      return startOfflineFreight(context, payload.freightId);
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
  const { blockedRecords } = context;
  let errors = 0;
  await inOrder(queue, async (action) => {
    if (context.isCancelled()) return;
    const orderKeys = getOfflineOrderKeys(action);
    if (orderKeys.some((key) => blockedRecords.has(key))) {
      orderKeys.forEach((key) => blockedRecords.add(key));
      return;
    }

    try {
      let prepared = action;
      if (["addExpense", "updateExpense", "addFueling", "updateFueling"].includes(action.type) && action.payload.receipt_url) {
        const receipt_url = await persistReceipt(action.payload.receipt_url, context.userId, context.isCancelled);
        if (context.isCancelled()) throw new Error("Sincronização interrompida.");
        prepared = { ...action, payload: { ...action.payload, receipt_url } };
      }
      await applyOfflineAction(prepared, context);
      // A confirmação local pertence à conta original, mesmo após desmontagem.
      await removeFromQueue(action.id, context.userId);
    } catch (error) {
      // Preserva a ordem do registro sem impedir o avanço dos demais.
      orderKeys.forEach((key) => blockedRecords.add(key));
      // Never log receipt contents or queued personal data.
      console.error("Failed to sync action:", action.type, error instanceof Error ? error.name : "Error");
      errors++;
    }
  });
  return errors;
}

async function recalculatePendingTrips(
  pendingByTrip: Map<string, OfflineRecalculation[]>,
  { userId, isCancelled, checked }: SyncContext,
) {
  const pendingByVehicle = new Map<string, OfflineRecalculation[]>();
  let errors = 0;
  await inOrder(pendingByTrip, async ([tripId, recalculations]) => {
    if (isCancelled()) return;
    try {
      const { data: trip } = await checked(() => supabase
        .from("trips")
        .select("id, vehicle_id, status")
        .eq("id", tripId)
        .eq("user_id", userId)
        .maybeSingle());
      if (isCancelled()) return;
      if (!trip) {
        // Não há dados derivados a recalcular para uma viagem que não existe na conta.
        recalculations.forEach(({ key }) => removeOfflineRecalculation(userId, key));
        return;
      }

      // Uma viagem encerrada já possui distância e odômetro finais definidos.
      // Recálculos de fretes anteriores não devem substituir esses valores.
      if (trip.status === "finished") {
        recalculations.forEach(({ key }) => removeOfflineRecalculation(userId, key));
        return;
      }
      await updateTripEstimatedDistanceBySum(tripId, true);
      if (isCancelled()) return;
      const vehicleRecalculations = pendingByVehicle.get(trip.vehicle_id) ?? [];
      pendingByVehicle.set(trip.vehicle_id, [...vehicleRecalculations, ...recalculations]);
    } catch (error) {
      console.error("Falha no recálculo da viagem após sincronização offline", error);
      errors++;
    }
  });
  return { pendingByVehicle, errors };
}

async function recalculatePendingVehicles(
  pendingByVehicle: Map<string, OfflineRecalculation[]>,
  { userId, isCancelled }: SyncContext,
) {
  let errors = 0;
  await inOrder(pendingByVehicle, async ([vehicleId, recalculations]) => {
    if (isCancelled()) return;
    try {
      // A flag legada indica intenção, não confirma a versão da leitura.
      // Não autorizar redução automática em replay (issue #245).
      await recalculateVehicleKm(vehicleId, true);
      if (isCancelled()) return;
      recalculations.forEach(({ key }) => removeOfflineRecalculation(userId, key));
    } catch (error) {
      console.error("Falha no recálculo do veículo após sincronização offline", error);
      errors++;
    }
  });
  return errors;
}

function makeCheckedRequest(isCancelled: () => boolean): CheckedRequest {
  return async (request, committedWrite = false) => {
    if (isCancelled()) throw new Error("Sincronização interrompida.");
    const result = await request();
    if (result.error) throw new Error(result.error.message || "Falha ao sincronizar.");
    // A resposta bem-sucedida de uma gravação é válida para a conta original.
    // Leituras e etapas posteriores ainda precisam respeitar o cancelamento.
    if (!committedWrite && isCancelled()) throw new Error("Sincronização interrompida.");
    return result;
  };
}

export async function syncOfflineQueue(userId: string, isCancelled: () => boolean) {
  const queue = getOfflineQueue(userId);
  const unreadable = hasUnreadableOfflineQueue(userId);
  if (unreadable) return { errors: 1, routeFailures: [], unreadable: true };
  if (queue.length === 0 && getOfflineRecalculations(userId).length === 0) return;

  const context: SyncContext = {
    userId,
    isCancelled,
    checked: makeCheckedRequest(isCancelled),
    routeSyncFailures: [],
    blockedRecords: new Set<string>(),
  };
  const replayErrors = await replayQueue(queue, context);
  if (isCancelled()) return;

  const pendingByTrip = new Map<string, OfflineRecalculation[]>();
  for (const recalculation of getOfflineRecalculations(userId)) {
    const recalculations = pendingByTrip.get(recalculation.tripId) ?? [];
    recalculations.push(recalculation);
    pendingByTrip.set(recalculation.tripId, recalculations);
  }

  const { pendingByVehicle, errors: tripErrors } = await recalculatePendingTrips(pendingByTrip, context);
  const vehicleErrors = await recalculatePendingVehicles(pendingByVehicle, context);
  return { errors: replayErrors + tripErrors + vehicleErrors, routeFailures: context.routeSyncFailures, unreadable: false };
}

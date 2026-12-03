import React, { useState, useCallback, useEffect } from "react";
import { AppData, MaintenanceService } from "@/types";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/context/auth-context";
import {
  isOnline,
  getOfflineQueue,
  removeFromQueue,
  setCachedData,
  getCachedData,
  type OfflineAction,
} from "@/lib/offlineQueue";
import { toast } from "@/hooks/use-toast";
import { hasLegacyOfflineWork, hasUnreadableOfflineQueue } from "@/lib/offlineStorageStatus";
import { OFFLINE_QUEUE_ENQUEUED_EVENT } from "@/lib/offlineStorageKeys";
import { getOfflineRecalculations, saveOfflineRecalculation, removeOfflineRecalculation } from "@/lib/offlineRecalculations";
import { runOfflineSyncExclusive } from "@/lib/offlineSyncLock";

import { AppContext } from "@/context/app-context";
import {
  mapVehicleRow,
  mapMaintenanceServiceRow,
  buildFreightsMap,
  buildFuelingsMap,
  buildExpensesMap,
  buildPersonalExpensesMap,
  buildTripsFromRows,
} from "@/lib/mappers";
import {
  showActionNotice,
  buildRouteFailureDetails,
  buildOfflineSyncRouteToast,
  resolveFreightEstimatedDistance,
  updateTripEstimatedDistanceBySum,
  recalculateVehicleKm,
  persistFuelingAdd,
  persistFuelingUpdate,
  persistFuelingDelete,
} from "@/context/mutations/helpers";
import { useVehicleMutations } from "@/context/mutations/useVehicleMutations";
import { useTripMutations } from "@/context/mutations/useTripMutations";
import { useFreightMutations } from "@/context/mutations/useFreightMutations";
import { useFuelingMutations } from "@/context/mutations/useFuelingMutations";
import { useExpenseMutations } from "@/context/mutations/useExpenseMutations";
import { useMaintenanceMutations } from "@/context/mutations/useMaintenanceMutations";

function getOfflineOrderKey(action: OfflineAction): string | null {
  const key = (kind: string, id: unknown) =>
    typeof id === "string" && id.length > 0 ? `${kind}:${id}` : null;

  switch (action?.type) {
    case "startFreight":
    case "completeFreight":
    case "updateFreight":
      return key("freight", action.payload?.freightId);
    case "deleteFreight":
      return key("freight", action.payload?.id);
    case "finishTrip":
      return key("freight", action.payload?.activeFreightId);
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
      return null;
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

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  return (
    <AccountAppProvider key={user ? `account:${user.id}` : "anonymous"} user={user}>
      {children}
    </AccountAppProvider>
  );
};

const AccountAppProvider: React.FC<{
  children: React.ReactNode;
  user: ReturnType<typeof useAuth>["user"];
}> = ({ children, user }) => {
  const userId = user?.id;
  const [data, setData] = useState<AppData>(
    () =>
      getCachedData<AppData>(userId) || {
        vehicles: [],
        trips: [],
        maintenanceServices: [],
      },
  );
  const [loading, setLoading] = useState(true);
  const [personalExpensesEnabled, setPersonalExpensesEnabledState] =
    useState(false);

  const fetchData = useCallback(
    async (options?: { throwOnError?: boolean }) => {
      if (!userId) {
        setData({ vehicles: [], trips: [], maintenanceServices: [] });
        setLoading(false);
        return;
      }

      if (!isOnline()) {
        const cached = getCachedData<AppData>(userId);
        if (cached) setData(cached);
        setLoading(false);
        return;
      }

      try {
        const [
          vehiclesRes,
          tripsRes,
          freightsRes,
          fuelingsRes,
          expensesRes,
          maintRes,
          personalExpRes,
          profileRes,
        ] = await Promise.all([
          supabase
            .from("vehicles")
            .select("*")
            .eq("user_id", userId)
            .order("created_at", { ascending: false }),
          supabase
            .from("trips")
            .select("*")
            .eq("user_id", userId)
            .order("created_at", { ascending: false }),
          supabase
            .from("freights")
            .select("*")
            .eq("user_id", userId)
            .order("created_at", { ascending: true }),
          supabase
            .from("fuelings")
            .select("*")
            .eq("user_id", userId)
            .order("created_at", { ascending: true }),
          supabase
            .from("expenses")
            .select("*")
            .eq("user_id", userId)
            .order("created_at", { ascending: true }),
          supabase
            .from("maintenance_services")
            .select("*")
            .eq("user_id", userId)
            .order("created_at", { ascending: true }),
          supabase
            .from("personal_expenses")
            .select("*")
            .eq("user_id", userId)
            .order("created_at", { ascending: true }),
          supabase
            .from("profiles")
            .select("personal_expenses_enabled")
            .eq("user_id", userId)
            .single(),
        ]);

        if (vehiclesRes.error) throw vehiclesRes.error;
        if (tripsRes.error) throw tripsRes.error;
        if (freightsRes.error) throw freightsRes.error;
        if (fuelingsRes.error) throw fuelingsRes.error;
        if (expensesRes.error) throw expensesRes.error;
        if (maintRes.error) throw maintRes.error;
        if (personalExpRes.error) throw personalExpRes.error;
        if (profileRes.error && profileRes.error.code !== "PGRST116")
          throw profileRes.error;

        if (profileRes.data) {
          const profile = profileRes.data as {
            personal_expenses_enabled: boolean | null;
          };
          setPersonalExpensesEnabledState(
            profile.personal_expenses_enabled || false,
          );
        }

        const vehicles = (vehiclesRes.data || []).map(mapVehicleRow);

        const freightsMap = buildFreightsMap((freightsRes.data || []) as unknown as import("@/lib/mappers").FreightRow[]);
        const fuelingsMap = buildFuelingsMap(fuelingsRes.data || []);
        const expensesMap = buildExpensesMap(expensesRes.data || []);
        const personalExpMap = buildPersonalExpensesMap(personalExpRes.data || []);

        const trips = buildTripsFromRows({
          tripRows: tripsRes.data || [],
          freightsMap,
          fuelingsMap,
          expensesMap,
          personalExpMap,
        });

        const maintenanceServices: MaintenanceService[] = (maintRes.data || []).map(
          mapMaintenanceServiceRow,
        );

        const appData = { vehicles, trips, maintenanceServices };
        setData(appData);
        setCachedData(appData, userId);
      } catch (err) {
        console.error("Error fetching data:", err);
        const cached = getCachedData<AppData>(userId);
        if (cached) setData(cached);
        if (options?.throwOnError) {
          throw err instanceof Error
            ? err
            : new Error("Falha ao recarregar dados.");
        }
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (!userId) return;
    if (hasLegacyOfflineWork()) {
      showActionNotice("Registros offline antigos preservados", "Não limpe os dados do aplicativo. A recuperação exige identificar a conta original.");
    }
    if (hasUnreadableOfflineQueue(userId)) {
      showActionNotice("Fila offline ilegível", "Não limpe os dados do aplicativo. Procure suporte para recuperar os registros.");
    }
  }, [userId]);

  // Sincroniza na reconexão e após gravações que terminam com a rede disponível.
  useEffect(() => {
    let cancelled = false;
    let syncPending = false;
    let syncRequested = false;
    const syncQueue = async () => {
      if (cancelled || !userId || !isOnline()) return;
      if (syncPending) {
        syncRequested = true;
        return;
      }
      syncPending = true;
      try {
        await runOfflineSyncExclusive(userId, async () => {
          if (cancelled || !isOnline()) return;
          const queue = getOfflineQueue(userId);
          if (queue.length === 0 && getOfflineRecalculations(userId).length === 0) return;
          const checked = async <T extends { error: { message?: string } | null },>(request: () => PromiseLike<T>): Promise<T> => {
            if (cancelled) throw new Error("Sincronização interrompida.");
            const result = await request();
            if (result.error) throw new Error(result.error.message || "Falha ao sincronizar.");
            return result;
          };

          let syncErrors = 0;
          const routeSyncFailures: string[] = [];
          const blockedRecords = new Set<string>();

          for (const action of queue) {
            if (cancelled) return;
            const orderKey = getOfflineOrderKey(action);
            if (orderKey !== null && blockedRecords.has(orderKey)) continue;
            try {
              switch (action.type) {
                case "addExpense":
                  await checked(() => supabase
                    .from("expenses")
                    .insert({ ...action.payload, user_id: userId }));
                  break;
                case "addFueling":
                  await persistFuelingAdd({
                    userId: userId,
                    tripId: action.payload.trip_id,
                    fuelingId: action.payload.id,
                    fueling: {
                      stationName: action.payload.station,
                      totalValue: action.payload.total_value,
                      liters: action.payload.liters,
                      kmCurrent: action.payload.km_current,
                      date: action.payload.date,
                      fullTank: action.payload.full_tank ?? true,
                      receiptUrl: action.payload.receipt_url || undefined,
                    },
                  });
                  break;
                case "updateFueling":
                  await persistFuelingUpdate({
                    userId: userId,
                    tripId: action.payload.trip_id,
                    fuelingId: action.payload.id,
                    fueling: {
                      stationName: action.payload.station,
                      totalValue: action.payload.total_value,
                      liters: action.payload.liters,
                      kmCurrent: action.payload.km_current,
                      date: action.payload.date,
                      fullTank: action.payload.full_tank ?? true,
                      receiptUrl: action.payload.receipt_url || undefined,
                    },
                  });
                  break;
                case "addPersonalExpense":
                  await checked(() => supabase
                    .from("personal_expenses")
                    .insert({ ...action.payload, user_id: userId }));
                  break;
                case "addFreight": {
                  const { estimatedDistance, diagnostic } =
                    await resolveFreightEstimatedDistance({
                      userId: userId,
                      origin: action.payload.origin,
                      destination: action.payload.destination,
                    });

                  await checked(() => supabase.from("freights").insert(
                    withReceivableDefaults({
                      ...action.payload,
                      user_id: userId,
                      estimated_distance: estimatedDistance,
                    }),
                  ));

                  saveOfflineRecalculation(userId, action.id, action.payload.trip_id);

                  if (diagnostic.distanceKm === null) {
                    const details = buildRouteFailureDetails({
                      reason: diagnostic.reason,
                      originQueryUsed: diagnostic.originQueryUsed,
                      destinationQueryUsed: diagnostic.destinationQueryUsed,
                    });
                    routeSyncFailures.push(details);
                    console.error(
                      "Falha ao resolver rota durante sync offline de frete",
                      {
                        tripId: action.payload.trip_id,
                        origin: action.payload.origin,
                        destination: action.payload.destination,
                        reason: diagnostic.reason,
                        originQueryUsed: diagnostic.originQueryUsed,
                        destinationQueryUsed: diagnostic.destinationQueryUsed,
                      },
                    );
                  }
                  break;
                }
                case "deleteFreight": {
                  const { data: freightBeforeDelete } = await checked(() => supabase
                    .from("freights")
                    .select("trip_id")
                    .eq("id", action.payload.id)
                    .maybeSingle());

                  await checked(() => supabase
                    .from("freights")
                    .delete()
                    .eq("id", action.payload.id));

                  if (freightBeforeDelete?.trip_id) {
                    saveOfflineRecalculation(userId, action.id, freightBeforeDelete.trip_id);
                  }
                  break;
                }
                case "startFreight":
                  await checked(() => supabase
                    .from("freights")
                    .update({ status: "in_progress" })
                    .eq("id", action.payload.freightId));
                  break;
                case "completeFreight": {
                  await checked(() => supabase
                    .from("freights")
                    .update({ status: "completed" })
                    .eq("id", action.payload.freightId));

                  if (action.payload.option === "start_next_if_planned") {
                    const { data: nextPlanned } = await checked(() => supabase
                      .from("freights")
                      .select("id")
                      .eq("trip_id", action.payload.tripId)
                      .eq("status", "planned")
                      .order("created_at", { ascending: true })
                      .limit(1)
                      .maybeSingle());

                    if (nextPlanned?.id) {
                      await checked(() => supabase
                        .from("freights")
                        .update({ status: "in_progress" })
                        .eq("id", nextPlanned.id));
                    }
                  }
                  break;
                }
                case "updateFreight": {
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
                    const { refreshFreightEstimatedDistance } = await import(
                      "@/context/mutations/helpers"
                    );
                    const { estimatedDistance, diagnostic: distanceDiagnostic } =
                      await refreshFreightEstimatedDistance({
                        origin: action.payload.origin,
                        destination: action.payload.destination,
                        userId: userId,
                      });

                    if (distanceDiagnostic.distanceKm === null) {
                      const details = buildRouteFailureDetails({
                        reason: distanceDiagnostic.reason,
                        originQueryUsed: distanceDiagnostic.originQueryUsed,
                        destinationQueryUsed: distanceDiagnostic.destinationQueryUsed,
                      });
                      routeSyncFailures.push(details);
                      console.error(
                        "Falha ao resolver rota durante sync offline de updateFreight",
                        {
                          tripId: action.payload.tripId,
                          freightId: action.payload.freightId,
                          origin: action.payload.origin,
                          destination: action.payload.destination,
                          reason: distanceDiagnostic.reason,
                          originQueryUsed: distanceDiagnostic.originQueryUsed,
                          destinationQueryUsed: distanceDiagnostic.destinationQueryUsed,
                        },
                      );
                    }

                    nextEstimatedDistance = estimatedDistance;
                  }

                  await checked(() => supabase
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
                    .eq("id", action.payload.freightId));

                  saveOfflineRecalculation(userId, action.id, currentFreight.trip_id);
                  break;
                }
                case "deleteFueling":
                  await persistFuelingDelete({
                    userId: userId,
                    tripId: action.payload.trip_id,
                    fuelingId: action.payload.id,
                  });
                  break;
                case "updateExpense":
                  await checked(() => supabase
                    .from("expenses")
                    .update({
                      category: action.payload.category,
                      description: action.payload.description,
                      value: action.payload.value,
                      date: action.payload.date,
                      receipt_url: action.payload.receipt_url,
                    })
                    .eq("id", action.payload.id));
                  break;
                case "deleteExpense":
                  await checked(() => supabase
                    .from("expenses")
                    .delete()
                    .eq("id", action.payload.id));
                  break;
                case "updatePersonalExpense":
                  await checked(() => supabase
                    .from("personal_expenses")
                    .update({
                      category: action.payload.category,
                      description: action.payload.description,
                      value: action.payload.value,
                      date: action.payload.date,
                    })
                    .eq("id", action.payload.id));
                  break;
                case "deletePersonalExpense":
                  await checked(() => supabase
                    .from("personal_expenses")
                    .delete()
                    .eq("id", action.payload.id));
                  break;
                case "finishTrip":
                  if (action.payload.activeFreightId) {
                    await checked(() => supabase
                      .from("freights")
                      .update({ status: "completed" })
                      .eq("id", action.payload.activeFreightId));
                  }
                  await checked(() => supabase
                    .from("trips")
                    .update({
                      status: "finished",
                      finished_at: new Date().toISOString(),
                      estimated_distance: action.payload.finalTripDistance,
                    })
                    .eq("id", action.payload.tripId));
                  if (action.payload.arrivalKm != null) {
                    await checked(() => supabase
                      .from("vehicles")
                      .update({ current_km: action.payload.arrivalKm })
                      .eq("id", action.payload.vehicleId));
                  }
                  break;
                default:
                  throw new Error("Tipo de operação offline desconhecido.");
              }
              await removeFromQueue(action.id, userId);
            } catch (err) {
              // Preserva a ordem do registro sem impedir o avanço dos demais.
              if (orderKey !== null) blockedRecords.add(orderKey);
              console.error("Failed to sync action:", action, err);
              syncErrors++;
            }
          }

          if (cancelled) return;
          const pendingByTrip = new Map<string, string[]>();
          for (const entry of getOfflineRecalculations(userId)) {
            const keys = pendingByTrip.get(entry.tripId) ?? [];
            keys.push(entry.key);
            pendingByTrip.set(entry.tripId, keys);
          }
          const pendingByVehicle = new Map<string, string[]>();
          for (const [tripId, keys] of pendingByTrip) {
            if (cancelled) return;
            try {
              const { data: trip } = await checked(() => supabase
                .from("trips")
                .select("id, vehicle_id")
                .eq("id", tripId)
                .eq("user_id", userId)
                .maybeSingle());
              if (cancelled) return;
              if (!trip) {
                // Não há dados derivados a recalcular para uma viagem que não existe na conta.
                for (const key of keys) removeOfflineRecalculation(userId, key);
                continue;
              }
              await updateTripEstimatedDistanceBySum(tripId);
              if (cancelled) return;
              const vehicleKeys = pendingByVehicle.get(trip.vehicle_id) ?? [];
              pendingByVehicle.set(trip.vehicle_id, [...vehicleKeys, ...keys]);
            } catch (error) {
              console.error("Falha no recálculo da viagem após sincronização offline", error);
              syncErrors++;
            }
          }

          for (const [vehicleId, keys] of pendingByVehicle) {
            if (cancelled) return;
            try {
              await recalculateVehicleKm(vehicleId);
              if (cancelled) return;
              for (const key of keys) removeOfflineRecalculation(userId, key);
            } catch (error) {
              console.error("Falha no recálculo do veículo após sincronização offline", error);
              syncErrors++;
            }
          }

          if (cancelled) return;
          const routeSyncToast = buildOfflineSyncRouteToast(routeSyncFailures);
          if (routeSyncToast) {
            showActionNotice(routeSyncToast.title, routeSyncToast.description);
          }

          if (syncErrors === 0) {
            toast({
              title: "Dados sincronizados",
              description: "Suas ações offline foram enviadas para a nuvem.",
            });
          } else {
            showActionNotice(
              "Sincronização parcial",
              `${syncErrors} ação(ões) ainda dependem de nova tentativa.`,
            );
          }
          await fetchData();
        });
      } catch (error) {
        if (!cancelled) {
          console.error("Falha na sincronização offline", error);
          showActionNotice("Sincronização interrompida", "Os registros pendentes serão mantidos para nova tentativa.");
        }
      } finally {
        syncPending = false;
        if (syncRequested) {
          syncRequested = false;
          if (!cancelled && isOnline()) void syncQueue();
        }
      }
    };

    const handleOnline = () => syncQueue();
    const handleEnqueued = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === userId) void syncQueue();
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener(OFFLINE_QUEUE_ENQUEUED_EVENT, handleEnqueued);
    if (isOnline()) syncQueue();
    return () => {
      cancelled = true;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener(OFFLINE_QUEUE_ENQUEUED_EVENT, handleEnqueued);
    };
  }, [userId, fetchData]);

  const setPersonalExpensesEnabled = useCallback(
    async (val: boolean) => {
      if (!user) throw new Error("Usuário não autenticado. Faça login novamente.");
      setPersonalExpensesEnabledState(val);
      await supabase
        .from("profiles")
        .update({ personal_expenses_enabled: val })
        .eq("user_id", user.id);
    },
    [user],
  );

  // Domain mutation hooks
  const { addVehicle, updateVehicle, deleteVehicle, updateVehicleKm } =
    useVehicleMutations({ user, data, fetchData });

  const { addTrip, finishTrip, deleteTrip, getActiveTrips } =
    useTripMutations({ user, data, fetchData, updateVehicleKm });

  const { addFreight, updateFreight, deleteFreight, startFreight, completeFreight } =
    useFreightMutations({ user, data, fetchData });

  const { addFueling, updateFueling, deleteFueling } =
    useFuelingMutations({ user, data, fetchData });

  const {
    addExpense,
    updateExpense,
    deleteExpense,
    addPersonalExpense,
    updatePersonalExpense,
    deletePersonalExpense,
    clearHistory,
  } = useExpenseMutations({ user, data, fetchData });

  const { addMaintenanceService, deleteMaintenanceService } =
    useMaintenanceMutations({ user, fetchData });

  return (
    <AppContext.Provider
      value={{
        data,
        loading,
        personalExpensesEnabled,
        setPersonalExpensesEnabled,
        addVehicle,
        updateVehicle,
        deleteVehicle,
        updateVehicleKm,
        addTrip,
        finishTrip,
        deleteTrip,
        getActiveTrips,
        addFreight,
        updateFreight,
        deleteFreight,
        startFreight,
        completeFreight,
        addFueling,
        updateFueling,
        deleteFueling,
        addExpense,
        updateExpense,
        deleteExpense,
        addPersonalExpense,
        updatePersonalExpense,
        deletePersonalExpense,
        clearHistory,
        refreshData: fetchData,
        addMaintenanceService,
        deleteMaintenanceService,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

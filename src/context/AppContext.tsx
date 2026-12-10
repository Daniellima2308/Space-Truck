import React, { useState, useCallback, useEffect, useRef } from "react";
import { AppData, MaintenanceService } from "@/types";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/context/auth-context";
import {
  isOnline,
  setCachedData,
  getCachedData,
  getOfflineQueue,
} from "@/lib/offlineQueue";
import { toast } from "@/hooks/use-toast";
import { hasLegacyOfflineWork, hasUnreadableOfflineQueue } from "@/lib/offlineStorageStatus";
import { OFFLINE_QUEUE_ENQUEUED_EVENT, OFFLINE_QUEUE_KEY, scopedOfflineKey } from "@/lib/offlineStorageKeys";
import { isExpenseChange, mergePendingExpenseChanges, pendingTripChanges } from "@/lib/pendingExpenseChanges";
import { runOfflineSyncExclusive } from "@/lib/offlineSyncLock";
import { getOfflineRecalculations } from "@/lib/offlineRecalculations";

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
import { showActionNotice, buildOfflineSyncRouteToast } from "@/context/mutations/helpers";
import { syncOfflineQueue } from "@/context/mutations/offlineSync";
import { useVehicleMutations } from "@/context/mutations/useVehicleMutations";
import { useTripMutations } from "@/context/mutations/useTripMutations";
import { useFreightMutations } from "@/context/mutations/useFreightMutations";
import { useFuelingMutations } from "@/context/mutations/useFuelingMutations";
import { useExpenseMutations } from "@/context/mutations/useExpenseMutations";
import { useMaintenanceMutations } from "@/context/mutations/useMaintenanceMutations";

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
  const [pendingTripActions, setPendingTripActions] = useState(() => pendingTripChanges(getOfflineQueue(userId)));
  const [loading, setLoading] = useState(true);
  const [personalExpensesEnabled, setPersonalExpensesEnabledState] =
    useState(false);

  const latestRefresh = useRef(0);
  const tripReconcileNeeded = useRef(pendingTripActions.length > 0);
  const fetchData = useCallback(
    async (options?: { throwOnError?: boolean }) => {
      const requestId = ++latestRefresh.current;
      if (!userId) {
        setData({ vehicles: [], trips: [], maintenanceServices: [] });
        setLoading(false);
        return;
      }

      if (!isOnline()) {
        const cached = getCachedData<AppData>(userId);
        if (cached) setData(cached);
        setPendingTripActions(previous => mergePendingExpenseChanges(previous, pendingTripChanges(getOfflineQueue(userId))));
        setLoading(false);
        return;
      }

      const queuedAtStart = pendingTripChanges(getOfflineQueue(userId));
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

        if (requestId !== latestRefresh.current) return;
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
        // Keep actions that were pending when this read began, even if replay
        // removed them meanwhile. A subsequent successful refresh reconciles them.
        if (!hasUnreadableOfflineQueue(userId)) {
          const remaining = mergePendingExpenseChanges(queuedAtStart, pendingTripChanges(getOfflineQueue(userId)));
          tripReconcileNeeded.current = remaining.length > 0;
          setPendingTripActions(remaining);
        }
        try {
          setCachedData(appData, userId);
        } catch (cacheError) {
          console.error("Falha ao gravar cache local:", cacheError);
        }
      } catch (err) {
        console.error("Error fetching data:", err);
        const cached = getCachedData<AppData>(userId);
        if (requestId === latestRefresh.current && cached) setData(cached);
        if (options?.throwOnError) {
          throw err instanceof Error
            ? err
            : new Error("Falha ao recarregar dados.");
        }
      } finally {
        if (requestId === latestRefresh.current) setLoading(false);
      }
    },
    [userId],
  );

  useEffect(() => {
    void fetchData();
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
    let lockWarningShown = false;
    const syncQueue = async () => {
      if (cancelled || !userId || !isOnline()) return;
      if (syncPending) {
        syncRequested = true;
        return;
      }
      syncPending = true;
      try {
        if (!navigator.locks) {
          const hasPendingWork = getOfflineQueue(userId).length > 0 ||
            getOfflineRecalculations(userId).length > 0 || hasUnreadableOfflineQueue(userId);
          if (hasPendingWork && !lockWarningShown) {
            lockWarningShown = true;
            showActionNotice(
              "Sincronização indisponível neste navegador",
              "Os registros estão preservados. Atualize o navegador no mesmo perfil, sem limpar os dados do aplicativo, ou procure suporte.",
            );
          }
          return;
        }
        await runOfflineSyncExclusive(userId, async () => {
          if (cancelled || !isOnline()) return;
          const result = await syncOfflineQueue(userId, () => cancelled);
          if (cancelled) return;
          if (!result) {
            // A different tab may have drained the queue while this one was offline.
            if (tripReconcileNeeded.current) await fetchData();
            return;
          }
          const { errors: syncErrors, routeFailures, unreadable } = result;
          if (unreadable) {
            showActionNotice("Fila offline ilegível", "Os registros foram preservados. Procure suporte antes de tentar recuperar a fila.");
            return;
          }
          const routeSyncToast = buildOfflineSyncRouteToast(routeFailures);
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

    const handleOnline = () => { void syncQueue(); };
    const readPendingTripActions = () => {
      const current = pendingTripChanges(getOfflineQueue(userId));
      if (current.length > 0) tripReconcileNeeded.current = true;
      if (tripReconcileNeeded.current) {
        setPendingTripActions(previous => mergePendingExpenseChanges(previous, current));
      }
    };
    const handleEnqueued = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === userId) {
        readPendingTripActions();
        void syncQueue();
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (!userId || (event.key !== null && event.key !== scopedOfflineKey(OFFLINE_QUEUE_KEY, userId))) return;
      readPendingTripActions();
      // In another tab, a confirmed replay can remove an action. Refresh before
      // dropping its visual projection; on failure, retain the pending view.
      if (tripReconcileNeeded.current && isOnline()) void fetchData();
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener(OFFLINE_QUEUE_ENQUEUED_EVENT, handleEnqueued);
    window.addEventListener("storage", handleStorage);
    if (isOnline()) void syncQueue();
    return () => {
      cancelled = true;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener(OFFLINE_QUEUE_ENQUEUED_EVENT, handleEnqueued);
      window.removeEventListener("storage", handleStorage);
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
  const {
    addVehicle,
    updateVehicle,
    deleteVehicle,
    updateVehicleKm,
    getVehicleTripCounts,
  } = useVehicleMutations({ user, data, fetchData });

  const { addTrip, finishTrip, deleteTrip, getActiveTrips } =
    useTripMutations({ user, data, fetchData });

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
        pendingExpenseChanges: pendingTripActions.filter(change => change.type === "addExpense" || isExpenseChange(change.type)),
        pendingFuelingCreations: pendingTripActions.filter(change => change.type === "addFueling"),
        pendingFreightCreations: pendingTripActions.filter(change => change.type === "addFreight"),
        loading,
        personalExpensesEnabled,
        setPersonalExpensesEnabled,
        addVehicle,
        updateVehicle,
        deleteVehicle,
        getVehicleTripCounts,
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

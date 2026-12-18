import { useCallback } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { getFinishTripOperationId, clearFinishTripOperationId } from "@/lib/finishTripOperation";
import { AppData, Trip } from "@/types";
import {
  isOnline,
  addToOfflineQueue,
} from "@/lib/offlineQueue";
import {
  validatePositiveNumber,
  validateKmByContext,
} from "@/lib/fieldValidation";
import {
  getTripMaxRealKm,
  getTripStartKm,
  getTripPendingPlannedFreights,
  showActionSuccess,
  showActionNotice,
  showActionError,
  showOfflineSaved,
  showWarnings,
  recalculateAfterConfirmedWrite,
  getVehicleTimelineKms,
  asTripStatus,
} from "./helpers";

function getFinishTripDescription(
  hasPendingPlanned: boolean,
  hasActiveFreight: boolean,
): string {
  if (hasPendingPlanned && hasActiveFreight) {
    return "Frete em andamento concluído. Trechos não iniciados ficaram fora do consolidado final da viagem.";
  }
  if (hasPendingPlanned) {
    return "Trechos não iniciados ficaram fora do consolidado final da viagem.";
  }
  if (hasActiveFreight) {
    return "Frete em andamento concluído junto com a viagem.";
  }
  return "Fechamento concluído com o consolidado final da viagem.";
}

interface TripMutationsParams {
  user: User | null;
  data: AppData;
  fetchData: (options?: { throwOnError?: boolean }) => Promise<void>;
}

export function useTripMutations({ user, data, fetchData }: TripMutationsParams) {
  const addTrip = useCallback(
    async (vehicleId: string): Promise<Trip> => {
      if (!user) throw new Error("Usuário não autenticado. Faça login novamente.");
      const existingActive = data.trips.find(
        (t) => t.vehicleId === vehicleId && t.status === "open",
      );
      if (existingActive)
        throw new Error("Este veículo já possui uma viagem em andamento.");
      const { data: inserted, error } = await supabase
        .from("trips")
        .insert({
          user_id: user.id,
          vehicle_id: vehicleId,
          status: "open",
        })
        .select()
        .single();
      // Fatia 2 da #245: o índice único parcial no servidor recusa a
      // segunda viagem aberta do veículo (corrida entre dispositivos
      // ou app x Bino); traduz o conflito para a mesma mensagem da
      // conferência local, sem vazar erro de banco para o motorista.
      if (error?.code === "23505") {
        await fetchData();
        throw new Error("Este veículo já possui uma viagem em andamento.");
      }
      if (error || !inserted)
        throw new Error(error?.message || "Failed to create trip");
      const trip: Trip = {
        id: inserted.id,
        vehicleId: inserted.vehicle_id,
        status: asTripStatus(inserted.status),
        freights: [],
        fuelings: [],
        expenses: [],
        personalExpenses: [],
        createdAt: inserted.created_at,
        finishedAt: inserted.finished_at,
        estimatedDistance: inserted.estimated_distance || 0,
      };
      await fetchData();
      return trip;
    },
    [user, data.trips, fetchData],
  );

  const finishTrip = useCallback(
    async (
      id: string,
      options?: {
        arrivalKm?: number;
        allowPendingPlanned?: boolean;
      },
    ): Promise<{
      completed: boolean;
      queued: boolean;
      autoCompletedFreightId?: string | null;
      pendingPlannedFreights: number;
    }> => {
      if (!user) {
        showActionError(
          "Não foi possível finalizar a viagem",
          "Sua sessão não está disponível. Entre novamente para tentar.",
        );
        return {
          completed: false,
          queued: false,
          autoCompletedFreightId: null,
          pendingPlannedFreights: 0,
        };
      }

      const trip = data.trips.find((item) => item.id === id);
      const arrivalKm = options?.arrivalKm ?? null;
      const allowPendingPlanned = options?.allowPendingPlanned ?? false;

      if (!trip) throw new Error("Trip not found");

      if (trip.freights.length === 0) {
        showActionError(
          "Não foi possível finalizar a viagem",
          "Adicione pelo menos 1 frete antes de finalizar a viagem.",
        );
        throw new Error("Trip must have at least 1 freight");
      }

      const activeFreight =
        trip.freights.find((freight) => freight.status === "in_progress") ?? null;
      const pendingPlannedFreights = getTripPendingPlannedFreights(trip);
      const pendingPlannedFreightIds = pendingPlannedFreights
        .map((freight) => freight.id)
        .sort((a, b) => a.localeCompare(b, "en"));

      const notCompleted = {
        completed: false,
        queued: false,
        autoCompletedFreightId: activeFreight?.id ?? null,
        pendingPlannedFreights: pendingPlannedFreights.length,
      };

      if (pendingPlannedFreights.length > 0 && !allowPendingPlanned) {
        showActionNotice(
          "Tem trecho não iniciado nesta viagem",
          pendingPlannedFreights.length === 1
            ? "Revise esse trecho antes de fechar ou confirme que ele deve ficar fora do consolidado final."
            : `Existem ${pendingPlannedFreights.length} trechos não iniciados. Confirme o fechamento para deixar esses trechos fora do consolidado final.`,
        );
        return notCompleted;
      }

      const vehicle = data.vehicles.find((item) => item.id === trip.vehicleId);
      if (!vehicle) {
        showActionError(
          "Não foi possível finalizar a viagem",
          "O veículo desta viagem não foi encontrado. Atualize os dados e tente novamente.",
        );
        return notCompleted;
      }

      const minOperationalKm = getTripMaxRealKm(trip, vehicle.currentKm || 0);
      const tripStartKm = getTripStartKm(trip);

      if (arrivalKm != null) {
        const arrivalValidation = validatePositiveNumber(
          arrivalKm,
          "KM de chegada",
          true,
        );
        if (!arrivalValidation.isValid) {
          showActionError(
            "Não foi possível finalizar a viagem",
            arrivalValidation.message,
          );
          return notCompleted;
        }

        if (arrivalKm < minOperationalKm) {
          const referenceLabel =
            minOperationalKm === (vehicle.currentKm || 0)
              ? "odômetro atual do veículo"
              : "maior KM real já lançado nesta operação";
          showActionError(
            "Não foi possível finalizar a viagem",
            `O KM de chegada não pode ficar abaixo de ${minOperationalKm.toLocaleString("pt-BR")} km, que é o ${referenceLabel}.`,
          );
          return notCompleted;
        }

        const vehicleTimelineKms = await getVehicleTimelineKms(trip.vehicleId);
        const kmContextValidation = validateKmByContext(
          arrivalKm,
          "KM de chegada",
          vehicleTimelineKms,
        );
        if (!kmContextValidation.isValid) {
          showActionError(
            "Não foi possível finalizar a viagem",
            kmContextValidation.message,
          );
          return notCompleted;
        }

        if (kmContextValidation.warnings.length > 0) {
          showWarnings(kmContextValidation.warnings);
        }
      }

      const snapshot = {
        finishedAt: new Date().toISOString(),
        finalTripDistance:
          arrivalKm != null && tripStartKm != null
            ? Math.max(arrivalKm - tripStartKm, 0)
            : trip.estimatedDistance || 0,
        tripRevision: trip.revision ?? 0,
        vehicleRevision: vehicle.revision ?? 0,
        vehicleKm: vehicle.currentKm || 0,
        tripDistance: trip.estimatedDistance || 0,
        startKm: tripStartKm,
        maxKm: minOperationalKm,
        arrivalKm,
        activeFreightId: activeFreight?.id ?? null,
        plannedFreightIds: pendingPlannedFreightIds,
      };

      if (!isOnline()) {
        try {
          await addToOfflineQueue({
            type: "finishTrip",
            payload: {
              tripId: id,
              finishedAt: snapshot.finishedAt,
              arrivalKm,
              vehicleId: trip.vehicleId,
              activeFreightId: activeFreight?.id ?? null,
              finalTripDistance:
                snapshot.finalTripDistance,
              expectedTripRevision: snapshot.tripRevision,
              expectedVehicleRevision: snapshot.vehicleRevision,
              expectedVehicleKm: snapshot.vehicleKm,
              expectedTripDistance: snapshot.tripDistance,
              expectedStartKm: snapshot.startKm,
              expectedMaxKm: snapshot.maxKm,
              plannedFreightIds: pendingPlannedFreightIds,
            },
          }, user.id);
        } catch {
          showActionError(
            "Não foi possível guardar o encerramento",
            "A tentativa não foi adicionada à fila offline. Verifique o armazenamento do aplicativo e tente novamente.",
          );
          return notCompleted;
        }

        showOfflineSaved("Viagem finalizada");
        return {
          completed: true,
          queued: true,
          autoCompletedFreightId: activeFreight?.id ?? null,
          pendingPlannedFreights: pendingPlannedFreights.length,
        };
      }

      let operationId: string;
      try {
        operationId = getFinishTripOperationId(user.id, id, snapshot);
      } catch (error) {
        showActionError(
          "Não foi possível finalizar a viagem",
          error instanceof Error
            ? error.message
            : "Não foi possível preservar a tentativa de encerramento. Seus dados foram mantidos.",
        );
        return notCompleted;
      }

      const { data: rpcResult, error } = await supabase.rpc("finish_trip", {
        p_operation_id: operationId,
        p_trip_id: id,
        p_expected_trip_revision: snapshot.tripRevision,
        p_expected_vehicle_revision: snapshot.vehicleRevision,
        p_expected_vehicle_km: snapshot.vehicleKm,
        p_expected_trip_distance: snapshot.tripDistance,
        p_final_trip_distance: snapshot.finalTripDistance,
        p_finished_at: snapshot.finishedAt,
        p_expected_start_km: snapshot.startKm,
        p_expected_max_km: snapshot.maxKm,
        p_arrival_km: arrivalKm,
        p_active_freight_id: snapshot.activeFreightId,
        p_planned_freight_ids: pendingPlannedFreightIds,
      });

      if (error || !rpcResult || typeof rpcResult !== "object" || Array.isArray(rpcResult) || rpcResult.status !== "applied") {
        const message = error?.message ?? "";
        const definitiveRollback =
          error?.code === "22023" ||
          error?.code === "42501" ||
          error?.code === "23514" ||
          (error?.code === "P0001" && !message.includes("operation_conflict"));

        if (definitiveRollback) {
          clearFinishTripOperationId(user.id, id, operationId);
        }

        let description = "A gravação não foi confirmada. A tentativa foi preservada para uma nova verificação; não repita a operação com dados diferentes.";
        if (message.includes("operation_conflict")) {
          description = "Já existe uma tentativa de encerramento com outra informação. Atualize a viagem e procure suporte antes de repetir.";
        } else if (message.includes("revision_conflict")) {
          description = "A viagem ou o odômetro mudou em outro dispositivo. Atualize os dados e tente novamente.";
        } else if (message.includes("planned_freight_conflict")) {
          description = "A lista de trechos planejados mudou. Atualize a viagem e confirme novamente o fechamento.";
        } else if (message.includes("active_freight_conflict")) {
          description = "O frete em andamento mudou. Atualize a viagem antes de finalizar.";
        } else if (message.includes("invalid_odometer")) {
          description = "O KM de chegada não corresponde aos registros atuais da operação.";
        } else if (message.includes("unauthorized")) {
          description = "Não foi possível confirmar a propriedade da viagem. Atualize sua sessão e tente novamente.";
        }

        showActionError("Não foi possível finalizar a viagem", description);
        return notCompleted;
      }

      clearFinishTripOperationId(user.id, id, operationId);

      try {
        await fetchData();
        showActionSuccess(
          "Viagem finalizada",
          getFinishTripDescription(
            pendingPlannedFreights.length > 0,
            Boolean(activeFreight?.id),
          ),
        );
      } catch {
        showActionNotice(
          "Viagem finalizada",
          "A gravação foi confirmada, mas a tela não conseguiu atualizar. Reabra a viagem para conferir os dados.",
        );
      }

      return {
        completed: true,
        queued: false,
        autoCompletedFreightId: activeFreight?.id ?? null,
        pendingPlannedFreights: pendingPlannedFreights.length,
      };
    },
    [data.trips, data.vehicles, fetchData, user],
  );

  const deleteTrip = useCallback(
    async (id: string) => {
      const trip = data.trips.find((t) => t.id === id);
      const vehicleId = trip?.vehicleId;
      if (!user) throw new Error("Usuário não autenticado.");
      const result = await supabase.from("trips").delete().eq("id", id);
      if (result.error) throw new Error(result.error.message || "Falha ao excluir viagem.");
      if (vehicleId) {
        await recalculateAfterConfirmedWrite({
          userId: user.id,
          vehicleId,
          reprocessFuelings: true,
          allowKmDecrease: true,
        });
      }
      await fetchData();
    },
    [data.trips, fetchData, user],
  );

  const getActiveTrips = useCallback(
    () => data.trips.filter((t) => t.status === "open"),
    [data.trips],
  );

  return { addTrip, finishTrip, deleteTrip, getActiveTrips };
}
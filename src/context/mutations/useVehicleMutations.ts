import { useCallback } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { AppData, Vehicle, VehicleOperationProfile, DriverBond } from "@/types";
import { toast } from "@/hooks/use-toast";
import {
  normalizeVehicleProfileForPersistence,
  normalizeVehicleProfileUpdateForPersistence,
} from "@/lib/vehicleOperation";
import {
  validatePositiveNumber,
} from "@/lib/fieldValidation";
import { correctVehicleOdometer, isOdometerRevisionConflict } from "@/lib/odometerCorrection";
import {
  getMaintenanceAlerts,
  checkAndNotifyMaintenance,
} from "@/lib/maintenance";

interface VehicleMutationsParams {
  user: User | null;
  data: AppData;
  fetchData: (options?: { throwOnError?: boolean }) => Promise<void>;
}

export function useVehicleMutations({ user, data, fetchData }: VehicleMutationsParams) {
  const addVehicle = useCallback(
    async (v: Omit<Vehicle, "id">) => {
      if (!user) throw new Error("Usuário não autenticado. Faça login novamente.");

      const normalizedProfile = normalizeVehicleProfileForPersistence({
        operationProfile: v.operationProfile,
        driverBond: v.driverBond,
        defaultCommissionPercent: v.defaultCommissionPercent,
      });

      const { error } = await supabase.from("vehicles").insert({
        user_id: user.id,
        brand: v.brand,
        model: v.model,
        year: v.year,
        plate: v.plate,
        is_fleet_owner: v.isFleetOwner || false,
        driver_name: v.driverName || null,
        current_km: v.currentKm || 0,
        operation_profile: normalizedProfile.operationProfile,
        driver_bond: normalizedProfile.driverBond,
        default_commission_percent: normalizedProfile.defaultCommissionPercent,
      });
      if (error) throw new Error(error.message || "Falha ao salvar o veículo.");

      await fetchData({ throwOnError: true });
    },
    [user, fetchData],
  );

  const updateVehicle = useCallback(
    async (id: string, v: Partial<Omit<Vehicle, "id">>) => {
      const updateData: {
        brand?: string;
        model?: string;
        year?: number;
        plate?: string;
        is_fleet_owner?: boolean;
        driver_name?: string | null;
        operation_profile?: VehicleOperationProfile;
        driver_bond?: DriverBond | null;
        default_commission_percent?: number | null;
      } = {};
      if (v.brand !== undefined) updateData.brand = v.brand;
      if (v.model !== undefined) updateData.model = v.model;
      if (v.year !== undefined) updateData.year = v.year;
      if (v.plate !== undefined) updateData.plate = v.plate;
      if (v.isFleetOwner !== undefined)
        updateData.is_fleet_owner = v.isFleetOwner;
      if (v.driverName !== undefined) updateData.driver_name = v.driverName;

      if (
        v.operationProfile !== undefined ||
        v.driverBond !== undefined ||
        v.defaultCommissionPercent !== undefined
      ) {
        const currentVehicle = data.vehicles.find(
          (vehicle) => vehicle.id === id,
        );
        const normalizedProfile = normalizeVehicleProfileUpdateForPersistence({
          currentVehicle,
          operationProfile: v.operationProfile,
          driverBond: v.driverBond,
          defaultCommissionPercent: v.defaultCommissionPercent,
        });

        updateData.operation_profile = normalizedProfile.operationProfile;
        updateData.driver_bond = normalizedProfile.driverBond;
        updateData.default_commission_percent =
          normalizedProfile.defaultCommissionPercent;
      }
      if (Object.keys(updateData).length > 0) {
        const { error } = await supabase
          .from("vehicles")
          .update(updateData)
          .eq("id", id);
        if (error)
          throw new Error(error.message || "Falha ao atualizar o veículo.");
      }

      // Odômetro é operação distinta e versionada (fatia 3 da #245):
      // nunca entra no UPDATE genérico do veículo.
      if (v.currentKm !== undefined) {
        const currentVehicle = data.vehicles.find((vehicle) => vehicle.id === id);
        if (!currentVehicle) throw new Error("Veículo não encontrado. Atualize os dados e tente novamente.");
        try {
          await correctVehicleOdometer({
            vehicleId: id,
            expectedRevision: currentVehicle.revision ?? 0,
            expectedKm: currentVehicle.currentKm || 0,
            newKm: v.currentKm,
            allowDecrease: true,
          });
        } catch (error) {
          if (isOdometerRevisionConflict(error)) {
            await fetchData();
            throw new Error("O odômetro mudou em outro dispositivo. Atualize os dados e tente novamente.");
          }
          throw error;
        }
      }

      await fetchData({ throwOnError: true });
    },
    [data.vehicles, fetchData],
  );

  // Contagem remota de viagens do veículo (B1). A tela usa esta contagem na
  // confirmação de exclusão em vez do cache local, que pode estar
  // desatualizado e mostrar menos viagens finalizadas do que o banco tem.
  const getVehicleTripCounts = useCallback(async (vehicleId: string) => {
    const { data: trips, error: tripsError } = await supabase
      .from("trips")
      .select("id,status")
      .eq("vehicle_id", vehicleId);
    if (tripsError) {
      throw new Error(
        "Não foi possível verificar as viagens do veículo. Tente novamente.",
      );
    }
    const vehicleTrips = trips ?? [];
    return {
      openCount: vehicleTrips.filter((trip) => trip.status === "open").length,
      finishedCount: vehicleTrips.filter((trip) => trip.status === "finished")
        .length,
    };
  }, []);

  const deleteVehicle = useCallback(
    async (id: string, options?: { allowFinishedTrips?: boolean }) => {
      // Guarda contra perda de dados por cascata (B1): trips.vehicle_id tem
      // ON DELETE CASCADE, então apagar o veículo apagaria as viagens dele
      // (aberta e finalizadas) com fretes, abastecimentos e despesas.
      // A checagem é remota para não depender do cache local.
      const assertDeletable = async () => {
        const { openCount, finishedCount } = await getVehicleTripCounts(id);
        if (openCount > 0) {
          throw new Error(
            "Este veículo tem uma viagem ativa. Finalize a viagem antes de excluir o veículo.",
          );
        }
        if (finishedCount > 0 && !options?.allowFinishedTrips) {
          const error = new Error(
            "Este veículo tem viagens finalizadas no histórico. Excluir o veículo apagaria esse histórico.",
          );
          // A tela usa a contagem remota quando o cache local está
          // desatualizado e a exclusão foi barrada sem confirmação.
          (error as Error & { finishedTripsCount?: number }).finishedTripsCount =
            finishedCount;
          throw error;
        }
      };

      // Checagem remota única antes do delete. ATENÇÃO: ela NÃO elimina a
      // corrida (TOCTOU) — entre a checagem e o delete, outro cliente pode
      // criar uma viagem que seria apagada em cascata. A checagem só barra
      // o fluxo normal (viagem ativa, histórico sem confirmação). A correção
      // definitiva é a migration RESTRICT (20261210033000), aplicada
      // atomicamente pelo banco, que depende de decisão do Daniel para ir a
      // produção. Não apresente esta guarda como "TOCTOU corrigido".
      // (Um segundo assertDeletable() aqui não estreitaria a janela: as duas
      // checagens rodam uma logo após a outra, e o intervalo até o delete
      // seria o mesmo de uma única checagem.)
      await assertDeletable();

      const { error } = await supabase.from("vehicles").delete().eq("id", id);
      if (error) {
        // Não exponha a mensagem crua do banco (ex.: violação de FK 23503
        // quando a migration RESTRICT estiver aplicada).
        if (error.code === "23503") {
          throw new Error(
            "Este veículo ainda tem viagens vinculadas e não pode ser excluído.",
          );
        }
        throw new Error("Falha ao excluir o veículo. Tente novamente.");
      }

      await fetchData({ throwOnError: true });
    },
    [fetchData, getVehicleTripCounts],
  );

  const updateVehicleKm = useCallback(
    async (vehicleId: string, km: number) => {
      const kmValidation = validatePositiveNumber(km, "KM", true);
      if (!kmValidation.isValid) {
        toast({
          title: "Não deu para salvar",
          description: kmValidation.message,
          variant: "destructive",
        });
        return;
      }

      const currentVehicle = data.vehicles.find((v) => v.id === vehicleId);
      if (!currentVehicle) {
        toast({ title: "Não deu para salvar", description: "Veículo não encontrado. Atualize os dados e tente novamente.", variant: "destructive" });
        return;
      }
      try {
        await correctVehicleOdometer({
          vehicleId,
          expectedRevision: currentVehicle.revision ?? 0,
          expectedKm: currentVehicle.currentKm || 0,
          newKm: km,
          allowDecrease: true,
        });
      } catch (error) {
        if (isOdometerRevisionConflict(error)) await fetchData();
        toast({
          title: "Não deu para salvar",
          description: isOdometerRevisionConflict(error)
            ? "O odômetro mudou em outro dispositivo. Confira o valor atual e tente novamente."
            : (error as { message?: string })?.message || "Falha ao atualizar o KM do veículo.",
          variant: "destructive",
        });
        return;
      }

      await fetchData();
      const updatedVehicles = data.vehicles.map((v) =>
        v.id === vehicleId ? { ...v, currentKm: km } : v,
      );
      const alerts = getMaintenanceAlerts(
        updatedVehicles,
        data.maintenanceServices,
      );
      if (alerts.length > 0) checkAndNotifyMaintenance(alerts);
    },
    [data.vehicles, data.maintenanceServices, fetchData],
  );

  return {
    addVehicle,
    updateVehicle,
    deleteVehicle,
    updateVehicleKm,
    getVehicleTripCounts,
  };
}

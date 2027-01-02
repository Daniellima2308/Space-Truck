import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Trip, TripStatus } from "@/types";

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

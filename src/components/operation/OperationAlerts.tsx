import { useState } from "react";
import { Trip, Vehicle } from "@/types";
import { useApp } from "@/context/app-context";
import { useNavigate } from "react-router-dom";
import { getCurrentFreight } from "@/lib/freightStatus";
import { isTripReadyToFinish } from "@/lib/operationUtils";
import { FinishTripModal } from "@/components/FinishTripModal";
import { toast } from "@/hooks/use-toast";
import {
  FontAwesomeIcon,
  iconAlertTriangle,
  iconCheckCircle,
  iconMapPin,
  iconLightbulb,
  iconChevronRight,
} from "@/lib/icons";

interface Alert {
  id: string;
  type: "ready_to_finish" | "active_freight" | "needs_entry" | "pending_planned";
  icon: typeof iconCheckCircle;
  iconClass: string;
  borderClass: string;
  title: string;
  description: string;
  tripId: string;
  actionLabel: string;
}

interface PreparedAlert extends Alert {
  buttonClass: string;
  showChevron: boolean;
}

interface OperationAlertsProps {
  activeTrips: Trip[];
  vehicles: Vehicle[];
  /** When true (single active trip), suppress alerts already communicated by OperationHero */
  singleTripMode?: boolean;
}

/**
 * Derive one alert per trip based on current freight status, ready-to-finish state, planned freights, or needs-entry.
 * Returns all derived alerts unsorted and unfiltered.
 */
function deriveAlerts(activeTrips: Trip[], vehicles: Vehicle[], singleTripMode: boolean): Alert[] {
  const alerts: Alert[] = [];

  for (const trip of activeTrips) {
    const vehicle = vehicles.find((v) => v.id === trip.vehicleId);
    const vehicleLabel = vehicle ? `${vehicle.brand} ${vehicle.model}` : "Viagem";
    const currentFreight = getCurrentFreight(trip);
    const hasPlanned = trip.freights.some((f) => f.status === "planned");
    const readyToFinish = isTripReadyToFinish(trip);

    // Emit only the single highest-priority alert per trip to avoid duplicates
    if (currentFreight) {
      alerts.push({
        id: `freight-${trip.id}`,
        type: "active_freight",
        icon: iconMapPin,
        iconClass: "text-info",
        borderClass: "border-info/40",
        title: "Frete em andamento",
        description: `${vehicleLabel}: ${currentFreight.origin} → ${currentFreight.destination}`,
        tripId: trip.id,
        actionLabel: "Continuar",
      });
    } else if (readyToFinish) {
      alerts.push({
        id: `finish-${trip.id}`,
        type: "ready_to_finish",
        icon: iconCheckCircle,
        iconClass: "text-profit",
        borderClass: "border-profit/40",
        title: "Pronta para finalizar",
        description: `${vehicleLabel} — todos os fretes concluídos.`,
        tripId: trip.id,
        actionLabel: "Finalizar",
      });
    } else if (hasPlanned) {
      alerts.push({
        id: `planned-${trip.id}`,
        type: "pending_planned",
        icon: iconAlertTriangle,
        iconClass: "text-warning",
        borderClass: "border-warning/40",
        title: "Frete planejado aguardando",
        description: `${vehicleLabel} — inicie o próximo trecho.`,
        tripId: trip.id,
        actionLabel: "Iniciar trecho",
      });
    } else {
      alerts.push({
        id: `entry-${trip.id}`,
        type: "needs_entry",
        icon: iconLightbulb,
        iconClass: "text-muted-foreground",
        borderClass: "border-border",
        title: "Aguardando lançamentos",
        description: `${vehicleLabel} — cadastre um frete para começar.`,
        tripId: trip.id,
        actionLabel: "Ver viagem",
      });
    }
  }

  // In single-trip mode, filter out alert types the Hero already communicates clearly.
  // Keep only "pending_planned" which has a unique "Iniciar trecho" CTA not present in Hero.
  if (singleTripMode) {
    return alerts.filter((a) => a.type === "pending_planned");
  }

  return alerts;
}

/**
 * Prepare an alert for rendering by adding button styling and chevron visibility.
 */
function prepareAlertProps(alert: Alert): PreparedAlert {
  let buttonClass: string;
  if (alert.type === "ready_to_finish") {
    buttonClass = "border border-profit/40 text-profit hover:bg-profit/10";
  } else if (alert.type === "active_freight") {
    buttonClass = "border border-info/40 text-info hover:bg-info/10";
  } else if (alert.type === "pending_planned") {
    buttonClass = "border border-warning/40 text-warning hover:bg-warning/10";
  } else {
    buttonClass = "border border-border text-foreground hover:bg-accent";
  }

  return {
    ...alert,
    buttonClass,
    showChevron: alert.type !== "ready_to_finish",
  };
}

/**
 * Render an "Atenção agora" alert list that shows up to three prioritized alerts for the given active trips and wires the finish-trip modal flow.
 *
 * The component derives one alert per trip (based on current freight, ready-to-finish, planned freights, or needs-entry), sorts them by priority, displays the top three, and exposes actions that either navigate to the trip or open the FinishTripModal. It also computes modal inputs (min KM, active and pending freights) and calls the app's finishTrip handler on confirmation.
 *
 * @returns A section containing up to three trip alerts and, when applicable, a FinishTripModal; returns `null` if there are no alerts.
 */
export function OperationAlerts({ activeTrips, vehicles, singleTripMode = false }: OperationAlertsProps) {
  const navigate = useNavigate();
  const { finishTrip } = useApp();
  const [finishTripId, setFinishTripId] = useState<string | null>(null);

  const visibleAlerts = deriveAlerts(activeTrips, vehicles, singleTripMode);

  if (visibleAlerts.length === 0) return null;

  // Sort: ready_to_finish first (most actionable), then active_freight, then pending_planned, needs_entry
  const priority = ["ready_to_finish", "active_freight", "pending_planned", "needs_entry"];
  const sorted = [...visibleAlerts].sort(
    (a, b) => priority.indexOf(a.type) - priority.indexOf(b.type),
  );
  const visible = sorted.slice(0, 3).map(prepareAlertProps);

  const urgentCount = visibleAlerts.filter(
    (a) => a.type === "ready_to_finish" || a.type === "active_freight",
  ).length;

  // FinishTripModal data
  const finishingTrip = finishTripId ? activeTrips.find((t) => t.id === finishTripId) : null;
  const finishingVehicle = finishingTrip
    ? vehicles.find((v) => v.id === finishingTrip.vehicleId)
    : null;
  const finishingCurrentFreight = finishingTrip ? getCurrentFreight(finishingTrip) : null;
  const finishingMaxKm = finishingTrip
    ? Math.max(
        finishingVehicle?.currentKm || 0,
        ...finishingTrip.fuelings.map((f) => f.kmCurrent || 0),
        ...finishingTrip.freights
          .filter((f) => f.status === "in_progress" || f.status === "completed")
          .map((f) => f.kmInitial || 0),
      )
    : 0;

  const handleFinish = async ({
    km,
    allowPendingPlanned,
  }: {
    km: number;
    allowPendingPlanned: boolean;
  }) => {
    if (!finishTripId) return;
    try {
      await finishTrip(finishTripId, { arrivalKm: km, allowPendingPlanned });
      setFinishTripId(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Tente novamente.";
      toast({ title: "Não deu para finalizar", description: message, variant: "destructive" });
      throw error;
    }
  };

  return (
    <>
      <section className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-lg font-extrabold tracking-tight">
            Atenção agora
          </h2>
          {urgentCount > 0 && (
            <span className="tabular-nums rounded-full border border-warning/40 px-2.5 py-1 text-xs font-bold text-warning">
              {urgentCount} {urgentCount === 1 ? "item urgente" : "itens urgentes"}
            </span>
          )}
        </div>
        <div className="space-y-2">
          {visible.map((alert) => (
            <div
              key={alert.id}
              className={`flex items-center gap-3 rounded-[12px] border bg-card p-4 ${alert.borderClass}`}
            >
<FontAwesomeIcon icon={alert.icon} className={`h-5 w-5 shrink-0 ${alert.iconClass}`} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold text-foreground">{alert.title}</p>
                <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                  {alert.description}
                </p>
              </div>
              <button
                onClick={() => {
                  if (alert.type === "ready_to_finish") {
                    setFinishTripId(alert.tripId);
                  } else {
                    navigate(`/trip/${alert.tripId}`);
                  }
                }}
                className={`flex h-12 shrink-0 items-center gap-1 rounded-[12px] px-3.5 text-sm font-bold transition-colors ${alert.buttonClass}`}
              >
                {alert.actionLabel}
                {alert.showChevron && (
                  <FontAwesomeIcon icon={iconChevronRight} className="w-2.5 h-2.5" />
                )}
              </button>
            </div>
          ))}
        </div>
        {visibleAlerts.length > 3 && (
          <p className="text-[10px] text-muted-foreground text-center pt-1">
            +{visibleAlerts.length - 3} viagem{visibleAlerts.length - 3 > 1 ? "s" : ""} com situações pendentes
          </p>
        )}
      </section>

      {finishingTrip && (
        <FinishTripModal
          open={!!finishTripId}
          onClose={() => setFinishTripId(null)}
          minKm={finishingMaxKm}
          activeFreight={
            finishingCurrentFreight
              ? {
                  origin: finishingCurrentFreight.origin,
                  destination: finishingCurrentFreight.destination,
                }
              : null
          }
          pendingFreights={finishingTrip.freights
            .filter((f) => f.status === "planned")
            .map((f) => ({ id: f.id, origin: f.origin, destination: f.destination }))}
          onConfirm={handleFinish}
        />
      )}
    </>
  );
}
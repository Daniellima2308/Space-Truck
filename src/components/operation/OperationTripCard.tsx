import { useActionConfirmation, deleteTripRequest } from "@/hooks/useActionConfirmation";
import { Trip } from "@/types";
import { useApp } from "@/context/app-context";
import { getTripGrossRevenue, getTripNetRevenue, getLastDestination, formatCurrency } from "@/lib/calculations";
import { getCurrentFreight } from "@/lib/freightStatus";
import { getTripAgeDays } from "@/lib/operationUtils";
import { useNavigate } from "react-router-dom";
import { useState } from "react";
import { FinishTripModal } from "@/components/FinishTripModal";
import {
  FontAwesomeIcon,
  iconTruck,
  iconMapPin,
  iconChevronRight,
  iconCheckCircle,
  iconTrash2,
  iconAlertTriangle,
  iconRoute,
  iconClock3,
  iconPlayCircle,
  iconTrendingUp,
} from "@/lib/icons";

interface OperationTripCardProps {
  trip: Trip;
}

type TripPriorityTag = "active_freight" | "ready_to_finish" | "pending_planned" | "no_entries";

function getTripPriority(trip: Trip): TripPriorityTag {
  const currentFreight = getCurrentFreight(trip);
  const hasFreights = trip.freights.length > 0;
  const hasPlanned = trip.freights.some((f) => f.status === "planned");
  const allFreightsCompleted = hasFreights && trip.freights.every((f) => f.status === "completed");

  if (currentFreight) return "active_freight";
  if (hasPlanned) return "pending_planned";
  if (allFreightsCompleted) return "ready_to_finish";
  return "no_entries";
}

const PRIORITY_META: Record<
  TripPriorityTag,
  { label: string; badgeClass: string; dotClass: string }
> = {
  active_freight: {
    label: "Frete em andamento",
    badgeClass: "text-info border-info/40",
    dotClass: "bg-info",
  },
  ready_to_finish: {
    label: "Pronta para finalizar",
    badgeClass: "text-profit border-profit/40",
    dotClass: "bg-profit",
  },
  pending_planned: {
    label: "Frete planejado",
    badgeClass: "text-warning border-warning/40",
    dotClass: "bg-warning",
  },
  no_entries: {
    label: "Aguardando lançamentos",
    badgeClass: "text-muted-foreground border-border",
    dotClass: "bg-muted-foreground",
  },
};

/**
 * Render a clickable operation card summarizing a trip, its status, revenue, and available actions.
 *
 * Displays vehicle info, trip age, current or last destination, freight counters, partial gross and net revenue,
 * and action buttons to start a leg, finish the trip, or delete the trip. Also opens a finish-trip modal when needed.
 *
 * @param trip - The trip to display (includes freights, fuelings, vehicleId, and related metadata)
 * @returns The trip card element with interactive controls and a finish-trip modal
 */
export function OperationTripCard({ trip }: OperationTripCardProps) {
  const { data, finishTrip, deleteTrip } = useApp();
  const { ask, dialog } = useActionConfirmation(trip.id, trip.status);
  const navigate = useNavigate();
  const vehicle = data.vehicles.find((v) => v.id === trip.vehicleId);
  const gross = getTripGrossRevenue(trip);
  const net = getTripNetRevenue(trip);
  const lastDest = getLastDestination(trip);
  const currentFreight = getCurrentFreight(trip);
  const priorityTag = getTripPriority(trip);
  const meta = PRIORITY_META[priorityTag];

  const [showFinishModal, setShowFinishModal] = useState(false);

  // Trip age in days
  const tripAgeDays = getTripAgeDays(trip);

  const operationalMaxKm = Math.max(
    vehicle?.currentKm || 0,
    ...trip.fuelings.map((f) => f.kmCurrent || 0),
    ...trip.freights
      .filter((f) => f.status === "in_progress" || f.status === "completed")
      .map((f) => f.kmInitial || 0),
  );

  const handleFinish = async ({
    km,
    allowPendingPlanned,
  }: {
    km: number;
    allowPendingPlanned: boolean;
  }) => {
    await finishTrip(trip.id, { arrivalKm: km, allowPendingPlanned });
    setShowFinishModal(false);
  };

  const plannedCount = trip.freights.filter((f) => f.status === "planned").length;
  const completedCount = trip.freights.filter((f) => f.status === "completed").length;
  const inProgressCount = trip.freights.filter((f) => f.status === "in_progress").length;

  return (
    <>
      {dialog}
      <div
        className="cursor-pointer rounded-[12px] border border-border bg-card transition-colors hover:bg-accent/40"
        onClick={() => navigate(`/trip/${trip.id}`)}
      >
        {/* Header row */}
        <div className="px-4 pt-4 pb-3 flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <span className="relative mt-0.5 inline-flex shrink-0">
              <FontAwesomeIcon icon={iconTruck} className="h-5 w-5 text-profit" />
              <span className={`absolute -right-1.5 -top-1 h-2.5 w-2.5 rounded-full border-2 border-card ${meta.dotClass} animate-pulse-glow`} />
            </span>
            <div>
              <p className="text-sm font-bold text-foreground leading-tight">
                {vehicle ? `${vehicle.brand} ${vehicle.model}` : "Veículo não encontrado"}
              </p>
              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                {vehicle && (
                  <span className="px-2 py-0.5 rounded bg-accent text-[9px] font-mono font-bold tracking-wider text-muted-foreground border border-border">
                    {vehicle.plate}
                  </span>
                )}
                <span className="flex items-center gap-1 text-[9px] text-muted-foreground">
                  <FontAwesomeIcon icon={iconClock3} className="w-2.5 h-2.5" />
                  {tripAgeDays === 0 ? "hoje" : tripAgeDays === 1 ? "1 dia" : `${tripAgeDays} dias`}
                </span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-semibold ${meta.badgeClass}`}>
              {priorityTag === "active_freight" && <FontAwesomeIcon icon={iconRoute} className="w-3 h-3" />}
              {priorityTag === "ready_to_finish" && <FontAwesomeIcon icon={iconCheckCircle} className="w-3 h-3" />}
              {priorityTag === "pending_planned" && <FontAwesomeIcon icon={iconAlertTriangle} className="w-3 h-3" />}
              {meta.label}
            </span>
            <FontAwesomeIcon icon={iconChevronRight} className="w-4 h-4 text-muted-foreground" />
          </div>
        </div>

        {/* Route / freight info */}
        <div className="px-4 pb-3 space-y-2">
          {currentFreight ? (
            <div className="flex items-center gap-2 border-l-[3px] border-info py-1 pl-3">
              <FontAwesomeIcon icon={iconMapPin} className="w-3.5 h-3.5 text-info shrink-0" />
              <span className="text-xs text-foreground font-medium truncate">
                {currentFreight.origin} → {currentFreight.destination}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <FontAwesomeIcon icon={iconMapPin} className="w-3.5 h-3.5 shrink-0" />
              <span>Último destino: <span className="text-foreground font-medium">{lastDest}</span></span>
            </div>
          )}

          {/* Freight counters */}
          <div className="flex items-center gap-2 flex-wrap">
            {inProgressCount > 0 && (
              <span className="chip text-[10px]">
                <FontAwesomeIcon icon={iconRoute} className="w-3 h-3 text-info" />
                {inProgressCount} em andamento
              </span>
            )}
            {completedCount > 0 && (
              <span className="chip text-[10px]">
                <FontAwesomeIcon icon={iconCheckCircle} className="w-3 h-3 text-profit" />
                {completedCount} concluído{completedCount > 1 ? "s" : ""}
              </span>
            )}
            {plannedCount > 0 && (
              <span className="chip text-[10px]">
                <FontAwesomeIcon icon={iconAlertTriangle} className="w-3 h-3 text-warning" />
                {plannedCount} planejado{plannedCount > 1 ? "s" : ""}
              </span>
            )}
          </div>
        </div>

        {/* Footer: revenue + actions */}
        <div
          className="space-y-3 border-t border-border px-4 pb-4 pt-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="space-y-1">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                Bruto parcial
              </p>
              <p className="tabular-nums text-[26px] font-black leading-tight tracking-tight text-profit">{gross > 0 ? `+ ${formatCurrency(gross)}` : formatCurrency(gross)}</p>
            </div>
            {net !== 0 && (
              <div className="flex items-center gap-1">
                <FontAwesomeIcon icon={iconTrendingUp} className="w-3 h-3 text-muted-foreground" />
                <span className="text-[10px] text-muted-foreground">
                  Líq.{" "}
                  <span className={net >= 0 ? "text-profit font-semibold" : "text-expense font-semibold"}>
                    {net > 0 ? `+ ${formatCurrency(net)}` : formatCurrency(net)}
                  </span>
                </span>
              </div>
            )}
          </div>
          <div className="flex gap-2">
            {priorityTag === "pending_planned" && !currentFreight && (
              <button
                onClick={() => navigate(`/trip/${trip.id}`)}
                className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-[12px] border border-warning/40 px-4 text-sm font-bold text-warning transition-colors hover:bg-warning/10"
              >
                <FontAwesomeIcon icon={iconPlayCircle} className="w-4 h-4" /> Iniciar trecho
              </button>
            )}
            {priorityTag === "ready_to_finish" && (
              <button
                onClick={() => setShowFinishModal(true)}
                className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-[12px] border border-profit/40 px-4 text-sm font-bold text-profit transition-colors hover:bg-profit/10"
              >
                <FontAwesomeIcon icon={iconCheckCircle} className="w-4 h-4" /> Finalizar
              </button>
            )}
            <button
              onClick={async () => {
                if (await ask(deleteTripRequest)) await deleteTrip(trip.id);
              }}
              className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-[12px] border border-border px-3 text-sm font-bold text-expense transition-colors hover:bg-expense/10"
            >
              <FontAwesomeIcon icon={iconTrash2} className="w-4 h-4" /> Excluir
            </button>
          </div>
        </div>
      </div>

      <FinishTripModal
        open={showFinishModal}
        onClose={() => setShowFinishModal(false)}
        minKm={operationalMaxKm}
        activeFreight={
          currentFreight
            ? { origin: currentFreight.origin, destination: currentFreight.destination }
            : null
        }
        pendingFreights={trip.freights
          .filter((f) => f.status === "planned")
          .map((f) => ({ id: f.id, origin: f.origin, destination: f.destination }))}
        onConfirm={handleFinish}
      />
    </>
  );
}

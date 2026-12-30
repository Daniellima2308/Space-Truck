import { useActionConfirmation, deleteTripRequest } from "@/hooks/useActionConfirmation";
import { Trip, Vehicle } from "@/types";
import { useApp } from "@/context/app-context";
import { getTripGrossRevenue, getLastDestination, formatCurrency } from "@/lib/calculations";
import { useNavigate } from "react-router-dom";
import { useState } from "react";
import { FinishTripModal } from "@/components/FinishTripModal";
import { FontAwesomeIcon, iconTruck, iconMapPin, iconChevronRight, iconCheckCircle, iconTrash2 } from "@/lib/icons";

interface ActiveTripCardProps {
  trip: Trip;
}

export function ActiveTripCard({ trip }: ActiveTripCardProps) {
  const { data, finishTrip, deleteTrip } = useApp();
  const { ask, dialog } = useActionConfirmation(trip.id, trip.status);
  const navigate = useNavigate();
  const vehicle = data.vehicles.find((v) => v.id === trip.vehicleId);
  const gross = getTripGrossRevenue(trip);
  const lastDest = getLastDestination(trip);
  const [showFinishModal, setShowFinishModal] = useState(false);

  const operationalMaxKm = Math.max(
    vehicle?.currentKm || 0,
    ...trip.fuelings.map((fueling) => fueling.kmCurrent || 0),
    ...trip.freights
      .filter((freight) => freight.status === "in_progress" || freight.status === "completed")
      .map((freight) => freight.kmInitial || 0),
  );

  const handleFinish = async ({
    km,
    allowPendingPlanned,
  }: {
    km: number;
    allowPendingPlanned: boolean;
  }) => {
    const result = await finishTrip(trip.id, {
      arrivalKm: km,
      allowPendingPlanned,
    });
    if (result.completed) setShowFinishModal(false);
  };

  return (
    <>
      {dialog}
      <div className="rounded-[12px] border border-border bg-card p-4 transition-colors hover:bg-accent/40">
        <button type="button" aria-label="Abrir viagem ativa" onClick={() => navigate(`/trip/${trip.id}`)}
          className="block w-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-profit animate-pulse-glow" />
            <span className="text-xs font-bold uppercase tracking-wide text-profit">Viagem Ativa</span>
          </div>
          <FontAwesomeIcon icon={iconChevronRight} className="w-5 h-5 text-muted-foreground" />
        </div>
        <div className="flex items-center gap-3 mb-3">
          <FontAwesomeIcon icon={iconTruck} className="w-5 h-5 text-muted-foreground" />
          <span className="text-sm font-medium text-secondary-foreground">
            {vehicle ? `${vehicle.brand} ${vehicle.model} - ${vehicle.plate}` : "Veículo não encontrado"}
          </span>
        </div>
        <div className="flex items-center gap-3 mb-4">
          <FontAwesomeIcon icon={iconMapPin} className="w-5 h-5 text-muted-foreground" />
          <span className="text-sm text-muted-foreground">Último destino: <span className="text-foreground font-medium">{lastDest}</span></span>
        </div>
        <div className="space-y-3">
          <div>
            <span className="text-xs text-muted-foreground">Faturamento Parcial</span>
            <p className="tabular-nums text-[28px] font-black leading-tight tracking-tight text-profit">{gross > 0 ? `+ ${formatCurrency(gross)}` : formatCurrency(gross)}</p>
          </div>
        </div>
        </button>
          <div className="mt-3 flex gap-2">
            <button onClick={() => setShowFinishModal(true)}
              className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-[12px] border border-profit/40 px-4 text-sm font-bold text-profit transition-colors hover:bg-profit/10">
              <FontAwesomeIcon icon={iconCheckCircle} className="w-4 h-4" /> Finalizar
            </button>
            <button onClick={async () => {
                if (await ask(deleteTripRequest)) await deleteTrip(trip.id);
              }}
              className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-[12px] border border-border px-3 text-sm font-bold text-expense transition-colors hover:bg-expense/10">
              <FontAwesomeIcon icon={iconTrash2} className="w-4 h-4" /> Excluir
            </button>
          </div>
      </div>
      <FinishTripModal
        open={showFinishModal}
        onClose={() => setShowFinishModal(false)}
        minKm={operationalMaxKm}
        activeFreight={trip.freights?.find(f => f.status === "in_progress") ? { origin: trip.freights.find(f => f.status === "in_progress")!.origin, destination: trip.freights.find(f => f.status === "in_progress")!.destination } : null}
        pendingFreights={trip.freights
          .filter((freight) => freight.status === "planned")
          .map((freight) => ({
            id: freight.id,
            origin: freight.origin,
            destination: freight.destination,
          }))}
        onConfirm={handleFinish}
      />
    </>
  );
}

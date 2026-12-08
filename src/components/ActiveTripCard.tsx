import { Trip, Vehicle } from "@/types";
import { useApp } from "@/context/app-context";
import { getTripGrossRevenue, getLastDestination, formatCurrency } from "@/lib/calculations";
import { useNavigate } from "react-router-dom";
import { useState } from "react";
import { FinishTripModal } from "@/components/FinishTripModal";
import { FontAwesomeIcon, iconTruck, iconMapPin, iconChevronRight, iconCheckCircle, iconTrash2 } from "@/lib/icons";

interface ActiveTripCardProps {
  trip: Trip;
  onRequestFinish?: (trip: Trip) => void;
}

export function ActiveTripCard({ trip, onRequestFinish }: Readonly<ActiveTripCardProps>) {
  const { data, finishTrip, deleteTrip } = useApp();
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
    if (result.odometerUnconfirmed) return "odometer_unconfirmed" as const;
    if (result.alreadyFinished) return "already_finished" as const;
    if (result.validationMessage) return { validationMessage: result.validationMessage };
    if (result.blocked) return false;
    setShowFinishModal(false);
  };

  return (
    <>
      <div className="gradient-active-trip rounded-xl p-5 cursor-pointer transition-all hover:scale-[1.01]"
        onClick={() => navigate(`/trip/${trip.id}`)}>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-profit animate-pulse-glow" />
            <span className="text-xs font-semibold uppercase tracking-widest text-profit">Viagem Ativa</span>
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
        <div className="flex items-center justify-between">
          <div>
            <span className="text-xs text-muted-foreground">Faturamento Parcial</span>
            <p className="text-2xl font-bold font-mono text-profit">{formatCurrency(gross)}</p>
          </div>
          <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => onRequestFinish ? onRequestFinish(trip) : setShowFinishModal(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-profit/10 text-profit text-xs font-semibold hover:bg-profit/20 transition-colors">
              <FontAwesomeIcon icon={iconCheckCircle} className="w-4 h-4" /> Finalizar
            </button>
            <button onClick={() => { if (confirm("Excluir viagem e todos os dados vinculados?")) deleteTrip(trip.id); }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-expense/10 text-expense text-xs font-semibold hover:bg-expense/20 transition-colors">
              <FontAwesomeIcon icon={iconTrash2} className="w-4 h-4" /> Excluir
            </button>
          </div>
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

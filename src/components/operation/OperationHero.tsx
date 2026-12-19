import { useState } from "react";
import { Trip, Vehicle } from "@/types";
import { useNavigate } from "react-router-dom";
import { useApp } from "@/context/app-context";
import { getCurrentFreight } from "@/lib/freightStatus";
import { formatCurrency, getTripGrossRevenue, getTripNetRevenue } from "@/lib/calculations";
import { getTripAgeDays, isTripReadyToFinish } from "@/lib/operationUtils";
import { FinishTripModal } from "@/components/FinishTripModal";
import { toast } from "@/hooks/use-toast";
import { FontAwesomeIcon, iconTruck, iconPlus, iconChevronRight, iconMapPin, iconRoute, iconClock3, iconTrendingUp, iconCheckCircle } from "@/lib/icons";

interface OperationHeroProps {
  vehicles: Vehicle[];
  activeTrips: Trip[];
  onNewTrip: () => void;
}

/**
 * Render an operations status card that adapts its content and actions based on the fleet and active trips.
 *
 * The component shows one of four states: no vehicles registered, vehicles present but no active trips,
 * exactly one active trip (detailed trip view with navigation and revenue/age/status indicators), or
 * multiple active trips (aggregate metrics and summary). Action buttons navigate to vehicle/trip flows or
 * invoke `onNewTrip` as appropriate.
 *
 * @param vehicles - The current fleet used to determine availability and to label a single active trip's vehicle.
 * @param activeTrips - The list of active trips used to decide which UI scenario to render and to compute metrics.
 * @param onNewTrip - Callback invoked when the user requests creating a new trip.
 * @returns A JSX element representing the operations status card tailored to the provided data.
 */
export function OperationHero({ vehicles, activeTrips, onNewTrip }: OperationHeroProps) {
  const navigate = useNavigate();
  const { finishTrip } = useApp();
  const [showFinishModal, setShowFinishModal] = useState(false);

  // Scenario 1: no vehicles registered
  if (vehicles.length === 0) {
    return (
      <div className="space-y-4 rounded-[12px] border border-border bg-card p-5">
        <div className="flex items-start gap-3">
          <FontAwesomeIcon icon={iconTruck} className="mt-0.5 h-6 w-6 shrink-0 text-foreground" />
          <div>
            <p className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground mb-0.5">
              Frota
            </p>
            <h2 className="text-base font-bold text-foreground">Nenhum veículo cadastrado</h2>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              Para iniciar uma viagem, você precisa de pelo menos um veículo na frota.
            </p>
          </div>
        </div>
        <button
          onClick={() => navigate("/vehicles")}
          className="flex h-[52px] w-full items-center justify-center gap-2 rounded-[12px] bg-primary text-base font-extrabold text-primary-foreground transition-transform hover:bg-primary/90 active:scale-[0.98]"
        >
          <FontAwesomeIcon icon={iconPlus} className="w-4 h-4" />
          Cadastrar primeiro veículo
        </button>
      </div>
    );
  }

  // Scenario 2: no active trips
  if (activeTrips.length === 0) {
    return (
      <div className="space-y-4 rounded-[12px] border border-border bg-card p-5">
        <div className="flex items-start gap-3">
          <FontAwesomeIcon icon={iconTruck} className="mt-0.5 h-6 w-6 shrink-0 text-foreground" />
          <div>
            <p className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground mb-0.5">
              Status
            </p>
            <h2 className="text-base font-bold text-foreground">Pronto para operar</h2>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              Nenhuma viagem em andamento.{" "}
              {vehicles.length === 1
                ? `${vehicles[0].brand} ${vehicles[0].model} disponível.`
                : `${vehicles.length} veículos disponíveis.`}
            </p>
          </div>
        </div>
        <button
          onClick={onNewTrip}
          className="flex h-[52px] w-full items-center justify-center gap-2 rounded-[12px] bg-primary text-base font-extrabold text-primary-foreground transition-transform hover:bg-primary/90 active:scale-[0.98]"
        >
          <FontAwesomeIcon icon={iconPlus} className="w-4 h-4" />
          Nova Viagem
        </button>
      </div>
    );
  }

  // Scenario 3: exactly 1 active trip
  if (activeTrips.length === 1) {
    const trip = activeTrips[0];
    const vehicle = vehicles.find((v) => v.id === trip.vehicleId);
    const currentFreight = getCurrentFreight(trip);
    const gross = getTripGrossRevenue(trip);
    const net = getTripNetRevenue(trip);

    // Trip age in days
    const tripAgeDays = getTripAgeDays(trip);

    // Check if trip is ready to finish
    const isReadyToFinish = isTripReadyToFinish(trip);

    const finishMaxKm = Math.max(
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
      try {
        await finishTrip(trip.id, { arrivalKm: km, allowPendingPlanned });
        setShowFinishModal(false);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Tente novamente.";
        toast({ title: "Não deu para finalizar", description: message, variant: "destructive" });
        throw error;
      }
    };

    return (
      <>
        <div
          className="cursor-pointer space-y-4 rounded-[12px] border border-border bg-card p-5 transition-colors hover:bg-accent/40"
          onClick={() => navigate(`/trip/${trip.id}`)}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="relative mt-0.5 inline-flex shrink-0">
                <FontAwesomeIcon icon={iconTruck} className="h-6 w-6 text-profit" />
                <span className="absolute -right-1.5 -top-1 h-2.5 w-2.5 rounded-full border-2 border-card bg-profit animate-pulse-glow" />
              </span>
              <div>
                <p className="text-[10px] uppercase tracking-widest font-semibold text-profit mb-0.5">
                  Em operação
                </p>
                <h2 className="text-base font-bold text-foreground">
                  {vehicle ? `${vehicle.brand} ${vehicle.model}` : "Viagem ativa"}
                </h2>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  {vehicle && (
                    <span className="inline-block px-2 py-0.5 rounded bg-accent text-[10px] font-mono font-bold tracking-wider text-muted-foreground border border-border">
                      {vehicle.plate}
                    </span>
                  )}
                  <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                    <FontAwesomeIcon icon={iconClock3} className="w-2.5 h-2.5" />
                    {tripAgeDays === 0 ? "iniciada hoje" : tripAgeDays === 1 ? "1 dia em estrada" : `${tripAgeDays} dias em estrada`}
                  </span>
                </div>
              </div>
            </div>
            <FontAwesomeIcon icon={iconChevronRight} className="w-5 h-5 text-muted-foreground mt-1" />
          </div>

          {currentFreight ? (
            <div className="space-y-1 border-l-[3px] border-profit py-1 pl-3">
              <p className="text-[10px] uppercase tracking-widest font-semibold text-profit">
                Frete atual
              </p>
              <div className="flex items-center gap-2 text-xs text-foreground font-medium">
                <FontAwesomeIcon icon={iconMapPin} className="w-3.5 h-3.5 text-profit shrink-0" />
                {currentFreight.origin} → {currentFreight.destination}
              </div>
            </div>
          ) : isReadyToFinish ? (
            <div className="border-l-[3px] border-profit py-1 pl-3">
              <p className="text-xs font-semibold text-profit">
                ✓ Todos os fretes concluídos — pronta para fechar.
              </p>
            </div>
          ) : (
            <div className="border-l-[3px] border-border py-1 pl-3">
              <p className="text-xs text-muted-foreground">
                {trip.freights.some((f) => f.status === "planned")
                  ? "Frete planejado aguardando início."
                  : "Nenhum frete em andamento."}
              </p>
            </div>
          )}

          <div className="flex flex-col items-stretch gap-3 pt-1 border-t border-border/40 min-[420px]:flex-row min-[420px]:items-end min-[420px]:justify-between">
            <div className="space-y-0.5">
              <div>
                <p className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground">
                  Bruto parcial
                </p>
                <p className="tabular-nums text-[28px] font-black leading-tight tracking-tight text-profit">{gross > 0 ? `+ ${formatCurrency(gross)}` : formatCurrency(gross)}</p>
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
            {isReadyToFinish ? (
              <button
                onClick={(e) => { e.stopPropagation(); setShowFinishModal(true); }}
                className="flex h-12 items-center justify-center gap-1.5 rounded-[12px] border border-profit/40 px-5 text-sm font-bold text-profit transition-colors hover:bg-profit/10"
              >
                <FontAwesomeIcon icon={iconCheckCircle} className="w-3.5 h-3.5" /> Finalizar
              </button>
            ) : (
              <button
                onClick={(e) => { e.stopPropagation(); navigate(`/trip/${trip.id}`); }}
                className="flex h-12 items-center justify-center gap-1.5 rounded-[12px] bg-primary px-5 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90"
              >
                Continuar <FontAwesomeIcon icon={iconChevronRight} className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <FinishTripModal
          open={showFinishModal}
          onClose={() => setShowFinishModal(false)}
          minKm={finishMaxKm}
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

  // Scenario 4: multiple active trips
  const totalRevenue = activeTrips.reduce((sum, t) => sum + getTripGrossRevenue(t), 0);
  const totalNet = activeTrips.reduce((sum, t) => sum + getTripNetRevenue(t), 0);
  const tripsWithActiveFreight = activeTrips.filter((t) => getCurrentFreight(t) !== null);
  const tripsReadyToFinish = activeTrips.filter(isTripReadyToFinish);

  return (
    <div className="space-y-4 rounded-[12px] border border-warning/40 bg-card p-5">
      <div className="flex items-start gap-3">
        <span className="relative mt-0.5 inline-flex shrink-0">
          <FontAwesomeIcon icon={iconRoute} className="h-6 w-6 text-warning" />
          <span className="tabular-nums absolute -right-2.5 -top-2 flex h-5 w-5 items-center justify-center rounded-full border-2 border-card bg-warning text-[9px] font-black text-warning-foreground">{activeTrips.length}</span>
        </span>
        <div>
          <p className="text-[10px] uppercase tracking-widest font-semibold text-warning mb-0.5">
            Múltiplas operações
          </p>
          <h2 className="text-base font-bold text-foreground">
            {activeTrips.length} viagens em andamento
          </h2>
          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
            {tripsWithActiveFreight.length > 0 && (
              <span className="text-xs text-muted-foreground">
                {tripsWithActiveFreight.length} com frete ativo
              </span>
            )}
            {tripsReadyToFinish.length > 0 && (
              <span className="text-[10px] font-semibold text-profit bg-profit/10 px-2 py-0.5 rounded-full">
                {tripsReadyToFinish.length} pronta{tripsReadyToFinish.length > 1 ? "s" : ""} para fechar
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-[12px] border border-border px-3.5 py-3">
          <p className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground">
            Receita bruta
          </p>
          <p className="tabular-nums text-xl font-black tracking-tight text-profit">{totalRevenue > 0 ? `+ ${formatCurrency(totalRevenue)}` : formatCurrency(totalRevenue)}</p>
        </div>
        <div className="rounded-[12px] border border-border px-3.5 py-3">
          <p className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground">
            Receita líquida
          </p>
          <p className={`tabular-nums text-xl font-black tracking-tight ${totalNet > 0 ? "text-profit" : totalNet < 0 ? "text-expense" : "text-foreground"}`}>
            {totalNet > 0 ? `+ ${formatCurrency(totalNet)}` : formatCurrency(totalNet)}
          </p>
        </div>
      </div>

      <button
        onClick={onNewTrip}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-[12px] border border-border bg-card text-sm font-bold text-foreground transition-colors hover:bg-accent"
      >
        <FontAwesomeIcon icon={iconPlus} className="w-4 h-4" />
        Nova Viagem
      </button>
    </div>
  );
}

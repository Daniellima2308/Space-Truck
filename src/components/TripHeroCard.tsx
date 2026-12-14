import { Trip, Vehicle } from "@/types";
import { formatDate, formatNumber, getTripLatestCheckpointKm } from "@/lib/calculations";
import { Progress } from "@/components/ui/progress";
import { getCurrentFreight } from "@/lib/freightStatus";
import { calculateEta } from "@/lib/freightAnalysis";
import { FontAwesomeIcon, iconClock3, iconGauge, iconMapPin, iconRoute } from "@/lib/icons";

interface TripHeroCardProps {
  trip: Trip;
  vehicle: Vehicle | undefined;
}

const AVG_SPEED_KMH = 65;

export function TripHeroCard({ trip, vehicle }: TripHeroCardProps) {
  const vehicleOdometerKm = vehicle?.currentKm || 0;
  const currentFreight = getCurrentFreight(trip);

  const tripLatestKm = getTripLatestCheckpointKm(trip);
  const heroReferenceKm = Math.max(vehicleOdometerKm, tripLatestKm);

  const freightEstimated = currentFreight?.estimatedDistance || 0;
  const rawProgressKm = currentFreight ? heroReferenceKm - currentFreight.kmInitial : 0;
  const progressedKm = Math.max(0, rawProgressKm);
  const cappedProgressKm = freightEstimated > 0 ? Math.min(progressedKm, freightEstimated) : progressedKm;
  const remainingKm = freightEstimated > 0 ? Math.max(0, freightEstimated - cappedProgressKm) : 0;
  const progressPercent = freightEstimated > 0 ? Math.min(100, (cappedProgressKm / freightEstimated) * 100) : 0;

  const arrivalEstimate = remainingKm > 0 ? calculateEta(remainingKm, AVG_SPEED_KMH) : null;

  const shouldShowArrivalEstimate = !!currentFreight && freightEstimated > 0;

  return (
    <div className="rounded-[12px] border border-border bg-card p-4 space-y-3 shadow-[0_12px_32px_-16px_rgba(0,0,0,0.35)] dark:bg-gradient-to-b dark:from-card dark:to-background">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-foreground">
            {vehicle ? `${vehicle.brand} ${vehicle.model}` : "Veículo"}
          </h2>
          <div className="flex items-center gap-2 mt-1">
            <span className="px-2 py-0.5 rounded-[12px] bg-accent text-[11px] font-mono font-bold tracking-wider text-muted-foreground border border-border">
              {vehicle?.plate || "---"}
            </span>
            <span className="text-xs text-muted-foreground">{formatDate(trip.createdAt)}</span>
          </div>
        </div>
        <div className="text-right">
          <div className="flex items-center gap-1.5 justify-end text-muted-foreground mb-0.5">
            <FontAwesomeIcon icon={iconGauge} className="w-3.5 h-3.5" />
            <span className="text-[10px] uppercase tracking-wider font-semibold">Odômetro</span>
          </div>
          <p className="tabular-nums text-2xl font-black tracking-tight text-foreground">
            {formatNumber(heroReferenceKm)} <span className="text-xs font-medium text-muted-foreground">km</span>
          </p>
          {tripLatestKm > vehicleOdometerKm && (
            <p className="text-[10px] text-muted-foreground">Baseado no último lançamento de KM desta viagem.</p>
          )}
        </div>
      </div>

      {currentFreight ? (
        <div className="space-y-2.5">
          <div className="space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-primary-text">Frete atual</p>
            <p className="text-xs text-muted-foreground flex items-center gap-1.5 leading-tight">
              <FontAwesomeIcon icon={iconMapPin} className="w-3.5 h-3.5 text-primary-text" /> {currentFreight.origin} → {currentFreight.destination}
            </p>
          </div>

          {shouldShowArrivalEstimate ? (
            <>
              <Progress value={progressPercent} className="h-2.5 bg-secondary" />
              <div className="space-y-1.5">
                
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-foreground">
                  <span className="inline-flex items-center gap-1 font-semibold font-mono">
                    <FontAwesomeIcon icon={iconRoute} className="w-3 h-3 text-muted-foreground" />
                    {formatNumber(cappedProgressKm)} / {formatNumber(freightEstimated)} km
                  </span>
                  <span className="text-muted-foreground">•</span>
                  <span className="inline-flex items-center gap-1">
                    <FontAwesomeIcon icon={iconClock3} className="w-3 h-3 text-muted-foreground" />
                    {arrivalEstimate?.durationLabel ?? "Chegando"}
                  </span>
                  <span className="text-muted-foreground">•</span>
                  <span className="inline-flex items-center gap-1">
                    <FontAwesomeIcon icon={iconMapPin} className="w-3 h-3 text-muted-foreground" />
                    {arrivalEstimate?.arrivalLabel ?? "Agora"}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div className="border-l-4 border-warning pl-3 py-1">
              <p className="text-xs font-semibold text-foreground">Sem previsão de chegada ainda.</p>
            </div>
          )}
        </div>
      ) : (
        <div className="py-1">
          <p className="text-xs font-semibold text-foreground">Nenhum frete rodando agora.</p>
        </div>
      )}
    </div>
  );
}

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
  const hasPlannedFreight = trip.freights.some((freight) => freight.status === "planned");
  const hasAnyFreight = trip.freights.length > 0;

  return (
    <div className="gradient-card rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-foreground">
            {vehicle ? `${vehicle.brand} ${vehicle.model}` : "Veículo"}
          </h2>
          <div className="flex items-center gap-2 mt-1">
            <span className="px-2 py-0.5 rounded bg-accent text-[11px] font-mono font-bold tracking-wider text-muted-foreground border border-border">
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
          <p className="text-lg font-black font-mono text-foreground">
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
              <div className="space-y-1.5 rounded-lg bg-secondary/40 px-2.5 py-2 border border-border/60">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-primary-text">Previsão de chegada</p>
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
            <div className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2.5">
              <p className="text-xs font-semibold text-foreground">Previsão de rota indisponível por enquanto.</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                Você pode continuar lançando a viagem normalmente. Revise origem e destino deste frete para tentar liberar a previsão.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-lg bg-secondary/50 p-3">
          <p className="text-xs font-semibold text-foreground">Nenhum frete em andamento neste momento.</p>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            {hasPlannedFreight
              ? "Tem frete aguardando início. Toque em Iniciar no próximo trecho para voltar a acompanhar progresso e previsão de chegada."
              : hasAnyFreight
                ? "Os fretes lançados já ficaram para trás. Se a operação encerrou, vale revisar os números e finalizar a viagem quando quiser."
                : "Ainda não tem frete lançado nesta viagem. Cadastre o primeiro trecho para liberar progresso, KM previsto e previsão de chegada no painel."}
          </p>
        </div>
      )}
    </div>
  );
}

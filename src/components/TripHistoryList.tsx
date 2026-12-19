import { Trip } from "@/types";
import { useApp } from "@/context/app-context";
import {
  formatCurrency,
  formatDate,
  formatNumber,
  getTripKmBasisTotal,
  getTripNetRevenue,
  getTripTotalPersonalExpenses,
} from "@/lib/calculations";
import { appPath } from "@/lib/routes";
import { useNavigate } from "react-router-dom";
import { FontAwesomeIcon, iconCheckCircle, iconChevronRight } from "@/lib/icons";

interface TripHistoryListProps {
  trips: Trip[];
}

export function TripHistoryList({ trips }: TripHistoryListProps) {
  const { data } = useApp();
  const navigate = useNavigate();

  if (trips.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <p className="text-sm">Nenhuma viagem finalizada ainda.</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {trips.map((trip) => {
        const vehicle = data.vehicles.find((v) => v.id === trip.vehicleId);
        const net = getTripNetRevenue(trip);
        const personal = getTripTotalPersonalExpenses(trip);
        // Ordem explícita por km inicial (desempate pela criação):
        // a lista pode vir fora de ordem e origem/destino são as pontas reais.
        const operational = trip.freights
          .filter((f) => f.status !== "planned")
          .sort(
            (a, b) =>
              a.kmInitial - b.kmInitial ||
              a.createdAt.localeCompare(b.createdAt) ||
              a.id.localeCompare(b.id),
          );
        const routeLabel =
          operational.length > 0
            ? `${operational[0].origin} → ${operational[operational.length - 1].destination}`
            : "Viagem sem frete lançado";
        const kmBasis = getTripKmBasisTotal(trip);
        const dateLabel = trip.finishedAt
          ? `${formatDate(trip.createdAt)} a ${formatDate(trip.finishedAt)}`
          : formatDate(trip.createdAt);
        return (
          <button
            key={trip.id}
            type="button"
            onClick={() => navigate(appPath(`/trip/${trip.id}`))}
            aria-label={`Abrir viagem ${routeLabel}`}
            className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-[12px] border border-border bg-card p-4 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex min-w-0 items-center gap-3">
              <FontAwesomeIcon icon={iconCheckCircle} className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                <span className="block break-words text-sm font-semibold leading-snug">{routeLabel}</span>
                <span className="tabular-nums block text-xs text-muted-foreground">
                  {vehicle ? `${vehicle.plate} • ${vehicle.brand} ${vehicle.model} · ` : ""}
                  {dateLabel}
                </span>
                {kmBasis.km > 0 && (
                  <span className="tabular-nums block text-xs text-muted-foreground">
                    {kmBasis.source === "estimated" ? "≈" : ""}
                    {formatNumber(kmBasis.km)} km
                    {kmBasis.source === "estimated" ? " estimados" : " rodados"}
                  </span>
                )}
                {personal > 0 && (
                  <span className="tabular-nums block text-xs text-muted-foreground">
                    Diário de Gastos (fora do líquido): − {formatCurrency(personal)}
                  </span>
                )}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className={`tabular-nums text-base font-extrabold ${net > 0 ? "text-profit" : net < 0 ? "text-expense" : "text-foreground"}`}>
                {net > 0 ? `+ ${formatCurrency(net)}` : formatCurrency(net)}
              </span>
              <FontAwesomeIcon icon={iconChevronRight} className="h-4 w-4 text-muted-foreground" />
            </span>
          </button>
        );
      })}
    </div>
  );
}

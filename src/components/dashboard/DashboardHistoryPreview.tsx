import { useNavigate } from "react-router-dom";
import { TripHistoryList } from "@/components/TripHistoryList";
import { Trip } from "@/types";
import { FontAwesomeIcon, iconHistory, iconArrowRight, iconPlus } from "@/lib/icons";

interface DashboardHistoryPreviewProps {
  trips?: Trip[] | null;
}

export function DashboardHistoryPreview({ trips }: DashboardHistoryPreviewProps) {
  const navigate = useNavigate();
  const safeTrips = Array.isArray(trips) ? trips : [];
  const hasHistory = safeTrips.length > 0;

  return (
    <section>
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2">
          <FontAwesomeIcon icon={iconHistory} className="w-3.5 h-3.5 text-muted-foreground" />
          <h2 className="text-base font-extrabold tracking-tight text-foreground">
            Últimas viagens finalizadas
          </h2>
        </div>
        {hasHistory && (
          <button
            onClick={() => navigate("/history")}
            className="-mr-2 flex h-12 items-center gap-1 px-2 text-sm font-bold text-foreground transition-colors"
          >
            Ver tudo <FontAwesomeIcon icon={iconArrowRight} className="w-3 h-3" />
          </button>
        )}
      </div>
      {hasHistory ? (
        <>
          <p className="text-xs text-muted-foreground mb-3">
            Independentemente do filtro de período acima
          </p>
          <TripHistoryList trips={safeTrips} />
        </>
      ) : (
        <div className="space-y-3 rounded-[12px] border border-dashed border-border bg-card p-5 text-center">
          <p className="text-sm font-medium">Nenhuma viagem finalizada ainda</p>
          <p className="text-xs text-muted-foreground">
            Ao finalizar sua primeira viagem ela aparecerá aqui.
          </p>
          <button
            onClick={() => navigate("/new-trip")}
            className="mx-auto flex h-12 items-center gap-1.5 rounded-[12px] border border-border bg-card px-5 text-sm font-bold text-foreground transition-colors hover:bg-accent"
          >
            <FontAwesomeIcon icon={iconPlus} className="w-3.5 h-3.5" /> Iniciar primeira viagem
          </button>
        </div>
      )}
    </section>
  );
}

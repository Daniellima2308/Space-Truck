import { useApp } from "@/context/app-context";
import { useNavigate } from "react-router-dom";
import { getCurrentFreight } from "@/lib/freightStatus";
import { Trip } from "@/types";
import {
  OperationHero,
  OperationQuickStats,
  OperationQuickActions,
  OperationAlerts,
  OperationTripCard,
} from "@/components/operation";

/** Sort open trips by operational priority:
 *  1. has active (in_progress) freight
 *  2. ready to finish (has freights, no active)
 *  3. has pending planned freight
 *  4. no entries yet
 *  Within each tier, most recently created first. */
function sortTripsByPriority(trips: Trip[]): Trip[] {
  const priorityScore = (t: Trip): number => {
    const active = getCurrentFreight(t);
    if (active) return 0;

    const hasPlanned = t.freights.some((f) => f.status === "planned");
    if (hasPlanned) return 2;

    const hasFreights = t.freights.length > 0;
    if (hasFreights) return 1;
    return 3;
  };

  return [...trips].sort((a, b) => {
    const diff = priorityScore(a) - priorityScore(b);
    if (diff !== 0) return diff;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

const OperationPage = () => {
  const { data, loading } = useApp();
  const navigate = useNavigate();

  const activeTrips = data.trips.filter((t) => t.status === "open");
  const sortedActiveTrips = sortTripsByPriority(activeTrips);
  const isSingleTrip = activeTrips.length === 1;

  const todayTrips = data.trips.filter((t) => {
    const d = new Date(t.createdAt);
    const now = new Date();
    return d.toDateString() === now.toDateString();
  });

  const handleNewTrip = () => {
    if (data.vehicles.length === 0) {
      navigate("/vehicles");
      return;
    }
    navigate("/new-trip");
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background px-4 pt-6" role="status" aria-busy="true" aria-label="Carregando">
        <div className="h-8 w-36 animate-pulse rounded-[12px] bg-muted" />
        <div className="mt-5 h-44 animate-pulse rounded-[12px] bg-muted" />
        <div className="mt-4 h-28 animate-pulse rounded-[12px] bg-muted" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-44">
      {/* ── Header ── */}
      <header className="px-4 pt-6 pb-3">
        <h1 className="text-[28px] font-black leading-tight tracking-tight">Operação</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Cockpit operacional · {new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}
        </p>
      </header>

      <div className="space-y-6 px-4 pt-2">
        {/* ── Hero contextual ── */}
        <OperationHero
          vehicles={data.vehicles}
          activeTrips={sortedActiveTrips}
          onNewTrip={handleNewTrip}
        />

        {/* ── Quick stats — hidden in single-trip mode (Hero already shows revenue) ── */}
        {!isSingleTrip && (
          <OperationQuickStats activeTrips={activeTrips} todayTrips={todayTrips} />
        )}

        {/* ── Ações rápidas ── */}
        <OperationQuickActions
          vehicles={data.vehicles}
          activeTrips={activeTrips}
          onNewTrip={handleNewTrip}
          singleTripMode={isSingleTrip}
        />

        {/* ── Atenção agora — in single-trip mode only shows pending_planned (Hero covers the rest) ── */}
        {activeTrips.length > 0 && (
          <OperationAlerts
            activeTrips={sortedActiveTrips}
            vehicles={data.vehicles}
            singleTripMode={isSingleTrip}
          />
        )}

        {/* ── Viagens em andamento — hidden in single-trip mode (Hero IS the card) ── */}
        {!isSingleTrip && (
          sortedActiveTrips.length > 0 ? (
            <section className="space-y-3">
              <h2 className="text-lg font-extrabold tracking-tight">Viagens em andamento</h2>
              {sortedActiveTrips.map((trip) => (
                <OperationTripCard key={trip.id} trip={trip} />
              ))}
            </section>
          ) : (
            /* ── Empty state premium ── */
            data.vehicles.length > 0 && (
              <div className="flex flex-col items-center justify-center gap-5 rounded-[12px] border border-dashed border-border bg-card px-5 py-10">
                <span className="text-4xl" aria-hidden="true">🚛</span>
                <div className="text-center space-y-1.5">
                  <p className="text-base font-bold text-foreground">Nenhuma viagem ativa</p>
                  <p className="text-sm text-muted-foreground max-w-[240px] leading-relaxed">
                    A frota está disponível. Inicie uma nova viagem para começar a operar.
                  </p>
                </div>
                <button
                  onClick={handleNewTrip}
                  className="h-[52px] rounded-[12px] bg-primary px-6 text-base font-extrabold text-primary-foreground transition-transform hover:bg-primary/90 active:scale-[0.98]"
                >
                  Iniciar nova viagem
                </button>
              </div>
            )
          )
        )}
      </div>
    </div>
  );
};

export default OperationPage;

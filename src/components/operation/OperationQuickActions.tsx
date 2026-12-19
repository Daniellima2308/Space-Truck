import { Trip, Vehicle } from "@/types";
import { useNavigate } from "react-router-dom";
import { getCurrentFreight } from "@/lib/freightStatus";
import { isTripReadyToFinish } from "@/lib/operationUtils";
import { FontAwesomeIcon, iconPlus, iconTruck, iconHistory, iconChevronRight, iconWallet, iconCheckCircle } from "@/lib/icons";

interface OperationQuickActionsProps {
  vehicles: Vehicle[];
  activeTrips: Trip[];
  onNewTrip: () => void;
  /** When true (single active trip), skip primary navigation/finish actions already present in OperationHero */
  singleTripMode?: boolean;
}

/**
 * Render a set of context-aware quick action buttons for trip and fleet operations.
 *
 * The displayed actions depend on `activeTrips` and `vehicles` (for example: continue an ongoing freight,
 * view a single active trip, start a new trip, finalize a trip ready to finish, record a personal expense,
 * navigate to fleet or history). Returns `null` when no actions apply.
 *
 * @param vehicles - Available vehicles used to build fleet-related actions and counts
 * @param activeTrips - Currently active trips used to derive contextual and completion actions
 * @param onNewTrip - Callback invoked to start a new trip
 * @returns A section element containing the quick action buttons, or `null` when no actions are applicable
 */
export function OperationQuickActions({ vehicles, activeTrips, onNewTrip, singleTripMode = false }: OperationQuickActionsProps) {
  const navigate = useNavigate();

  const singleActiveTrip = activeTrips.length === 1 ? activeTrips[0] : null;
  const activeFreightTrip = activeTrips.find((t) => getCurrentFreight(t) !== null);

  // Trip ready to finish: has freights and all are completed
  const readyToFinishTrip = activeTrips.find(isTripReadyToFinish);

  const actions: Array<{
    icon: typeof iconPlus;
    label: string;
    description: string;
    onClick: () => void;
    variant: "primary" | "secondary" | "success";
  }> = [];

  // Context-aware primary action — always rendered to keep a focusable entry-point for keyboard users
  if (activeFreightTrip) {
    actions.push({
      icon: iconChevronRight,
      label: "Continuar operação",
      description: "Frete em andamento",
      onClick: () => navigate(`/trip/${activeFreightTrip.id}`),
      variant: "primary",
    });
  } else if (singleActiveTrip) {
    actions.push({
      icon: iconChevronRight,
      label: "Ver viagem ativa",
      description: "Abrir detalhes",
      onClick: () => navigate(`/trip/${singleActiveTrip.id}`),
      variant: "primary",
    });
  } else if (!singleTripMode && vehicles.length > 0) {
    actions.push({
      icon: iconPlus,
      label: "Nova Viagem",
      description: "Iniciar operação",
      onClick: onNewTrip,
      variant: "primary",
    });
  }

  // Finalizar viagem shortcut — suppressed in single-trip mode (Hero handles it)
  if (!singleTripMode && readyToFinishTrip) {
    actions.push({
      icon: iconCheckCircle,
      label: "Finalizar viagem",
      description: "Todos os fretes concluídos",
      onClick: () => navigate(`/trip/${readyToFinishTrip.id}`),
      variant: "success",
    });
  }

  // Registrar gasto pessoal when there's an active trip
  if (activeTrips.length > 0) {
    actions.push({
      icon: iconWallet,
      label: "Gasto pessoal",
      description: "Alimentação, banho…",
      onClick: () => navigate("/personal-expenses"),
      variant: "secondary",
    });
  }

  // Secondary actions
  if (vehicles.length > 0) {
    actions.push({
      icon: iconTruck,
      label: "Ir para Frota",
      description: `${vehicles.length} veículo${vehicles.length > 1 ? "s" : ""}`,
      onClick: () => navigate("/vehicles"),
      variant: "secondary",
    });
  }

  actions.push({
    icon: iconHistory,
    label: "Ver histórico",
    description: "Viagens concluídas",
    onClick: () => navigate("/history"),
    variant: "secondary",
  });

  if (actions.length === 0) return null;

  return (
    <section className="space-y-2">
      <h2 className="text-lg font-extrabold tracking-tight">
        Ações rápidas
      </h2>
      <div className="grid grid-cols-2 gap-2">
        {actions.map((action) => (
          <button
            key={action.label}
            onClick={action.onClick}
            className={`flex min-h-[72px] flex-col items-start justify-center gap-1.5 rounded-[12px] border p-4 text-left transition-colors ${
              action.variant === "primary"
                ? "border-transparent bg-primary text-primary-foreground hover:bg-primary/90"
                : action.variant === "success"
                  ? "border-profit/40 bg-card hover:bg-accent/50"
                  : "border-border bg-card hover:bg-accent/50"
            }`}
          >
            <FontAwesomeIcon
              icon={action.icon}
              className={`h-5 w-5 ${
                action.variant === "primary" ? "text-primary-foreground" : action.variant === "success" ? "text-profit" : "text-foreground"
              }`}
            />
            <div>
              <p
                className={`text-sm font-extrabold ${
                  action.variant === "primary" ? "text-primary-foreground" : action.variant === "success" ? "text-profit" : "text-foreground"
                }`}
              >
                {action.label}
              </p>
              <p className={`mt-0.5 text-xs ${action.variant === "primary" ? "text-primary-foreground/80" : "text-muted-foreground"}`}>{action.description}</p>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}

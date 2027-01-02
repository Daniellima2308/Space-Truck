import { NotificationPrompt } from "@/components/NotificationPrompt";
import { MaintenanceAlert } from "@/types";
import { FontAwesomeIcon, iconAlertTriangle, iconWrench } from "@/lib/icons";

interface Props {
  alerts: MaintenanceAlert[];
}

export function MaintenanceAlerts({ alerts }: Props) {
  if (alerts.length === 0) return null;

  return (
    <section className="space-y-2">
      {alerts.map((alert) => {
        const isOverdue = alert.status === "overdue";
        return (
          <div
            key={alert.service.id}
            className={`flex items-center gap-3 rounded-[12px] border bg-card p-4 ${
              isOverdue ? "border-expense/40" : "border-warning/40"
            }`}
          >
            <div className="shrink-0">
              {isOverdue ? (
                <FontAwesomeIcon icon={iconAlertTriangle} className="w-5 h-5 text-expense" />
              ) : (
                <FontAwesomeIcon icon={iconWrench} className="w-5 h-5 text-warning" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className={`text-sm font-bold ${isOverdue ? "text-expense" : "text-warning"}`}>
                {isOverdue ? "Atenção" : "Manutenção Próxima"}: {alert.service.serviceName}
                {isOverdue ? " Vencido!" : ""}
              </p>
              <p className="text-xs text-muted-foreground">
                {alert.vehicle.brand} {alert.vehicle.model} • {alert.vehicle.plate}
                {isOverdue
                  ? ` • ${Math.abs(Math.round(alert.kmRemaining))} km além do limite`
                  : ` • Faltam ${Math.round(alert.kmRemaining)} km`}
              </p>
            </div>
          </div>
        );
      })}
      <NotificationPrompt />
    </section>
  );
}

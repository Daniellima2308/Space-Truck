import { useState, useEffect } from "react";
import { FontAwesomeIcon, iconBell } from "@/lib/icons";
import {
  notificationPermissionState,
  requestNotificationPermission,
  showLocalNotification,
} from "@/lib/nativeNotifications";

export function NotificationPrompt() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    void notificationPermissionState()
      .then((state) => {
        if (state === "prompt" && !sessionStorage.getItem("notif-dismissed")) {
          setShow(true);
        }
      })
      .catch(() => undefined);
  }, []);

  const handleEnable = async () => {
    if (await requestNotificationPermission()) {
      await showLocalNotification("Space Truck 🚛", "Alertas de manutenção ativados!");
    }
    setShow(false);
  };

  const handleDismiss = () => {
    sessionStorage.setItem("notif-dismissed", "1");
    setShow(false);
  };

  if (!show) return null;

  return (
    <div className="flex items-center gap-3 rounded-[12px] border border-border bg-card p-4">
<FontAwesomeIcon icon={iconBell} className="h-5 w-5 shrink-0 text-foreground" />
      <div className="flex-1">
        <p className="text-sm font-semibold">Alertas de manutenção</p>
        <p className="text-xs text-muted-foreground">Deseja receber alertas quando a manutenção do seu caminhão estiver próxima?</p>
      </div>
      <div className="flex gap-2">
        <button onClick={handleDismiss} className="h-12 px-3 text-sm font-semibold text-muted-foreground">Não</button>
        <button onClick={handleEnable} className="h-12 rounded-[12px] bg-foreground px-4 text-sm font-bold text-background">Ativar</button>
      </div>
    </div>
  );
}

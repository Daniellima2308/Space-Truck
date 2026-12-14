import { useState, useEffect } from "react";
import { usePendingOfflineCount } from "@/hooks/usePendingOfflineCount";
import { useAuth } from "@/context/auth-context";
import { FontAwesomeIcon, iconCloudOff, iconRefreshCw } from "@/lib/icons";

export function ConnectionIndicator() {
  const [online, setOnline] = useState(navigator.onLine);
  const { user } = useAuth();
  const { count: pendingCount, legacy, unreadable } = usePendingOfflineCount(user?.id);

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  if (online && pendingCount === 0 && !legacy && !unreadable) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {!online && (
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-warning/15 text-warning text-[10px] font-semibold">
          <FontAwesomeIcon icon={iconCloudOff} className="w-3.5 h-3.5" />
          <span>Offline</span>
          {pendingCount > 0 && (
            <span className="ml-0.5 bg-warning text-warning-foreground rounded-full w-4 h-4 flex items-center justify-center text-[8px] font-bold">
              {pendingCount}
            </span>
          )}
        </div>
      )}
      {online && pendingCount > 0 && (
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/15 text-primary-text text-[10px] font-semibold">
          <FontAwesomeIcon icon={iconRefreshCw} className="w-3.5 h-3.5" />
          <span>Sincronização pendente ({pendingCount})</span>
        </div>
      )}
      {(legacy || unreadable) && (
        <output className="flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg bg-warning/15 text-warning text-[10px] font-semibold">
          <FontAwesomeIcon icon={iconCloudOff} className="w-3.5 h-3.5" />
          {unreadable && <span>Fila offline ilegível. Não limpe os dados do aplicativo.</span>}
          {legacy && <span>Registros offline antigos preservados. Recuperação necessária. Não limpe os dados nem cadastre novamente os registros sem conferência.</span>}
        </output>
      )}
    </div>
  );
}

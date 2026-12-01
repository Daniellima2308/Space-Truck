import { useEffect, useState } from "react";
import { getOfflineQueue } from "@/lib/offlineQueue";
import { hasLegacyOfflineWork, hasUnreadableOfflineQueue } from "@/lib/offlineStorageStatus";

export function usePendingOfflineCount(userId: string | undefined) {
  const [state, setState] = useState({
    userId,
    count: 0,
    legacy: false,
    unreadable: false,
  });
  useEffect(() => {
    const check = () => setState({
      userId,
      count: getOfflineQueue(userId).length,
      legacy: !!userId && hasLegacyOfflineWork(),
      unreadable: hasUnreadableOfflineQueue(userId),
    });
    check();
    const interval = setInterval(check, 2000);
    window.addEventListener("storage", check);
    return () => {
      clearInterval(interval);
      window.removeEventListener("storage", check);
    };
  }, [userId]);

  return state.userId === userId
    ? state
    : { userId, count: 0, legacy: false, unreadable: false };
}

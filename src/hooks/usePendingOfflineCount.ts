import { useEffect, useState } from "react";
import { hasLegacyOfflineWork, readOfflineQueueStatus } from "@/lib/offlineStorageStatus";

export function usePendingOfflineCount(userId: string | undefined) {
  const [state, setState] = useState({
    userId,
    count: 0,
    legacy: false,
    unreadable: false,
  });
  useEffect(() => {
    const check = () => {
      const { count, unreadable } = readOfflineQueueStatus(userId);
      const legacy = !!userId && hasLegacyOfflineWork();
      setState(previous =>
        previous.userId === userId &&
        previous.count === count &&
        previous.legacy === legacy &&
        previous.unreadable === unreadable
          ? previous
          : { userId, count, legacy, unreadable },
      );
    };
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

import { LEGACY_OFFLINE_QUEUE_KEY, OFFLINE_QUEUE_KEY, scopedOfflineKey } from "./offlineStorageKeys";

type Owner = string | null | undefined;

export function hasLegacyOfflineWork(): boolean {
  try {
    const queue = localStorage.getItem(LEGACY_OFFLINE_QUEUE_KEY);
    if (queue === null) return false;
    const parsed: unknown = JSON.parse(queue);
    return !Array.isArray(parsed) || parsed.length > 0;
  } catch {
    return true;
  }
}

export function readOfflineQueueStatus(userId: Owner): { count: number; unreadable: boolean } {
  const key = scopedOfflineKey(OFFLINE_QUEUE_KEY, userId);
  if (!key) return { count: 0, unreadable: false };
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return { count: 0, unreadable: false };
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? { count: parsed.length, unreadable: false }
      : { count: 0, unreadable: true };
  } catch {
    return { count: 0, unreadable: true };
  }
}

export function hasUnreadableOfflineQueue(userId: Owner): boolean {
  return readOfflineQueueStatus(userId).unreadable;
}

import { LEGACY_OFFLINE_QUEUE_KEY, OFFLINE_QUEUE_KEY, scopedOfflineKey } from "./offlineStorageKeys";
import type { OfflineAction } from "./offlineQueue";

type Owner = string | null | undefined;

function isOfflineAction(value: unknown): value is OfflineAction {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value && typeof value.id === "string" && value.id.length > 0 &&
    "type" in value && typeof value.type === "string" && value.type.length > 0 &&
    "createdAt" in value && typeof value.createdAt === "string" &&
    "payload" in value && typeof value.payload === "object" &&
    value.payload !== null && !Array.isArray(value.payload)
  );
}

export function parseOfflineQueue(raw: string | null): OfflineAction[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Fila offline inválida.");
  }
  if (!Array.isArray(parsed) || !parsed.every(isOfflineAction)) {
    throw new Error("Fila offline inválida.");
  }
  return parsed;
}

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
    const queue = parseOfflineQueue(localStorage.getItem(key));
    return { count: queue.length, unreadable: false };
  } catch {
    return { count: 0, unreadable: true };
  }
}

export function hasUnreadableOfflineQueue(userId: Owner): boolean {
  return readOfflineQueueStatus(userId).unreadable;
}

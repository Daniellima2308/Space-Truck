type Owner = string | null | undefined;

export function hasLegacyOfflineWork(): boolean {
  try {
    const queue = localStorage.getItem("copiloto-offline-queue");
    if (queue === null) return false;
    const parsed: unknown = JSON.parse(queue);
    return !Array.isArray(parsed) || parsed.length > 0;
  } catch {
    return true;
  }
}

export function hasUnreadableOfflineQueue(userId: Owner): boolean {
  if (!userId) return false;
  try {
    const raw = localStorage.getItem("copiloto-offline-queue:v2:" + encodeURIComponent(userId));
    if (raw === null) return false;
    return !Array.isArray(JSON.parse(raw));
  } catch {
    return true;
  }
}

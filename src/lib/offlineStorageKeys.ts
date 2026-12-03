// Preserve o formato das chaves persistidas e os dados legados sem proprietário.
export const LEGACY_OFFLINE_QUEUE_KEY = "copiloto-offline-queue";
export const OFFLINE_QUEUE_KEY = "copiloto-offline-queue:v2:";

export function scopedOfflineKey(prefix: string, userId: string | null | undefined): string | null {
  return userId ? prefix + encodeURIComponent(userId) : null;
}

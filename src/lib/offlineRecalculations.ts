// Cada recálculo possui uma chave própria para não sobrescrever outras pendências.
const prefix = (userId: string) => "copiloto-offline-recalc:v2:" + encodeURIComponent(userId) + ":";

export function saveOfflineRecalculation(userId: string, actionId: string, tripId: string) {
  localStorage.setItem(prefix(userId) + encodeURIComponent(actionId), tripId);
}

export function getOfflineRecalculations(userId: string): Array<{ key: string; tripId: string }> {
  const entries: Array<{ key: string; tripId: string }> = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(prefix(userId))) continue;
    const tripId = localStorage.getItem(key);
    if (tripId) entries.push({ key, tripId });
  }
  return entries;
}

export function removeOfflineRecalculation(userId: string, key: string) {
  if (key.startsWith(prefix(userId))) localStorage.removeItem(key);
}

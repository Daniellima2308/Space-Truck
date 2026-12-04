// Cada recálculo possui uma chave própria para não sobrescrever outras pendências.
const prefix = (userId: string) => "copiloto-offline-recalc:v2:" + encodeURIComponent(userId) + ":";

export interface OfflineRecalculation {
  key: string;
  tripId: string;
  allowKmDecrease: boolean;
}

export function saveOfflineRecalculation(
  userId: string,
  actionId: string,
  tripId: string,
  allowKmDecrease = false,
) {
  const value = allowKmDecrease ? JSON.stringify({ tripId, allowKmDecrease }) : tripId;
  localStorage.setItem(prefix(userId) + encodeURIComponent(actionId), value);
}

export function getOfflineRecalculations(userId: string): OfflineRecalculation[] {
  const entries: OfflineRecalculation[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(prefix(userId))) continue;
    const storedValue = localStorage.getItem(key);
    if (!storedValue) continue;

    let tripId = storedValue;
    let allowKmDecrease = false;
    try {
      const parsed: unknown = JSON.parse(storedValue);
      if (
        parsed &&
        typeof parsed === "object" &&
        "tripId" in parsed &&
        typeof parsed.tripId === "string"
      ) {
        tripId = parsed.tripId;
        allowKmDecrease =
          "allowKmDecrease" in parsed && parsed.allowKmDecrease === true;
      }
    } catch {
      // Valores legados armazenam diretamente o ID da viagem.
    }

    if (tripId) entries.push({ key, tripId, allowKmDecrease });
  }
  return entries;
}

export function removeOfflineRecalculation(userId: string, key: string) {
  if (key.startsWith(prefix(userId))) localStorage.removeItem(key);
}

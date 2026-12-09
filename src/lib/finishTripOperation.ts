const STORAGE_PREFIX = "space-truck:finish-trip-operation:v1:";

export interface FinishTripOperationSnapshot {
  finishedAt: string;
  finalTripDistance: number;
  tripRevision: number;
  vehicleRevision: number;
  vehicleKm: number;
  tripDistance: number;
  startKm: number | null;
  maxKm: number;
  arrivalKm: number | null;
  activeFreightId: string | null;
  plannedFreightIds: string[];
}

interface StoredOperation {
  operationId: string;
  fingerprint: string;
}

function storageKey(userId: string, tripId: string): string {
  return `${STORAGE_PREFIX}${encodeURIComponent(userId)}:${encodeURIComponent(tripId)}`;
}

function fingerprint(snapshot: FinishTripOperationSnapshot): string {
  return JSON.stringify({
    finishedAt: snapshot.finishedAt,
    finalTripDistance: snapshot.finalTripDistance,
    tripRevision: snapshot.tripRevision,
    vehicleRevision: snapshot.vehicleRevision,
    vehicleKm: snapshot.vehicleKm,
    tripDistance: snapshot.tripDistance,
    startKm: snapshot.startKm,
    maxKm: snapshot.maxKm,
    arrivalKm: snapshot.arrivalKm,
    activeFreightId: snapshot.activeFreightId,
    plannedFreightIds: [...snapshot.plannedFreightIds].sort((a, b) => a.localeCompare(b, "en")),
  });
}

function createOperationId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, "0"));
  return [
    hex.slice(0, 4).join(""),
    hex.slice(4, 6).join(""),
    hex.slice(6, 8).join(""),
    hex.slice(8, 10).join(""),
    hex.slice(10, 16).join(""),
  ].join("-");
}

/**
 * Persists one idempotency key per user/trip until the RPC confirms success.
 * A changed payload cannot silently reuse a key from an unresolved attempt.
 */
export function getFinishTripOperationId(
  userId: string,
  tripId: string,
  snapshot: FinishTripOperationSnapshot,
): string {
  if (!userId || !tripId) throw new Error("Não foi possível identificar a viagem.");

  const key = storageKey(userId, tripId);
  const nextFingerprint = fingerprint(snapshot);

  let raw: string | null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    throw new Error("Não foi possível preservar a tentativa de encerramento neste dispositivo.");
  }

  if (raw !== null) {
    let stored: StoredOperation;
    try {
      stored = JSON.parse(raw) as StoredOperation;
    } catch {
      throw new Error("Existe uma tentativa de encerramento ilegível. Não limpe os dados do aplicativo; procure suporte.");
    }

    if (
      typeof stored.operationId !== "string" ||
      typeof stored.fingerprint !== "string"
    ) {
      throw new Error("Existe uma tentativa de encerramento inválida. Não limpe os dados do aplicativo; procure suporte.");
    }

    if (stored.fingerprint !== nextFingerprint) {
      throw new Error("Há uma tentativa de encerramento pendente com dados diferentes. Atualize a viagem antes de tentar novamente.");
    }

    return stored.operationId;
  }

  const operationId = createOperationId();
  try {
    localStorage.setItem(key, JSON.stringify({
      operationId,
      fingerprint: nextFingerprint,
    } satisfies StoredOperation));
  } catch {
    throw new Error("Não foi possível preservar a tentativa de encerramento neste dispositivo.");
  }
  return operationId;
}

/** Clears only the exact operation that the server confirmed. */
export function clearFinishTripOperationId(
  userId: string,
  tripId: string,
  operationId: string,
): void {
  const key = storageKey(userId, tripId);
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return;
    const stored = JSON.parse(raw) as StoredOperation;
    if (stored.operationId === operationId) localStorage.removeItem(key);
  } catch {
    // Keep unreadable state for support/recovery; never overwrite it silently.
  }
}

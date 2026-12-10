import { OFFLINE_QUEUE_ENQUEUED_EVENT, OFFLINE_QUEUE_KEY, scopedOfflineKey } from "./offlineStorageKeys";
import { parseOfflineQueue } from "./offlineStorageStatus";
import { runOfflineQueueWriteExclusive } from "./offlineQueueWriteLock";
import { isExpenseChange, PendingExpenseChangeError } from "./pendingExpenseChanges";

// As chaves legadas são preservadas: não é possível identificar seu proprietário.
// Apenas os dados v2 vinculados à conta são carregados ou sincronizados.
const CACHE_KEY = "copiloto-data-cache:v2:";

type Owner = string | null | undefined;

function requireKey(prefix: string, userId: Owner): string {
  const key = scopedOfflineKey(prefix, userId);
  if (!key) throw new Error("Usuário não autenticado. Faça login novamente.");
  return key;
}

export interface OfflineAction {
  id: string;
  type: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any;
  createdAt: string;
}

export function getOfflineQueue(userId: Owner): OfflineAction[] {
  const key = scopedOfflineKey(OFFLINE_QUEUE_KEY, userId);
  if (!key) return [];
  try {
    return parseOfflineQueue(localStorage.getItem(key));
  } catch {
    return [];
  }
}

export async function addToOfflineQueue(
  action: Omit<OfflineAction, "id" | "createdAt">,
  userId: Owner,
): Promise<void> {
  const key = requireKey(OFFLINE_QUEUE_KEY, userId);
  await runOfflineQueueWriteExclusive(key, () => {
    // Não sobrescrever uma fila corrompida com uma lista vazia.
    const queue = parseOfflineQueue(localStorage.getItem(key));
    // Refuse a second edit/delete of the same expense while the first is queued.
    // The check and append share the existing cross-tab write lock.
    if (isExpenseChange(action.type) && typeof action.payload.id === "string" &&
        queue.some(entry => (isExpenseChange(entry.type) || entry.type === "addExpense") && entry.payload.id === action.payload.id)) {
      throw new PendingExpenseChangeError();
    }
    const id = crypto.randomUUID();
    const needsRecordId = ["addFreight", "addExpense", "addPersonalExpense"].includes(action.type);
    queue.push({
      ...action,
      payload: needsRecordId && !action.payload.id
        ? { ...action.payload, id }
        : action.payload,
      id,
      createdAt: new Date().toISOString(),
    });
    localStorage.setItem(key, JSON.stringify(queue));
  });
  window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_ENQUEUED_EVENT, { detail: userId }));
}

// Atribui e persiste o ID antes do primeiro envio de uma inclusão v2 antiga.
export async function ensureOfflineRecordId(action: OfflineAction, userId: string): Promise<string> {
  if (typeof action.payload.id === "string" && action.payload.id) return action.payload.id;
  const key = requireKey(OFFLINE_QUEUE_KEY, userId);
  let recordId = "";
  await runOfflineQueueWriteExclusive(key, () => {
    const queue = parseOfflineQueue(localStorage.getItem(key));
    const stored = queue.find((entry) => entry.id === action.id);
    if (!stored) throw new Error("Inclusão offline não encontrada na fila.");
    const existing: unknown = stored.payload.id;
    if (existing !== undefined && (typeof existing !== "string" || existing.length === 0)) {
      throw new Error("Identificador offline inválido. Recuperação necessária.");
    }
    recordId = existing === undefined ? crypto.randomUUID() : existing;
    stored.payload = { ...stored.payload, id: recordId };
    localStorage.setItem(key, JSON.stringify(queue));
  });
  return recordId;
}

// Uma tentativa repetida deve promover o mesmo frete, nunca o próximo da lista.
export async function ensureOfflinePromotionTarget(
  action: OfflineAction, userId: string, proposedTarget: string | null,
): Promise<string | null> {
  const key = requireKey(OFFLINE_QUEUE_KEY, userId);
  let target: string | null = null;
  await runOfflineQueueWriteExclusive(key, () => {
    const queue = parseOfflineQueue(localStorage.getItem(key));
    const stored = queue.find((entry) => entry.id === action.id);
    if (!stored) throw new Error("Conclusão offline não encontrada na fila.");
    const existing = stored.payload.promotionTargetId;
    if (existing !== undefined && existing !== null && typeof existing !== "string") {
      throw new Error("Destino da promoção offline inválido.");
    }
    target = existing === undefined ? proposedTarget : existing;
    if (existing === undefined) {
      stored.payload = { ...stored.payload, promotionTargetId: target };
      localStorage.setItem(key, JSON.stringify(queue));
    }
  });
  return target;
}

export async function clearOfflineQueue(userId: Owner): Promise<void> {
  const key = requireKey(OFFLINE_QUEUE_KEY, userId);
  await runOfflineQueueWriteExclusive(key, () => localStorage.removeItem(key));
}

export async function removeFromQueue(id: string, userId: Owner): Promise<void> {
  const key = requireKey(OFFLINE_QUEUE_KEY, userId);
  await runOfflineQueueWriteExclusive(key, () => {
    const raw = localStorage.getItem(key);
    if (raw === null) return;
    const queue = parseOfflineQueue(raw);
    localStorage.setItem(key, JSON.stringify(queue.filter(action => action.id !== id)));
  });
}

export function isOnline(): boolean {
  return navigator.onLine;
}

export function getCachedData<T>(userId: Owner): T | null {
  const key = scopedOfflineKey(CACHE_KEY, userId);
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setCachedData<T>(data: T, userId: Owner): void {
  localStorage.setItem(requireKey(CACHE_KEY, userId), JSON.stringify(data));
}

import { OFFLINE_QUEUE_ENQUEUED_EVENT, OFFLINE_QUEUE_KEY, scopedOfflineKey } from "./offlineStorageKeys";
import { parseOfflineQueue } from "./offlineStorageStatus";
import { runOfflineQueueWriteExclusive } from "./offlineQueueWriteLock";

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
    queue.push({
      ...action,
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      createdAt: new Date().toISOString(),
    });
    localStorage.setItem(key, JSON.stringify(queue));
  });
  window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_ENQUEUED_EVENT, { detail: userId }));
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

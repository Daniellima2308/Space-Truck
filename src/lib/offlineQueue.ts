// As chaves legadas são preservadas: não é possível identificar seu proprietário.
// Apenas os dados v2 vinculados à conta são carregados ou sincronizados.
const QUEUE_KEY = "copiloto-offline-queue:v2:";
const CACHE_KEY = "copiloto-data-cache:v2:";

type Owner = string | null | undefined;

function scopedKey(prefix: string, userId: Owner): string | null {
  return userId ? prefix + encodeURIComponent(userId) : null;
}

function requireKey(prefix: string, userId: Owner): string {
  const key = scopedKey(prefix, userId);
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
  const key = scopedKey(QUEUE_KEY, userId);
  if (!key) return [];
  try {
    const raw = localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addToOfflineQueue(
  action: Omit<OfflineAction, "id" | "createdAt">,
  userId: Owner,
): void {
  const key = requireKey(QUEUE_KEY, userId);
  // Não sobrescrever uma fila corrompida com uma lista vazia.
  const raw = localStorage.getItem(key);
  const queue: OfflineAction[] = raw ? JSON.parse(raw) : [];
  if (!Array.isArray(queue)) throw new Error("Fila offline inválida.");
  queue.push({
    ...action,
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    createdAt: new Date().toISOString(),
  });
  localStorage.setItem(key, JSON.stringify(queue));
}

export function clearOfflineQueue(userId: Owner): void {
  localStorage.removeItem(requireKey(QUEUE_KEY, userId));
}

export function removeFromQueue(id: string, userId: Owner): void {
  const key = requireKey(QUEUE_KEY, userId);
  const raw = localStorage.getItem(key);
  if (!raw) return;
  const queue: OfflineAction[] = JSON.parse(raw);
  if (!Array.isArray(queue)) throw new Error("Fila offline inválida.");
  localStorage.setItem(key, JSON.stringify(queue.filter(action => action.id !== id)));
}

export function isOnline(): boolean {
  return navigator.onLine;
}

export function getCachedData<T>(userId: Owner): T | null {
  const key = scopedKey(CACHE_KEY, userId);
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

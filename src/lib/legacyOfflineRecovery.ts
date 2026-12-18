import { supabase } from "@/integrations/supabase/client";
import { isUuid } from "./freightCompletionRpc";
import type { OfflineAction } from "./offlineQueue";
import { runOfflineQueueWriteExclusive } from "./offlineQueueWriteLock";
import { LEGACY_OFFLINE_QUEUE_KEY, OFFLINE_QUEUE_ENQUEUED_EVENT, OFFLINE_QUEUE_KEY, scopedOfflineKey } from "./offlineStorageKeys";
import { parseOfflineQueue } from "./offlineStorageStatus";

/**
 * Fatia 5 da #245: recuperação assistida da fila legada sem proprietário.
 *
 * Regras inegociáveis:
 * - nada é atribuído automaticamente à conta conectada;
 * - o conteúdo da fila legada nunca é exibido (só contagens);
 * - uma operação só é adotada depois de (a) a pessoa confirmar que a
 *   conta conectada é a conta original do aparelho e (b) todas as
 *   referências UUID da operação existirem nessa conta no servidor
 *   (consulta com user_id da sessão, sob RLS);
 * - operação sem referência comprovável, com ID inválido ou tipo
 *   desconhecido permanece preservada na fila legada, sem descarte.
 */

export type LegacyReferenceTable =
  | "trips"
  | "freights"
  | "vehicles"
  | "expenses"
  | "personal_expenses"
  | "fuelings";

export interface LegacyReference {
  table: LegacyReferenceTable;
  id: string;
}

export interface LegacyRecoveryItem {
  fingerprint: string;
  type: string;
  references: LegacyReference[];
  /** Motivo de preservação quando a operação não pode ser comprovada. */
  blockedReason: string | null;
}

export interface LegacyRecoveryInventory {
  total: number;
  unreadable: boolean;
  items: LegacyRecoveryItem[];
}

type RecoveredAction = OfflineAction & { recoveryFingerprint?: string };

const KNOWN_TYPES = new Set([
  "addExpense", "updateExpense", "deleteExpense",
  "addPersonalExpense", "updatePersonalExpense", "deletePersonalExpense",
  "addFueling", "updateFueling", "deleteFueling",
  "addFreight", "updateFreight", "deleteFreight",
  "startFreight", "completeFreight", "finishTrip", "recalculateVehicle",
]);

function reference(
  refs: LegacyReference[],
  table: LegacyReferenceTable,
  value: unknown,
): boolean {
  if (value === undefined || value === null) return true;
  if (!isUuid(value)) return false;
  refs.push({ table, id: value });
  return true;
}

/**
 * Referências que provam propriedade. IDs de registros que a própria
 * operação criaria (payload.id de inclusão) NÃO provam nada e ficam de
 * fora; o que prova é a viagem/veículo/registro já existente no servidor.
 */
export function legacyActionReferences(action: OfflineAction): LegacyReference[] | null {
  const payload = action.payload ?? {};
  const refs: LegacyReference[] = [];
  const ok = (...checks: boolean[]) => checks.every(Boolean);
  switch (action.type) {
    case "addExpense":
    case "addPersonalExpense":
    case "addFueling":
    case "updateFueling":
    case "deleteFueling":
      return ok(reference(refs, "trips", payload.trip_id)) ? refs : null;
    case "updateExpense":
    case "deleteExpense":
      return ok(reference(refs, "expenses", payload.id)) ? refs : null;
    case "updatePersonalExpense":
    case "deletePersonalExpense":
      return ok(reference(refs, "personal_expenses", payload.id)) ? refs : null;
    case "addFreight":
      return ok(reference(refs, "trips", payload.trip_id)) ? refs : null;
    case "updateFreight":
    case "startFreight":
      return ok(reference(refs, "freights", payload.freightId)) ? refs : null;
    case "deleteFreight":
      return ok(
        reference(refs, "trips", payload.tripId),
        reference(refs, "freights", payload.id),
      ) ? refs : null;
    case "completeFreight":
      return ok(
        reference(refs, "trips", payload.tripId),
        reference(refs, "freights", payload.freightId),
        reference(refs, "freights", payload.promotionTargetId),
      ) ? refs : null;
    case "finishTrip":
      return ok(
        reference(refs, "trips", payload.tripId),
        reference(refs, "vehicles", payload.vehicleId),
        reference(refs, "freights", payload.activeFreightId),
      ) ? refs : null;
    case "recalculateVehicle":
      return ok(
        reference(refs, "vehicles", payload.vehicleId),
        reference(refs, "trips", payload.tripId),
      ) ? refs : null;
    default:
      return null;
  }
}

export function legacyActionFingerprint(action: OfflineAction): string {
  const raw = `${action.id}|${action.type}|${action.createdAt}`;
  let hash = 5381;
  for (let index = 0; index < raw.length; index += 1) {
    hash = ((hash << 5) + hash + raw.charCodeAt(index)) >>> 0;
  }
  return `legado-${hash.toString(36)}-${raw.length}`;
}

function classify(action: OfflineAction): LegacyRecoveryItem {
  const fingerprint = legacyActionFingerprint(action);
  if (!KNOWN_TYPES.has(action.type)) {
    return { fingerprint, type: action.type, references: [], blockedReason: "tipo desconhecido" };
  }
  const references = legacyActionReferences(action);
  if (references === null) {
    return { fingerprint, type: action.type, references: [], blockedReason: "identificador inválido" };
  }
  if (references.length === 0) {
    return { fingerprint, type: action.type, references, blockedReason: "sem referência comprovável" };
  }
  return { fingerprint, type: action.type, references, blockedReason: null };
}

/** Inventário sem conteúdo: só contagens, tipos e referências. */
export function readLegacyRecoveryInventory(): LegacyRecoveryInventory {
  const raw = localStorage.getItem(LEGACY_OFFLINE_QUEUE_KEY);
  if (raw === null) return { total: 0, unreadable: false, items: [] };
  try {
    const queue = parseOfflineQueue(raw);
    return { total: queue.length, unreadable: false, items: queue.map(classify) };
  } catch {
    return { total: 0, unreadable: true, items: [] };
  }
}

/**
 * Confirma no servidor, sob RLS e com o user_id da sessão, quais
 * referências pertencem à conta conectada. Referência de outra conta
 * simplesmente não volta — nunca é atribuída.
 */
export async function verifyLegacyReferences(
  userId: string,
  items: LegacyRecoveryItem[],
): Promise<Set<string>> {
  const verified = new Set<string>();
  const byTable = new Map<LegacyReferenceTable, Set<string>>();
  for (const item of items) {
    for (const ref of item.references) {
      const ids = byTable.get(ref.table) ?? new Set<string>();
      ids.add(ref.id);
      byTable.set(ref.table, ids);
    }
  }
  for (const [table, ids] of byTable) {
    const allIds = [...ids];
    // Lotes pequenos: fila legada grande não estoura URL/parâmetros.
    for (let start = 0; start < allIds.length; start += 100) {
      const { data, error } = await supabase
        .from(table)
        .select("id")
        .eq("user_id", userId)
        .in("id", allIds.slice(start, start + 100));
      if (error) throw new Error("Não foi possível conferir os registros no servidor.");
      for (const row of data ?? []) verified.add(`${table}:${row.id}`);
    }
  }
  return verified;
}

export interface LegacyAdoptionResult {
  adopted: number;
  preserved: number;
}

/**
 * Adoção assistida: move para a fila da conta somente operações cujas
 * referências foram todas comprovadas. Exige confirmação explícita de
 * que a conta conectada é a original. A fila da conta é gravada antes
 * de remover da legada; a impressão digital evita duplicar se o app
 * fechar entre as duas gravações e a recuperação for repetida.
 */
export async function adoptVerifiedLegacyActions(
  userId: string,
  verified: Set<string>,
  confirmedOriginalAccount: boolean,
): Promise<LegacyAdoptionResult> {
  if (!confirmedOriginalAccount) {
    throw new Error("Recuperação cancelada: conta original não confirmada.");
  }
  const accountKey = scopedOfflineKey(OFFLINE_QUEUE_KEY, userId);
  if (!accountKey) throw new Error("Usuário não autenticado. Faça login novamente.");

  let result: LegacyAdoptionResult = { adopted: 0, preserved: 0 };
  await runOfflineQueueWriteExclusive(accountKey, () => {
    const legacyQueue = parseOfflineQueue(localStorage.getItem(LEGACY_OFFLINE_QUEUE_KEY));
    const accountQueue = parseOfflineQueue(localStorage.getItem(accountKey)) as RecoveredAction[];
    const alreadyRecovered = new Set(
      accountQueue.map((entry) => entry.recoveryFingerprint).filter(Boolean),
    );
    const remaining: OfflineAction[] = [];
    let adopted = 0;
    // Conflito com pendência mais recente da conta: adotar a edição
    // antiga depois inverteria a ordem e sobrescreveria o valor novo.
    // Ação ambígua fica preservada para conciliação, nunca entra cega.
    const pendingReferences = new Set<string>();
    for (const pending of accountQueue) {
      if (pending.type.startsWith("add")) continue;
      for (const ref of legacyActionReferences(pending) ?? []) {
        pendingReferences.add(`${ref.table}:${ref.id}`);
      }
    }
    for (const action of legacyQueue) {
      const item = classify(action);
      const proven = item.blockedReason === null &&
        item.references.every((ref) => verified.has(`${ref.table}:${ref.id}`)) &&
        (action.type.startsWith("add") ||
          item.references.every((ref) => !pendingReferences.has(`${ref.table}:${ref.id}`)));
      if (!proven) {
        remaining.push(action);
        continue;
      }
      adopted += 1;
      if (alreadyRecovered.has(item.fingerprint)) continue;
      accountQueue.push({
        ...action,
        // ID de operação precisa ser UUID para as RPCs transacionais;
        // o ID legado sem UUID ganha um novo, estável a partir daqui.
        id: isUuid(action.id) ? action.id : crypto.randomUUID(),
        recoveryFingerprint: item.fingerprint,
      });
    }
    localStorage.setItem(accountKey, JSON.stringify(accountQueue));
    if (remaining.length === 0) {
      localStorage.removeItem(LEGACY_OFFLINE_QUEUE_KEY);
    } else {
      localStorage.setItem(LEGACY_OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
    }
    result = { adopted, preserved: remaining.length };
  });
  if (result.adopted > 0) {
    window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_ENQUEUED_EVENT, { detail: userId }));
  }
  return result;
}

import { supabase } from "@/integrations/supabase/client";

/**
 * Fatia 1 da #245: conclusão de frete + promoção do próximo trecho numa
 * transação só no servidor (RPC complete_and_promote_freight), com recibo
 * idempotente por operation_id. Substitui as gravações soltas do cliente,
 * que podiam deixar dois trechos em andamento ou concluir sem promover
 * quando a resposta se perdia ou outro dispositivo agia junto.
 */
export interface CompleteFreightRpcResult {
  promotedFreightId: string | null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

const OPERATION_STORAGE_PREFIX = "space-truck:complete-freight-operation:v1:";

function operationStorageKey(
  userId: string,
  tripId: string,
  freightId: string,
  promoteNext: boolean,
): string {
  return `${OPERATION_STORAGE_PREFIX}${encodeURIComponent(userId)}:${encodeURIComponent(tripId)}:${encodeURIComponent(freightId)}:${promoteNext ? "promote" : "only"}`;
}

/**
 * Chave idempotente estável da tentativa online: se a resposta se perder,
 * repetir a ação reutiliza a mesma chave e o servidor devolve o recibo,
 * em vez de tentar promover outro trecho. Limpa ao confirmar o resultado.
 */
export function getCompleteFreightOperationId(
  userId: string,
  tripId: string,
  freightId: string,
  promoteNext: boolean,
): string {
  const key = operationStorageKey(userId, tripId, freightId, promoteNext);
  try {
    const stored = localStorage.getItem(key);
    if (isUuid(stored)) return stored;
    const operationId = crypto.randomUUID();
    localStorage.setItem(key, operationId);
    return operationId;
  } catch {
    return crypto.randomUUID();
  }
}

export function clearCompleteFreightOperationId(
  userId: string,
  tripId: string,
  freightId: string,
  promoteNext: boolean,
): void {
  try {
    localStorage.removeItem(
      operationStorageKey(userId, tripId, freightId, promoteNext),
    );
  } catch {
    // Sem armazenamento, a próxima tentativa gera chave nova; o estado
    // 'completed' na RPC ainda impede regressão.
  }
}

/**
 * A RPC só existe depois da migration aplicada em produção. Enquanto ela
 * não está lá, o cliente cai para o caminho antigo em vez de quebrar a
 * conclusão de frete. Qualquer outro erro é conflito/falha real e sobe.
 */
export function isRpcUnavailable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  const message = String((error as { message?: unknown }).message ?? "");
  return (
    code === "PGRST202" ||
    code === "42883" ||
    message.includes("complete_and_promote_freight")
  );
}

export async function completeFreightViaRpc(params: {
  operationId: string;
  tripId: string;
  freightId: string;
  promoteNext: boolean;
  promotionTargetId?: string | null;
}): Promise<CompleteFreightRpcResult> {
  const { data, error } = await supabase.rpc("complete_and_promote_freight", {
    p_operation_id: params.operationId,
    p_trip_id: params.tripId,
    p_freight_id: params.freightId,
    p_promote_next: params.promoteNext,
    p_promotion_target_id: params.promotionTargetId ?? null,
  });

  if (error) throw error;
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    (data as { status?: unknown }).status !== "applied"
  ) {
    throw new Error("A conclusão do frete não foi confirmada pelo servidor.");
  }

  const promoted = (data as { promoted_freight_id?: unknown })
    .promoted_freight_id;
  return { promotedFreightId: typeof promoted === "string" ? promoted : null };
}

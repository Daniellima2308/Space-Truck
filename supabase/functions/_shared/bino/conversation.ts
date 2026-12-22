// Conversa canônica do Bino (app + WhatsApp), propostas pendentes,
// anexos de comprovante e medição de uso persistente.
//
// Fronteira de segurança: este módulo só deve ser chamado com um cliente
// service_role e com o user_id já validado pela Edge Function (JWT do
// aplicativo ou vínculo confirmado do WhatsApp). Nenhuma função aqui
// aceita user_id vindo de texto livre ou da saída do modelo — quem chama
// passa a identidade validada e o conteúdo separado.
//
// Áudio bruto nunca é armazenado: anexo é somente imagem de comprovante,
// em bucket privado, temporário até a proposta resolver ou vinculado ao
// lançamento confirmado.

export type BinoChannel = "app" | "whatsapp";
export type BinoMessageRole = "user" | "bino" | "system";
export type BinoMessageKind = "text" | "audio_transcript" | "image" | "tool";
export type BinoMediaKind = "text" | "audio" | "image";

// Teto diário de uso justo e contra abuso, compartilhado entre aplicativo
// e WhatsApp. Sem franquia mensal de respostas: dentro da janela de 24
// horas iniciada pelo motorista, a resposta não tem custo pago da Meta;
// o custo variável acompanhado é o da inteligência artificial.
export const BINO_DAILY_TURN_LIMIT = 40;
export const BINO_DAILY_AUDIO_LIMIT = 8;
export const BINO_DAILY_IMAGE_LIMIT = 5;

// Validade curta da proposta pendente e do anexo temporário.
export const BINO_PENDING_TTL_MINUTES = 30;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertValidatedUserId(userId: string): string {
  if (!UUID_PATTERN.test(userId)) {
    throw new Error("user_id validado é obrigatório");
  }
  return userId;
}

// Cliente mínimo compatível com o supabase-js usado nas Edge Functions.
// A interface estreita permite testar sem rede e impede a camada de
// serviço de crescer para consultas fora do escopo.
export interface BinoDbResult<T> {
  data: T | null;
  error: { message: string } | null;
}

export interface BinoDbQuery<T> extends PromiseLike<BinoDbResult<T>> {
  select(columns?: string): BinoDbQuery<T>;
  insert(values: Record<string, unknown>): BinoDbQuery<T>;
  update(values: Record<string, unknown>): BinoDbQuery<T>;
  eq(column: string, value: unknown): BinoDbQuery<T>;
  order(column: string, options: { ascending: boolean }): BinoDbQuery<T>;
  limit(count: number): BinoDbQuery<T>;
  maybeSingle(): PromiseLike<BinoDbResult<T>>;
  single(): PromiseLike<BinoDbResult<T>>;
}

export interface BinoDb {
  from(table: string): BinoDbQuery<unknown>;
  rpc(
    name: string,
    params: Record<string, unknown>,
  ): PromiseLike<BinoDbResult<unknown>>;
  storage: {
    from(bucket: string): {
      remove(paths: string[]): PromiseLike<BinoDbResult<unknown>>;
    };
  };
}

function unwrap<T>(result: BinoDbResult<unknown>, context: string): T {
  if (result.error) {
    throw new Error(`${context}: ${result.error.message}`);
  }
  return result.data as T;
}

export interface BinoConversation {
  id: string;
  user_id: string;
  title: string | null;
  origin_channel: BinoChannel;
  status: "active" | "archived";
  summary: string | null;
  last_message_at: string;
  created_at: string;
  updated_at: string;
}

export interface BinoMessage {
  id: string;
  conversation_id: string;
  user_id: string;
  channel: BinoChannel;
  role: BinoMessageRole;
  kind: BinoMessageKind;
  content: string;
  attachment_id: string | null;
  created_at: string;
}

export interface BinoPendingAction {
  id: string;
  user_id: string;
  conversation_id: string;
  channel: BinoChannel;
  action_type: string;
  payload: Record<string, unknown>;
  status: "pending" | "confirmed" | "cancelled" | "expired";
  idempotency_key: string;
  attachment_id: string | null;
  expires_at: string;
  created_at: string;
}

export interface BinoAttachment {
  id: string;
  user_id: string;
  conversation_id: string | null;
  storage_bucket: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  status: "temporary" | "linked" | "expired" | "deleted";
  linked_table: string | null;
  linked_id: string | null;
  expires_at: string | null;
  created_at: string;
}

export async function getActiveConversation(
  db: BinoDb,
  userId: string,
): Promise<BinoConversation | null> {
  assertValidatedUserId(userId);
  const result = await db
    .from("bino_conversations")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "active")
    .order("last_message_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return unwrap<BinoConversation | null>(result, "ler conversa ativa");
}

export async function createConversation(
  db: BinoDb,
  userId: string,
  channel: BinoChannel,
  title?: string,
): Promise<BinoConversation> {
  assertValidatedUserId(userId);
  const result = await db
    .from("bino_conversations")
    .insert({
      user_id: userId,
      origin_channel: channel,
      title: title?.slice(0, 160) ?? null,
    })
    .select("*")
    .single();
  return unwrap<BinoConversation>(result, "criar conversa");
}

export async function getOrCreateActiveConversation(
  db: BinoDb,
  userId: string,
  channel: BinoChannel,
): Promise<BinoConversation> {
  const existing = await getActiveConversation(db, userId);
  if (existing) return existing;
  return createConversation(db, userId, channel);
}

export async function listRecentMessages(
  db: BinoDb,
  userId: string,
  conversationId: string,
  limit = 12,
): Promise<BinoMessage[]> {
  assertValidatedUserId(userId);
  const result = await db
    .from("bino_messages")
    .select("*")
    .eq("user_id", userId)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 50));
  const rows = unwrap<BinoMessage[] | null>(result, "ler mensagens") ?? [];
  return [...rows].reverse();
}

export interface AppendMessageInput {
  conversationId: string;
  channel: BinoChannel;
  role: BinoMessageRole;
  kind?: BinoMessageKind;
  content: string;
  attachmentId?: string | null;
  metadata?: Record<string, unknown>;
}

export async function appendMessage(
  db: BinoDb,
  userId: string,
  input: AppendMessageInput,
): Promise<BinoMessage> {
  assertValidatedUserId(userId);
  const content = input.content.trim().slice(0, 8000);
  if (!content) throw new Error("mensagem vazia não entra na conversa");
  const result = await db
    .from("bino_messages")
    .insert({
      conversation_id: input.conversationId,
      user_id: userId,
      channel: input.channel,
      role: input.role,
      kind: input.kind ?? "text",
      content,
      attachment_id: input.attachmentId ?? null,
      metadata: input.metadata ?? {},
    })
    .select("*")
    .single();
  const message = unwrap<BinoMessage>(result, "gravar mensagem");
  const touched = await db
    .from("bino_conversations")
    .update({ last_message_at: message.created_at, updated_at: message.created_at })
    .eq("id", input.conversationId)
    .eq("user_id", userId)
    .select("id");
  unwrap(touched, "atualizar conversa");
  return message;
}

export interface CreatePendingActionInput {
  conversationId: string;
  channel: BinoChannel;
  actionType: string;
  payload: Record<string, unknown>;
  idempotencyKey: string;
  attachmentId?: string | null;
  ttlMinutes?: number;
  now?: Date;
}

export async function createPendingAction(
  db: BinoDb,
  userId: string,
  input: CreatePendingActionInput,
): Promise<BinoPendingAction> {
  assertValidatedUserId(userId);
  const now = input.now ?? new Date();
  const ttl = input.ttlMinutes ?? BINO_PENDING_TTL_MINUTES;
  const expiresAt = new Date(now.getTime() + ttl * 60_000).toISOString();
  const result = await db
    .from("bino_pending_actions")
    .insert({
      user_id: userId,
      conversation_id: input.conversationId,
      channel: input.channel,
      action_type: input.actionType,
      payload: input.payload,
      idempotency_key: input.idempotencyKey,
      attachment_id: input.attachmentId ?? null,
      expires_at: expiresAt,
    })
    .select("*")
    .single();
  return unwrap<BinoPendingAction>(result, "criar proposta pendente");
}

export async function getPendingAction(
  db: BinoDb,
  userId: string,
  conversationId: string,
): Promise<BinoPendingAction | null> {
  assertValidatedUserId(userId);
  const result = await db
    .from("bino_pending_actions")
    .select("*")
    .eq("user_id", userId)
    .eq("conversation_id", conversationId)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return unwrap<BinoPendingAction | null>(result, "ler proposta pendente");
}

export async function resolvePendingAction(
  db: BinoDb,
  userId: string,
  actionId: string,
  status: "confirmed" | "cancelled" | "expired",
  resultPayload?: Record<string, unknown>,
  now = new Date(),
): Promise<void> {
  assertValidatedUserId(userId);
  const result = await db
    .from("bino_pending_actions")
    .update({
      status,
      result: resultPayload ?? null,
      resolved_at: now.toISOString(),
      updated_at: now.toISOString(),
    })
    .eq("id", actionId)
    .eq("user_id", userId)
    .eq("status", "pending")
    .select("id");
  unwrap(result, "resolver proposta pendente");
}

export interface RegisterAttachmentInput {
  conversationId?: string | null;
  storagePath: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  sizeBytes: number;
  sha256?: string | null;
  ttlMinutes?: number;
  now?: Date;
}

export async function registerTemporaryAttachment(
  db: BinoDb,
  userId: string,
  input: RegisterAttachmentInput,
): Promise<BinoAttachment> {
  assertValidatedUserId(userId);
  if (!input.storagePath.startsWith(`${userId}/`)) {
    throw new Error("anexo fora da pasta privada do usuário");
  }
  const now = input.now ?? new Date();
  const ttl = input.ttlMinutes ?? BINO_PENDING_TTL_MINUTES;
  const result = await db
    .from("bino_attachments")
    .insert({
      user_id: userId,
      conversation_id: input.conversationId ?? null,
      kind: "receipt_image",
      storage_bucket: "receipts",
      storage_path: input.storagePath,
      mime_type: input.mimeType,
      size_bytes: input.sizeBytes,
      sha256: input.sha256 ?? null,
      status: "temporary",
      expires_at: new Date(now.getTime() + ttl * 60_000).toISOString(),
    })
    .select("*")
    .single();
  return unwrap<BinoAttachment>(result, "registrar anexo temporário");
}

export async function linkAttachment(
  db: BinoDb,
  userId: string,
  attachmentId: string,
  linkedTable: "expenses" | "fuelings" | "freights",
  linkedId: string,
  now = new Date(),
): Promise<void> {
  assertValidatedUserId(userId);
  const result = await db
    .from("bino_attachments")
    .update({
      status: "linked",
      linked_table: linkedTable,
      linked_id: linkedId,
      expires_at: null,
      updated_at: now.toISOString(),
    })
    .eq("id", attachmentId)
    .eq("user_id", userId)
    .select("id");
  unwrap(result, "vincular anexo ao lançamento");
}

// Expira propostas e anexos temporários vencidos e apaga os objetos do
// bucket privado. Devolve quantos objetos foram removidos.
export async function expireStale(db: BinoDb): Promise<number> {
  const result = await db.rpc("bino_expire_stale", {});
  const rows =
    unwrap<Array<{ storage_bucket: string; storage_path: string }> | null>(
      result,
      "expirar propostas e anexos",
    ) ?? [];
  const byBucket = new Map<string, string[]>();
  for (const row of rows) {
    const paths = byBucket.get(row.storage_bucket) ?? [];
    paths.push(row.storage_path);
    byBucket.set(row.storage_bucket, paths);
  }
  let removed = 0;
  for (const [bucket, paths] of byBucket) {
    const removal = await db.storage.from(bucket).remove(paths);
    unwrap(removal, "apagar anexo expirado do bucket privado");
    removed += paths.length;
  }
  return removed;
}

export interface AiTurnAllowance {
  allowed: boolean;
  aiTurns: number;
  audioTurns: number;
  imageTurns: number;
  usageDate: string;
}

export function parseAiTurnAllowance(data: unknown): AiTurnAllowance {
  const row = (Array.isArray(data) ? data[0] : data) as
    | Record<string, unknown>
    | undefined;
  if (!row) throw new Error("contador de uso não respondeu");
  return {
    allowed: row.allowed === true,
    aiTurns: Number(row.ai_turns ?? 0),
    audioTurns: Number(row.audio_turns ?? 0),
    imageTurns: Number(row.image_turns ?? 0),
    usageDate: String(row.usage_date ?? ""),
  };
}

export async function consumeAiTurn(
  db: BinoDb,
  userId: string,
  mediaKind: BinoMediaKind,
): Promise<AiTurnAllowance> {
  assertValidatedUserId(userId);
  const result = await db.rpc("bino_consume_ai_turn", {
    p_user_id: userId,
    p_media_kind: mediaKind,
    p_turn_limit: BINO_DAILY_TURN_LIMIT,
    p_audio_limit: BINO_DAILY_AUDIO_LIMIT,
    p_image_limit: BINO_DAILY_IMAGE_LIMIT,
  });
  return parseAiTurnAllowance(unwrap(result, "consumir turno de IA"));
}

export interface RecordAiUsageInput {
  channel: BinoChannel;
  mediaKind: BinoMediaKind;
  provider?: string | null;
  model?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostMicroUsd?: number;
}

export async function recordAiUsage(
  db: BinoDb,
  userId: string,
  input: RecordAiUsageInput,
): Promise<void> {
  assertValidatedUserId(userId);
  const result = await db.rpc("bino_record_usage", {
    p_user_id: userId,
    p_channel: input.channel,
    p_event_type: "ai_turn",
    p_media_kind: input.mediaKind,
    p_provider: input.provider ?? null,
    p_model: input.model ?? null,
    p_input_tokens: Math.max(0, Math.trunc(input.inputTokens ?? 0)),
    p_output_tokens: Math.max(0, Math.trunc(input.outputTokens ?? 0)),
    p_estimated_cost_micro_usd: Math.max(
      0,
      Math.trunc(input.estimatedCostMicroUsd ?? 0),
    ),
    p_whatsapp_window: null,
  });
  unwrap(result, "registrar uso de IA");
}

// Mensagem entregue no WhatsApp: dentro da janela gratuita de 24 horas ou
// modelo pago fora da janela. Nesta fase só a janela gratuita é usada; o
// registro separado mantém o custo real visível desde o primeiro dia.
export async function recordWhatsAppMessage(
  db: BinoDb,
  userId: string,
  window: "free_24h" | "template_outside",
): Promise<void> {
  assertValidatedUserId(userId);
  const result = await db.rpc("bino_record_usage", {
    p_user_id: userId,
    p_channel: "whatsapp",
    p_event_type: "whatsapp_message",
    p_media_kind: "none",
    p_provider: null,
    p_model: null,
    p_input_tokens: 0,
    p_output_tokens: 0,
    p_estimated_cost_micro_usd: 0,
    p_whatsapp_window: window,
  });
  unwrap(result, "registrar mensagem do WhatsApp");
}

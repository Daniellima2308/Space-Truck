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
// Subteto de busca web dentro do teto de 40 turnos (PR 4.2).
export const BINO_DAILY_WEB_SEARCH_LIMIT = 6;

// Validade curta da proposta pendente e do anexo temporário.
export const BINO_PENDING_TTL_MINUTES = 30;

// Lease do upload do comprovante: a linha nasce com validade bem à
// frente para um upload mais longo que o TTL da proposta não ser
// limpo pelo expireStale no meio do caminho (objeto órfão). Depois
// que o objeto sobe, a validade volta para a da proposta.
export const BINO_ATTACHMENT_UPLOAD_LEASE_MINUTES = 60;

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
  delete(): BinoDbQuery<T>;
  eq(column: string, value: unknown): BinoDbQuery<T>;
  filter(column: string, operator: string, value: unknown): BinoDbQuery<T>;
  gt(column: string, value: unknown): BinoDbQuery<T>;
  lte(column: string, value: unknown): BinoDbQuery<T>;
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
      upload(
        path: string,
        body: Uint8Array,
        options: { contentType: string; upsert: boolean },
      ): PromiseLike<BinoDbResult<unknown>>;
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
  try {
    return await createConversation(db, userId, channel);
  } catch (error) {
    // Primeira mensagem simultânea no aplicativo e no WhatsApp: o índice
    // único de conversa ativa faz a segunda criação falhar; reaproveita a
    // conversa que a outra chamada acabou de criar.
    const raced = await getActiveConversation(db, userId);
    if (raced) return raced;
    throw error;
  }
}

async function assertConversationOwned(
  db: BinoDb,
  userId: string,
  conversationId: string,
): Promise<void> {
  const result = await db
    .from("bino_conversations")
    .select("id")
    .eq("id", conversationId)
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();
  if (!unwrap(result, "validar conversa do usuário")) {
    throw new Error("conversa não pertence ao usuário");
  }
}

async function assertAttachmentOwned(
  db: BinoDb,
  userId: string,
  attachmentId: string,
): Promise<void> {
  const result = await db
    .from("bino_attachments")
    .select("id")
    .eq("id", attachmentId)
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();
  if (!unwrap(result, "validar anexo do usuário")) {
    throw new Error("anexo não pertence ao usuário");
  }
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
  // RPC transacional: valida dono da conversa e do anexo e atualiza a
  // conversa na mesma transação, sem mensagem órfã em falha parcial.
  const result = await db.rpc("bino_append_message", {
    p_user_id: userId,
    p_conversation_id: input.conversationId,
    p_channel: input.channel,
    p_role: input.role,
    p_kind: input.kind ?? "text",
    p_content: content,
    p_attachment_id: input.attachmentId ?? null,
    p_metadata: input.metadata ?? {},
  });
  return unwrap<BinoMessage>(result, "gravar mensagem");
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

  // Repetição da mesma solicitação devolve a proposta já criada.
  const existingResult = await db
    .from("bino_pending_actions")
    .select("*")
    .eq("user_id", userId)
    .eq("idempotency_key", input.idempotencyKey)
    .limit(1)
    .maybeSingle();
  const existing = unwrap<BinoPendingAction | null>(
    existingResult,
    "ler proposta pela chave de idempotência",
  );
  if (existing) return existing;

  await assertConversationOwned(db, userId, input.conversationId);
  if (input.attachmentId) {
    await assertAttachmentOwned(db, userId, input.attachmentId);
    // A foto acompanha a validade da proposta que a usa: não vence antes
    // da confirmação nem fica guardada depois dela.
    const extended = await db
      .from("bino_attachments")
      .update({ expires_at: expiresAt, updated_at: now.toISOString() })
      .eq("id", input.attachmentId)
      .eq("user_id", userId)
      .eq("status", "temporary")
      .gt("expires_at", now.toISOString())
      .select("id");
    const rows = unwrap<Array<{ id: string }> | null>(
      extended,
      "alinhar validade do anexo à proposta",
    );
    if (!rows || rows.length === 0) {
      throw new Error("anexo não está mais disponível para a proposta");
    }
  }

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
  if (result.error) {
    const racedResult = await db
      .from("bino_pending_actions")
      .select("*")
      .eq("user_id", userId)
      .eq("idempotency_key", input.idempotencyKey)
      .limit(1)
      .maybeSingle();
    const raced = unwrap<BinoPendingAction | null>(
      racedResult,
      "ler proposta pela chave de idempotência",
    );
    if (raced) return raced;
  }
  return unwrap<BinoPendingAction>(result, "criar proposta pendente");
}

export async function getPendingAction(
  db: BinoDb,
  userId: string,
  conversationId: string,
  now = new Date(),
): Promise<BinoPendingAction | null> {
  assertValidatedUserId(userId);
  const result = await db
    .from("bino_pending_actions")
    .select("*")
    .eq("user_id", userId)
    .eq("conversation_id", conversationId)
    .eq("status", "pending")
    .gt("expires_at", now.toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return unwrap<BinoPendingAction | null>(result, "ler proposta pendente");
}

export async function getPendingActionByIdempotencyKey(
  db: BinoDb,
  userId: string,
  idempotencyKey: string,
): Promise<BinoPendingAction | null> {
  assertValidatedUserId(userId);
  const result = await db
    .from("bino_pending_actions")
    .select("*")
    .eq("user_id", userId)
    .eq("idempotency_key", idempotencyKey)
    .limit(1)
    .maybeSingle();
  return unwrap<BinoPendingAction | null>(
    result,
    "ler proposta pela chave de idempotência",
  );
}

export async function resolvePendingAction(
  db: BinoDb,
  userId: string,
  actionId: string,
  status: "confirmed" | "cancelled" | "expired",
  resultPayload?: Record<string, unknown>,
): Promise<void> {
  assertValidatedUserId(userId);
  // RPC transacional: validade, resolução e vencimento do anexo temporário
  // acontecem juntos, sem estado parcial em falha entre escritas.
  const result = await db.rpc("bino_resolve_pending_action", {
    p_user_id: userId,
    p_action_id: actionId,
    p_status: status,
    p_result: resultPayload ?? null,
  });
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
  if (input.conversationId) {
    await assertConversationOwned(db, userId, input.conversationId);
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

export async function getAttachment(
  db: BinoDb,
  userId: string,
  attachmentId: string,
): Promise<BinoAttachment | null> {
  assertValidatedUserId(userId);
  const result = await db
    .from("bino_attachments")
    .select("*")
    .eq("id", attachmentId)
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();
  return unwrap<BinoAttachment | null>(result, "ler anexo do usuário");
}

const RECEIPT_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export interface UploadReceiptInput {
  conversationId?: string | null;
  bytes: Uint8Array;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  sha256?: string | null;
  ttlMinutes?: number;
  now?: Date;
}

/**
 * Registra o anexo temporário e só então sobe a foto para o bucket
 * privado, na pasta do próprio usuário. Caminho aleatório por anexo
 * e nenhum endereço público: quem lê é o serviço, pelo registro do
 * anexo. Registrar antes é a trava contra foto órfã: o caminho
 * exato já está persistido quando o objeto nasce, então qualquer
 * falha depois — upload recusado, resposta perdida, remoção que
 * falha duas vezes, processo que morre no meio — deixa uma linha
 * temporária/expirada que o expireStale enxerga e limpa com nova
 * tentativa. Se o registro falhar, nada sobe. Durante o upload a
 * linha vive sob lease (validade bem à frente): upload mais longo
 * que o TTL da proposta não é varrido pelo expireStale com o objeto
 * ainda subindo. Com o objeto guardado, a validade é ajustada para
 * a da proposta, contada da conclusão do upload.
 */
export async function uploadTemporaryAttachment(
  db: BinoDb,
  userId: string,
  input: UploadReceiptInput,
): Promise<BinoAttachment> {
  assertValidatedUserId(userId);
  if (input.bytes.length === 0 || input.bytes.length > 10_485_760) {
    throw new Error("comprovante fora do tamanho permitido");
  }
  const extension = RECEIPT_EXTENSIONS[input.mimeType];
  if (!extension) throw new Error("formato de comprovante não permitido");
  const storagePath = `${userId}/${crypto.randomUUID()}.${extension}`;
  const ttlMinutes = input.ttlMinutes ?? BINO_PENDING_TTL_MINUTES;
  const attachment = await registerTemporaryAttachment(db, userId, {
    conversationId: input.conversationId ?? null,
    storagePath,
    mimeType: input.mimeType,
    sizeBytes: input.bytes.length,
    sha256: input.sha256 ?? null,
    // Lease: nunca menos que a validade real, para o expireStale não
    // limpar a linha (e o objeto virar órfão) durante um upload longo.
    ttlMinutes: Math.max(BINO_ATTACHMENT_UPLOAD_LEASE_MINUTES, ttlMinutes),
    now: input.now,
  });
  try {
    const uploaded = await db.storage
      .from("receipts")
      .upload(storagePath, input.bytes, {
        contentType: input.mimeType,
        upsert: false,
      });
    unwrap(uploaded, "guardar comprovante no bucket privado");
  } catch (error) {
    // Upload falhou (o objeto pode ou não ter nascido): tenta apagar
    // já, com uma nova tentativa. Se as duas remoções falharem, a
    // linha registrada acima continua sendo o caminho durável de
    // limpeza — marcar expirado acelera, e mesmo se essa marcação
    // falhar a validade do temporário entrega a linha ao
    // expireStale. O erro devolvido é o do upload.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const removal = await db.storage.from("receipts").remove([storagePath]);
        if (!removal.error) break;
      } catch {
        // Tenta de novo abaixo; a linha persistida cobre a falha total.
      }
    }
    try {
      const now = new Date().toISOString();
      await db
        .from("bino_attachments")
        .update({ status: "expired", expires_at: now, updated_at: now })
        .eq("id", attachment.id)
        .eq("user_id", userId)
        .eq("status", "temporary")
        .select("id");
    } catch {
      // Sem marcação, o temporário vence pela validade e o
      // expireStale remove do mesmo jeito.
    }
    throw error;
  }
  // Objeto guardado: encurta o lease para a validade real da
  // proposta, contada da conclusão do upload (now injetado fixa o
  // relógio nos testes). Se o ajuste falhar, não apaga o que subiu
  // nem perde o comprovante: a linha continua temporária sob o
  // lease, o vínculo ainda pode acontecer dentro dele e, se o anexo
  // for abandonado, o expireStale limpa linha e objeto quando o
  // lease vencer.
  const completedAt = input.now ?? new Date();
  const expiresAt = new Date(
    completedAt.getTime() + ttlMinutes * 60_000,
  ).toISOString();
  try {
    const adjusted = await db
      .from("bino_attachments")
      .update({ expires_at: expiresAt, updated_at: completedAt.toISOString() })
      .eq("id", attachment.id)
      .eq("user_id", userId)
      .eq("status", "temporary")
      .select("id");
    const rows = unwrap<Array<{ id: string }> | null>(
      adjusted,
      "ajustar validade do comprovante após o upload",
    );
    if (!rows || rows.length === 0) return attachment;
    return { ...attachment, expires_at: expiresAt };
  } catch {
    return attachment;
  }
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
    .eq("status", "temporary")
    .gt("expires_at", now.toISOString())
    .select("id");
  const rows = unwrap<Array<{ id: string }> | null>(
    result,
    "vincular anexo ao lançamento",
  );
  if (!rows || rows.length === 0) {
    // Repetição da confirmação: já vinculado a este mesmo registro é
    // sucesso idempotente; vinculado a outro, vencido ou de outro
    // dono continua sendo recusa.
    const existing = await getAttachment(db, userId, attachmentId);
    if (
      existing?.status === "linked" &&
      existing.linked_table === linkedTable &&
      existing.linked_id === linkedId
    ) {
      return;
    }
    throw new Error("anexo não está mais disponível para vínculo");
  }
}

// Expira propostas e anexos temporários vencidos e apaga os objetos do
// bucket privado. Devolve quantos objetos foram removidos.
export async function expireStale(db: BinoDb): Promise<number> {
  const result = await db.rpc("bino_expire_stale", {});
  const rows =
    unwrap<
      Array<{
        attachment_id: string;
        storage_bucket: string;
        storage_path: string;
      }> | null
    >(result, "expirar propostas e anexos") ?? [];
  const byBucket = new Map<string, typeof rows>();
  for (const row of rows) {
    const bucketRows = byBucket.get(row.storage_bucket) ?? [];
    bucketRows.push(row);
    byBucket.set(row.storage_bucket, bucketRows);
  }
  let removed = 0;
  for (const [bucket, bucketRows] of byBucket) {
    const removal = await db.storage
      .from(bucket)
      .remove(bucketRows.map((row) => row.storage_path));
    // Se a remoção falhar, o anexo continua expirado e elegível para a
    // próxima tentativa; só vira deleted depois da confirmação.
    unwrap(removal, "apagar anexo expirado do bucket privado");
    for (const row of bucketRows) {
      const marked = await db
        .from("bino_attachments")
        .update({ status: "deleted", updated_at: new Date().toISOString() })
        .eq("id", row.attachment_id)
        .eq("status", "expired")
        .select("id");
      unwrap(marked, "marcar anexo expirado como removido");
    }
    removed += bucketRows.length;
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

// Estorno de falha definitiva de configuração: devolve o turno e o
// subteto de mídia sem apagar o evento de telemetria já registrado.
export async function refundAiTurn(
  db: BinoDb,
  userId: string,
  mediaKind: BinoMediaKind,
  allowance: AiTurnAllowance,
): Promise<void> {
  assertValidatedUserId(userId);
  if (!allowance.allowed || !allowance.usageDate) return;
  const values: Record<string, unknown> = {
    ai_turns: Math.max(0, allowance.aiTurns - 1),
    updated_at: new Date().toISOString(),
  };
  if (mediaKind === "audio") {
    values.audio_turns = Math.max(0, allowance.audioTurns - 1);
  }
  if (mediaKind === "image") {
    values.image_turns = Math.max(0, allowance.imageTurns - 1);
  }
  const result = await db
    .from("bino_usage_daily")
    .update(values)
    .eq("user_id", userId)
    .eq("usage_date", allowance.usageDate)
    .eq("ai_turns", allowance.aiTurns)
    .select("user_id");
  unwrap(result, "estornar turno de IA");
}

export interface WebSearchAllowance {
  allowed: boolean;
  webSearchTurns: number;
  usageDate: string;
}

/**
 * Reserva atômica de uma busca web no subteto diário: segura a vaga
 * antes da chamada externa para chamadas paralelas não furarem o
 * teto. A reserva é idempotente pela chave do evento. Se o grounding
 * falhar, releaseWebSearch devolve a vaga: débito só no sucesso.
 */
export async function reserveWebSearch(
  db: BinoDb,
  userId: string,
  eventKey: string,
): Promise<WebSearchAllowance> {
  assertValidatedUserId(userId);
  const result = await db.rpc("bino_reserve_web_search", {
    p_user_id: userId,
    p_event_key: eventKey,
    p_limit: BINO_DAILY_WEB_SEARCH_LIMIT,
  });
  const data = unwrap(result, "reservar busca web");
  const row = (Array.isArray(data) ? data[0] : data) as
    | Record<string, unknown>
    | undefined;
  if (!row) throw new Error("contador de busca web não respondeu");
  return {
    allowed: row.allowed === true,
    webSearchTurns: Number(row.web_search_turns ?? 0),
    usageDate: String(row.usage_date ?? ""),
  };
}

export async function commitWebSearch(
  db: BinoDb,
  userId: string,
  eventKey: string,
): Promise<void> {
  assertValidatedUserId(userId);
  const result = await db.rpc("bino_commit_web_search", {
    p_user_id: userId,
    p_event_key: eventKey,
  });
  unwrap(result, "confirmar busca web");
}

export async function releaseWebSearch(
  db: BinoDb,
  userId: string,
  eventKey: string,
): Promise<void> {
  assertValidatedUserId(userId);
  const result = await db.rpc("bino_release_web_search", {
    p_user_id: userId,
    p_event_key: eventKey,
  });
  unwrap(result, "devolver busca web");
}

export interface RecordAiUsageInput {
  // Chave única do evento: repetição após resposta perdida não duplica
  // custo nem contador.
  eventKey: string;
  channel: BinoChannel;
  mediaKind: BinoMediaKind;
  provider?: string | null;
  model?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostMicroUsd?: number;
  // Rota do porteiro do Motor 1 e fichas usadas na rota técnica.
  route?: "financeira" | "tecnica" | null;
  kbSlugs?: string[];
  // Busca web da rota técnica: sucesso, fallback ou limite, com os
  // domínios das fontes do groundingMetadata. Sem texto da consulta.
  webSearch?: boolean;
  webSearchStatus?: "sucesso" | "fallback" | "limite" | null;
  webSources?: string[];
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
    p_event_key: input.eventKey,
    p_route: input.route ?? null,
    p_kb_slugs: (input.kbSlugs ?? []).slice(0, 3),
    p_web_search: input.webSearch ?? false,
    p_web_search_status: input.webSearchStatus ?? null,
    p_web_sources: (input.webSources ?? []).slice(0, 3),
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
  eventKey: string,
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
    p_event_key: eventKey,
  });
  unwrap(result, "registrar mensagem do WhatsApp");
}

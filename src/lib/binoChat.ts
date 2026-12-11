// Bino — chat dentro do app.
//
// Lógica do chat com a Edge Function `bino` (papel "chat"), sem nada visual
// aqui dentro para poder testar isolado. A função só é chamada com o JWT do
// usuário logado (o cliente do Supabase anexa o token sozinho); sem login,
// o Supabase devolve 401 e a mensagem é de login, nunca erro técnico.
//
// Offline: sem sinal, a pergunta NÃO é perdida — ela fica guardada no
// celular, na fila daquele usuário, e é enviada sozinha quando o sinal
// volta. A fila e o histórico são por usuário (a chave leva o user_id),
// para a conversa de um nunca aparecer na conta de outro.

import { supabase } from "@/integrations/supabase/client";

export const BINO_GREETING_FIRST =
  "Fala! Sou o Bino, teu copiloto aqui no Space-Truck. Posso te ajudar com frete, rota, tuas contas e com o caminhão. O que tu precisa agora?";

export const BINO_GREETING_RETURNING =
  "Fala, de volta na estrada? O que tu precisa agora?";

export const BINO_GREETING_OFFLINE =
  "Fala! Tô sem internet agora, então vou te ajudar com o básico que eu sei aqui no celular. Quando o sinal voltar, eu busco o resto pra ti.";

export const BINO_PENDING_NOTICE =
  "Sem sinal: tua pergunta ficou guardada e será enviada sozinha quando o sinal voltar.";

export type BinoChatRole = "user" | "bino";

export interface BinoChatMessage {
  id: string;
  role: BinoChatRole;
  text: string;
  /** Pergunta guardada na fila offline, ainda não enviada. */
  pending?: boolean;
  createdAt: string;
}

const HISTORY_PREFIX = "bino-chat-historico:";
const PENDING_PREFIX = "bino-chat-pendentes:";
const SEEN_PREFIX = "bino-chat-ja-usou:";
const MAX_HISTORY_MESSAGES = 30;

function scopedKey(prefix: string, userId: string | null | undefined): string {
  return `${prefix}${userId ?? "anonimo"}`;
}

function readJsonArray(key: string): unknown[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJsonArray(key: string, value: unknown[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Celular sem espaço ou armazenamento bloqueado: o chat continua
    // funcionando nesta sessão, só não guarda o histórico.
  }
}

export function getBinoGreeting(options: {
  online: boolean;
  hasChattedBefore: boolean;
}): string {
  if (!options.online) return BINO_GREETING_OFFLINE;
  return options.hasChattedBefore ? BINO_GREETING_RETURNING : BINO_GREETING_FIRST;
}

export function hasUsedBinoBefore(userId: string | null | undefined): boolean {
  try {
    return localStorage.getItem(scopedKey(SEEN_PREFIX, userId)) === "1";
  } catch {
    return false;
  }
}

export function markBinoAsUsed(userId: string | null | undefined): void {
  try {
    localStorage.setItem(scopedKey(SEEN_PREFIX, userId), "1");
  } catch {
    // Sem armazenamento, a saudação volta a ser a da primeira vez.
  }
}

export function readBinoHistory(userId: string | null | undefined): BinoChatMessage[] {
  return readJsonArray(scopedKey(HISTORY_PREFIX, userId)).filter(
    (item): item is BinoChatMessage =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as BinoChatMessage).text === "string" &&
      ((item as BinoChatMessage).role === "user" ||
        (item as BinoChatMessage).role === "bino"),
  );
}

export function saveBinoHistory(
  userId: string | null | undefined,
  messages: BinoChatMessage[],
): void {
  writeJsonArray(
    scopedKey(HISTORY_PREFIX, userId),
    messages.slice(-MAX_HISTORY_MESSAGES),
  );
}

export function readPendingBinoMessages(
  userId: string | null | undefined,
): string[] {
  return readJsonArray(scopedKey(PENDING_PREFIX, userId)).filter(
    (item): item is string => typeof item === "string" && item.trim().length > 0,
  );
}

export function queueBinoMessage(
  userId: string | null | undefined,
  text: string,
): void {
  const pending = readPendingBinoMessages(userId);
  pending.push(text);
  writeJsonArray(scopedKey(PENDING_PREFIX, userId), pending);
}

export function clearPendingBinoMessages(
  userId: string | null | undefined,
): void {
  try {
    localStorage.removeItem(scopedKey(PENDING_PREFIX, userId));
  } catch {
    // Fila já vazia ou armazenamento indisponível: nada a fazer.
  }
}

export class BinoChatError extends Error {
  readonly reasonCode?: string;

  constructor(message: string, reasonCode?: string) {
    super(message);
    this.name = "BinoChatError";
    this.reasonCode = reasonCode;
  }
}

/**
 * Traduz qualquer falha ao falar com o Bino para uma frase simples em
 * português. Nunca devolve erro técnico, código HTTP ou texto da API.
 */
export function mapBinoChatError(reasonCode?: string | null, message?: string): string {
  const haystack = `${reasonCode ?? ""} ${message ?? ""}`;

  if (/nao_autenticado|token_invalido|\b401\b/.test(haystack)) {
    return "Faça login para usar o Bino.";
  }
  if (/limite_diario|\b429\b/.test(haystack)) {
    return "Você atingiu o limite de hoje do Bino. Tente de novo amanhã.";
  }
  if (/ia_nao_configurada|ia_indisponivel|\b503\b/.test(haystack)) {
    return "A IA do Bino está indisponível no momento. Tente de novo em alguns minutos.";
  }
  if (/Failed to fetch|NetworkError|Network request failed|sem sinal|offline/i.test(haystack)) {
    return BINO_PENDING_NOTICE;
  }
  return "Não consegui falar com o Bino agora. Tente de novo em alguns minutos.";
}

interface BinoChatResponse {
  ok?: boolean;
  reply?: string;
  decision?: string;
  reason?: string;
  reasonCode?: string;
}

async function readErrorReasonCode(error: unknown): Promise<string | undefined> {
  const context = (error as { context?: unknown } | null)?.context;
  if (context && typeof (context as Response).json === "function") {
    try {
      const parsed = (await (context as Response).json()) as {
        reasonCode?: unknown;
      };
      return typeof parsed.reasonCode === "string" ? parsed.reasonCode : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * Envia uma pergunta para o Bino (papel "chat") e devolve a resposta dele.
 * Quando a função devolve "reject" ou "hold" pelas regras, a resposta é o
 * motivo em português — não é erro. Erro de rede ou de servidor vira
 * BinoChatError com mensagem simples.
 */
export async function callBinoChat(text: string): Promise<string> {
  let data: BinoChatResponse | null = null;
  let error: unknown = null;

  try {
    const result = await supabase.functions.invoke("bino", {
      body: { role: "chat", text },
    });
    data = result.data as BinoChatResponse | null;
    error = result.error;
  } catch (caught) {
    error = caught;
  }

  if (error) {
    const reasonCode = await readErrorReasonCode(error);
    throw new BinoChatError(
      mapBinoChatError(reasonCode, error instanceof Error ? error.message : undefined),
      reasonCode,
    );
  }

  if (data && data.ok === false) {
    throw new BinoChatError(
      mapBinoChatError(data.reasonCode, data.reason),
      data.reasonCode,
    );
  }

  if (data && (data.decision === "reject" || data.decision === "hold")) {
    return data.reason ?? "Não consegui responder isso agora.";
  }

  const reply = typeof data?.reply === "string" ? data.reply.trim() : "";
  if (!reply) {
    throw new BinoChatError(mapBinoChatError());
  }
  return reply;
}

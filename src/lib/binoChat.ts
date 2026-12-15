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
  "Opa, e aí? Sou o Bino, teu copiloto aqui no Space-Truck. Posso te ajudar com frete, rota, tuas contas e com o caminhão. O que tu precisa agora?";

export const BINO_GREETING_RETURNING =
  "Opa, e aí? De volta na estrada? O que tu precisa agora?";

export const BINO_GREETING_OFFLINE =
  "Opa, e aí? Tô sem internet agora, então vou te ajudar com o básico que eu sei aqui no celular. Quando o sinal voltar, eu busco o resto pra ti.";

export const BINO_PENDING_NOTICE =
  "Sem sinal: tua pergunta ficou guardada e será enviada sozinha quando o sinal voltar.";

export type BinoChatRole = "user" | "bino";

/**
 * Lançamento que eu montei a partir do que o motorista falou e que
 * só entra no app depois que ele confirma no cartão. A proposta vem
 * da função `bino` junto da resposta; nada é lançado sem o toque
 * dele em "Confirmar". A `idempotencyKey` é a identidade do
 * lançamento: confirmar duas vezes (toque duplo, sinal que cai no
 * meio) nunca lança em dobro.
 */
export type BinoProposalKind = "despesa" | "abastecimento" | "frete";

export interface BinoProposal {
  kind: BinoProposalKind;
  idempotencyKey: string;
  tripId: string;
  /** Nome da viagem como aparece na tela (ex.: "Osório → São Paulo"). */
  tripLabel: string;
  /** Valor em reais, sempre positivo; o sinal vem do tipo. */
  value: number;
  category?: string;
  categoryLabel?: string;
  description?: string;
  station?: string;
  liters?: number;
  origin?: string;
  destination?: string;
  /** Data do lançamento, só `AAAA-MM-DD` (mesmo formato do servidor). */
  date: string;
}

export type BinoProposalStatus =
  | "pendente"
  | "salvando"
  | "salvo"
  | "cancelado"
  | "desfeito"
  // Recusa definitiva do servidor (viagem encerrada, valor inválido
  // etc.): mostra o motivo e não oferece "Tentar de novo", porque
  // repetir o mesmo lançamento recusaria de novo.
  | "recusado"
  | "erro";

/** Registro já lançado, para poder desfazer depois. */
export interface BinoSavedRecord {
  table: string;
  id: string | number;
}

export interface BinoChatMessage {
  id: string;
  role: BinoChatRole;
  text: string;
  /** Pergunta guardada na fila offline, ainda não enviada. */
  pending?: boolean;
  createdAt: string;
  /**
   * Áudio gravado pelo usuário. Só vale como data: (ou blob na sessão):
   * endereço blob morre quando o app fecha, então ao guardar no celular
   * ele é descartado e a mensagem fica só com o texto "[Áudio]". Áudio
   * em data: só vale se for bem curto (ver MAX_AUDIO_DATA_URL_BYTES no
   * componente) — e se o celular não tiver espaço, o save descarta o
   * áudio e guarda só o texto, avisando o usuário. Áudio guardado fica
   * neste celular: cuidado se outra pessoa usar o aparelho.
   * O Bino ouve o áudio: ele vai para a função `bino`, é transcrito
   * lá e a transcrição vira o `text` desta mensagem (ver
   * docs/bino-ia-plano.md §5.1). O arquivo em si não é guardado no
   * servidor — só fica neste celular, se couber.
   */
  audioUrl?: string;
  audioDurationSeconds?: number;
  /** Avaliação do motorista sobre esta resposta minha. Fica neste celular. */
  feedback?: "gostei" | "nao-gostei";
  /**
   * Lançamento proposto nesta resposta, aguardando (ou já com) a
   * confirmação do motorista. Fica guardado junto da conversa neste
   * celular, com o estado do cartão e o registro lançado — fechar o
   * app não perde nem o cartão pendente nem o "Desfazer".
   */
  proposal?: BinoProposal;
  proposalStatus?: BinoProposalStatus;
  /**
   * A confirmação já foi enviada e o resultado é desconhecido (a
   * resposta se perdeu): pode ter lançado. Nesse estado o cartão
   * NÃO oferece Cancelar — só "Tentar de novo", que a
   * idempotencyKey torna seguro. Antes do 1º envio, cancelar é
   * normal porque nada foi mandado.
   */
  proposalUncertain?: boolean;
  savedRecord?: BinoSavedRecord;
  /** Frase simples do último erro do cartão, para mostrar de novo. */
  proposalError?: string;
}

const BINO_PROPOSAL_KINDS: ReadonlySet<string> = new Set([
  "despesa",
  "abastecimento",
  "frete",
]);

function cleanProposalText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = value.trim();
  if (!clean) return undefined;
  return clean.length > maxLength ? clean.slice(0, maxLength).trim() : clean;
}

// Mesmos limites do servidor (validateProposalInput): proposta fora
// deles some aqui em vez de virar cartão que falha sempre ao confirmar.
const BINO_PROPOSAL_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const BINO_PROPOSAL_MAX_VALUE = 1_000_000;
export const BINO_PROPOSAL_MAX_LITERS = 10_000;

/**
 * Confirmação enviada sem resposta confiável: pode ter lançado.
 * Nunca afirmar "não lancei nada" aqui — o caminho honesto é tentar
 * de novo, porque a idempotencyKey impede lançar em dobro.
 */
export const BINO_PROPOSAL_UNKNOWN_NOTICE =
  "Não sei se esse lançamento chegou. Toca em tentar de novo — se já tiver lançado, não lança duas vezes.";

function isValidProposalDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

/**
 * Confere a proposta que veio da função `bino` antes de confiar
 * nela: tipo conhecido, valor finito e positivo, textos de verdade.
 * Proposta torta devolve `undefined` e é ignorada em silêncio — o
 * chat nunca quebra por causa de um cartão malformado, e nenhum
 * campo estranho atravessa para a tela nem para o armazenamento.
 */
export function parseBinoProposal(raw: unknown): BinoProposal | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const data = raw as Record<string, unknown>;
  if (typeof data.kind !== "string" || !BINO_PROPOSAL_KINDS.has(data.kind)) {
    return undefined;
  }
  const idempotencyKey = cleanProposalText(data.idempotencyKey, 200);
  const tripId = cleanProposalText(data.tripId, 200);
  const tripLabel = cleanProposalText(data.tripLabel, 160);
  const date = cleanProposalText(data.date, 40);
  const value = data.value;
  if (
    !idempotencyKey ||
    !BINO_PROPOSAL_UUID_PATTERN.test(idempotencyKey) ||
    !tripId ||
    !BINO_PROPOSAL_UUID_PATTERN.test(tripId) ||
    !tripLabel ||
    !date ||
    !isValidProposalDate(date) ||
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value <= 0 ||
    value > BINO_PROPOSAL_MAX_VALUE ||
    // Valor que arredonda pra zero centavos o servidor recusa.
    Math.round(value * 100) <= 0
  ) {
    return undefined;
  }
  // Litros presente mas fora do limite do servidor invalida a
  // proposta inteira: descartar o campo em silêncio lançaria um
  // abastecimento diferente do que o cartão mostrou.
  let liters: number | undefined;
  if (data.liters !== undefined && data.liters !== null) {
    if (
      typeof data.liters !== "number" ||
      !Number.isFinite(data.liters) ||
      data.liters <= 0 ||
      data.liters > BINO_PROPOSAL_MAX_LITERS ||
      Math.round(data.liters * 100) <= 0
    ) {
      return undefined;
    }
    liters = data.liters;
  }
  const category = cleanProposalText(data.category, 80);
  const categoryLabel = cleanProposalText(data.categoryLabel, 80);
  const description = cleanProposalText(data.description, 240);
  const station = cleanProposalText(data.station, 160);
  const origin = cleanProposalText(data.origin, 160);
  const destination = cleanProposalText(data.destination, 160);
  return {
    kind: data.kind as BinoProposalKind,
    idempotencyKey,
    tripId,
    tripLabel,
    value,
    ...(category ? { category } : {}),
    ...(categoryLabel ? { categoryLabel } : {}),
    ...(description ? { description } : {}),
    ...(station ? { station } : {}),
    ...(liters !== undefined ? { liters } : {}),
    ...(origin ? { origin } : {}),
    ...(destination ? { destination } : {}),
    date,
  };
}

function parseBinoSavedRecord(raw: unknown): BinoSavedRecord | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const data = raw as Record<string, unknown>;
  const table = cleanProposalText(data.table, 80);
  const id = data.id;
  const validId =
    (typeof id === "string" && id.trim().length > 0 && id.length <= 200) ||
    (typeof id === "number" && Number.isFinite(id));
  if (!table || !validId) return undefined;
  return { table, id: id as string | number };
}

/**
 * Limpa o cartão ao reler a conversa guardada neste celular:
 * proposta inválida some (a resposta continua), "salvando" preso de
 * um fechamento no meio vira erro que dá para tentar de novo sem
 * lançar em dobro, e "salvo" sem registro não finge que lançou.
 */
function sanitizeBinoProposalFields(message: BinoChatMessage): BinoChatMessage {
  if (!message.proposal && !message.proposalStatus && !message.savedRecord) {
    return message;
  }
  const proposal = parseBinoProposal(message.proposal);
  if (!proposal) {
    const clean = { ...message };
    delete clean.proposal;
    delete clean.proposalStatus;
    delete clean.proposalUncertain;
    delete clean.savedRecord;
    delete clean.proposalError;
    return clean;
  }
  const savedRecord = parseBinoSavedRecord(message.savedRecord);
  const status = message.proposalStatus;
  if (status === "salvo" && savedRecord) {
    return {
      ...message,
      proposal,
      proposalStatus: "salvo",
      proposalUncertain: undefined,
      savedRecord,
      proposalError:
        typeof message.proposalError === "string" && message.proposalError
          ? message.proposalError
          : undefined,
    };
  }
  if (status === "cancelado" || status === "desfeito") {
    return {
      ...message,
      proposal,
      proposalStatus: status,
      proposalUncertain: undefined,
      savedRecord: status === "desfeito" ? savedRecord : undefined,
      proposalError: undefined,
    };
  }
  if (status === "recusado") {
    return {
      ...message,
      proposal,
      proposalStatus: "recusado",
      proposalUncertain: undefined,
      savedRecord: undefined,
      proposalError:
        typeof message.proposalError === "string" && message.proposalError
          ? message.proposalError
          : "Não lancei esse registro. Me pede de novo do jeito certo, por favor.",
    };
  }
  if (status === "erro") {
    return {
      ...message,
      proposal,
      proposalStatus: "erro",
      // Resultado desconhecido continua desconhecido depois de
      // reabrir o app: sem Cancelar, só tentar de novo.
      proposalUncertain: message.proposalUncertain === true ? true : undefined,
      savedRecord: undefined,
      proposalError:
        typeof message.proposalError === "string" && message.proposalError
          ? message.proposalError
          : "Não consegui lançar agora. Tenta de novo.",
    };
  }
  if (status === "salvando" || status === "salvo") {
    // Fechou no meio (ou "salvo" sem registro): não dá para afirmar
    // que lançou. Tentar de novo é seguro — a idempotencyKey impede
    // o lançamento em dobro se o primeiro tiver chegado.
    return {
      ...message,
      proposal,
      proposalStatus: "erro",
      proposalUncertain: true,
      savedRecord: undefined,
      proposalError: BINO_PROPOSAL_UNKNOWN_NOTICE,
    };
  }
  return {
    ...message,
    proposal,
    proposalStatus: "pendente",
    proposalUncertain: undefined,
    savedRecord: undefined,
    proposalError: undefined,
  };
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

function writeJsonArray(key: string, value: unknown[]): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Celular sem espaço ou armazenamento bloqueado: o chat continua
    // funcionando nesta sessão, só não guarda o histórico. Quem chama
    // recebe `false` e decide o que fazer (ver saveBinoConversations).
    return false;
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
  return readJsonArray(scopedKey(HISTORY_PREFIX, userId))
    .filter(
      (item): item is BinoChatMessage =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as BinoChatMessage).text === "string" &&
        ((item as BinoChatMessage).role === "user" ||
          (item as BinoChatMessage).role === "bino"),
    )
    .map(sanitizeBinoProposalFields);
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

export interface BinoConversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: BinoChatMessage[];
}

const CONVERSATIONS_PREFIX = "bino-chats:v1:";
const PENDING_V2_PREFIX = "bino-chat-pendentes-v2:";
const MAX_CONVERSATIONS = 50;
const MAX_HISTORY_SENT = 10;

export function newBinoConversationId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function titleFromMessage(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "Conversa nova";
  return clean.length > 40 ? `${clean.slice(0, 40).trim()}…` : clean;
}

export function formatBinoDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

export function formatBinoTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/**
 * Título que aparece na lista. Conversa sem título próprio não vira mais
 * uma "Conversa nova" igual a todas as outras: usa o primeiro assunto
 * que o usuário escreveu e, sem assunto nenhum, a data da conversa.
 */
/** Saudação sozinha não é assunto: "Opa eai" não pode virar título. */
export function isBinoGreetingOnly(text: string): boolean {
  const clean = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return true;
  const greetings = new Set([
    "opa", "opa eai", "opa e ai", "eai", "e ai", "oi", "ola", "blz",
    "beleza", "fala", "fala ai", "bom dia", "boa tarde", "boa noite",
    "tudo bem", "tudo certo", "opa tudo bem", "oi bino", "opa bino",
  ]);
  return greetings.has(clean);
}

/** "Hoje, 14:32" / "Ontem, 09:10" / "11/12, 12:00" — pra diferenciar
 * conversas do mesmo dia na lista. */
export function formatBinoWhen(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const time = formatBinoTime(iso);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, now)) return `Hoje, ${time}`;
  if (sameDay(date, yesterday)) return `Ontem, ${time}`;
  return `${formatBinoDate(iso)}, ${time}`;
}

/** Data curta da lista: hora hoje, "Ontem", senão dd/mm. */
export function formatBinoListDate(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, now)) return formatBinoTime(iso);
  if (sameDay(date, yesterday)) return "Ontem";
  return formatBinoDate(iso);
}

export function displayBinoTitle(chat: BinoConversation): string {
  if (
    chat.title &&
    chat.title !== "Conversa nova" &&
    !isBinoGreetingOnly(chat.title)
  ) {
    return chat.title;
  }
  const subject = chat.messages.find(
    (message) =>
      message.role === "user" && !isBinoGreetingOnly(message.text),
  );
  if (subject) return titleFromMessage(subject.text);
  const when = formatBinoWhen(chat.createdAt);
  return when ? `Conversa de ${when}` : "Conversa nova";
}

/** Conversa só com a saudação do Bino (nenhuma pergunta ainda):
 * reaproveitar em vez de empilhar duplicatas na lista. */
export function isBinoEmptyGreetingChat(chat: BinoConversation): boolean {
  return !chat.messages.some((message) => message.role === "user");
}

export function createBinoConversation(
  firstMessage?: BinoChatMessage,
): BinoConversation {
  const now = new Date().toISOString();
  return {
    id: newBinoConversationId(),
    title: firstMessage && firstMessage.role === "user"
      ? titleFromMessage(firstMessage.text)
      : "Conversa nova",
    createdAt: now,
    updatedAt: now,
    messages: firstMessage ? [firstMessage] : [],
  };
}

export function listBinoConversations(
  userId: string | null | undefined,
): BinoConversation[] {
  const list = readJsonArray(scopedKey(CONVERSATIONS_PREFIX, userId))
    .filter(
      (item): item is BinoConversation =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as BinoConversation).id === "string" &&
        Array.isArray((item as BinoConversation).messages),
    )
    .map((chat) => ({
      ...chat,
      // Mensagem torta guardada no celular (null, texto solto,
      // número) sai fora em vez de quebrar o carregamento inteiro.
      messages: chat.messages
        .filter(
          (item): item is BinoChatMessage =>
            typeof item === "object" &&
            item !== null &&
            typeof (item as BinoChatMessage).text === "string" &&
            ((item as BinoChatMessage).role === "user" ||
              (item as BinoChatMessage).role === "bino"),
        )
        .map(sanitizeBinoProposalFields),
    }));
  if (list.length > 0) return list;
  // Migração: quem já conversava numa conversa só não perde o histórico.
  const legacy = readBinoHistory(userId);
  if (legacy.length === 0) return [];
  const firstUser = legacy.find((message) => message.role === "user");
  const migrated: BinoConversation = {
    id: newBinoConversationId(),
    title: firstUser ? titleFromMessage(firstUser.text) : "Conversa nova",
    createdAt: legacy[0]?.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messages: legacy,
  };
  saveBinoConversations(userId, [migrated]);
  return [migrated];
}

export interface BinoSaveResult {
  /** `false` quando nem sem o áudio o histórico coube no celular. */
  ok: boolean;
  /** `true` quando algum áudio em data: foi descartado para salvar o resto. */
  audioDropped: boolean;
}

export function saveBinoConversations(
  userId: string | null | undefined,
  conversations: BinoConversation[],
): BinoSaveResult {
  const byRecency = [...conversations].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  // Conversa com pergunta guardada na fila offline fica FORA do
  // corte das 50: sem a conversa salva, a drenagem descartaria a
  // pergunta como "conversa apagada" e ela se perderia — nem com
  // 51 conversas pendentes. E conversa nova sem fila também não
  // some: o limite de 50 vale só para as sem pendências, por
  // recência.
  const pendingConversationIds = new Set(
    listPendingBinoMessages(userId).map((item) => item.conversationId),
  );
  const withPending = byRecency.filter((chat) =>
    pendingConversationIds.has(chat.id),
  );
  const withoutPending = byRecency.filter(
    (chat) => !pendingConversationIds.has(chat.id),
  );
  const kept = [
    ...withPending,
    ...withoutPending.slice(0, MAX_CONVERSATIONS),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const sorted = kept
    .map((chat) => ({
      ...chat,
      // Áudio em blob morre quando o app fecha: não guarda endereço
      // quebrado. Áudio em data: (curto) continua tocando depois.
      messages: chat.messages.map((message) =>
        message.audioUrl && !message.audioUrl.startsWith("data:")
          ? { ...message, audioUrl: undefined }
          : message,
      ),
    }));
  // Sem conversa nenhuma, não deixa um "[]" no celular: apagar tudo
  // apaga de verdade, e a leitura volta a ser lista vazia.
  if (sorted.length === 0) {
    try {
      localStorage.removeItem(scopedKey(CONVERSATIONS_PREFIX, userId));
      return { ok: true, audioDropped: false };
    } catch {
      // Armazenamento indisponível: nada a apagar.
      return { ok: false, audioDropped: false };
    }
  }
  const key = scopedKey(CONVERSATIONS_PREFIX, userId);
  if (writeJsonArray(key, sorted)) return { ok: true, audioDropped: false };
  // Não coube: áudio em data: é o culpado mais provável — um áudio
  // curto já vira ~1,3x em base64 e todas as conversas ficam numa
  // única chave (limite ~5 MB). Antes, o erro era engolido em silêncio
  // e na tela parecia salvo, mas sumia ao fechar o app. Agora descarta
  // só o áudio e tenta salvar o texto de novo, avisando quem chamou.
  const hadDataAudio = sorted.some((chat) =>
    chat.messages.some((message) => message.audioUrl?.startsWith("data:")),
  );
  const withoutAudio = sorted.map((chat) => ({
    ...chat,
    messages: chat.messages.map((message) =>
      message.audioUrl?.startsWith("data:")
        ? { ...message, audioUrl: undefined }
        : message,
    ),
  }));
  if (writeJsonArray(key, withoutAudio)) {
    return { ok: true, audioDropped: hadDataAudio };
  }
  return { ok: false, audioDropped: hadDataAudio };
}

export function deleteBinoConversation(
  userId: string | null | undefined,
  conversationId: string,
): void {
  saveBinoConversations(
    userId,
    listBinoConversations(userId).filter((chat) => chat.id !== conversationId),
  );
  clearPendingBinoMessagesForChat(userId, conversationId);
}

export function renameBinoConversation(
  userId: string | null | undefined,
  conversationId: string,
  title: string,
): void {
  const clean = title.replace(/\s+/g, " ").trim().slice(0, 60);
  if (!clean) return;
  saveBinoConversations(
    userId,
    listBinoConversations(userId).map((chat) =>
      chat.id === conversationId
        ? { ...chat, title: clean, updatedAt: new Date().toISOString() }
        : chat,
    ),
  );
}

function normalizeForSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export function filterBinoConversations(
  conversations: BinoConversation[],
  query: string,
): BinoConversation[] {
  const words = normalizeForSearch(query.trim())
    .split(/\s+/)
    .filter((word) => word.length > 0);
  // Busca por palavra: cada palavra digitada precisa aparecer em algum
  // lugar da conversa (título ou mensagens). Uma frase inteira nunca
  // some com a lista toda só porque não existe igualzinha.
  if (words.length === 0) return conversations;
  return conversations.filter((chat) => {
    const haystack = normalizeForSearch(
      [chat.title, ...chat.messages.map((message) => message.text)].join("\n"),
    );
    return words.every((word) => haystack.includes(word));
  });
}

export function searchBinoConversations(
  userId: string | null | undefined,
  query: string,
): BinoConversation[] {
  return filterBinoConversations(listBinoConversations(userId), query);
}

// ---------------------------------------------------------------------------
// Sugestões iniciais — chips tocáveis junto com a saudação.
// ---------------------------------------------------------------------------
// São sorteadas, nunca fixas: a cada abertura e a cada pedido de mais,
// saem 3 novas de uma lista grande, sem repetir as 3 anteriores —
// parecem infinitas. Todas são perguntas reais sobre o app (frete, rota,
// contas, caminhão, como usar o app). O rótulo é o que aparece no chip;
// o prompt é a pergunta completa que vai para o Bino.

export interface BinoSuggestion {
  label: string;
  prompt: string;
}

export const BINO_SUGGESTIONS: BinoSuggestion[] = [
  { label: "Esse frete vale a pena?", prompt: "Esse frete vale a pena? Me ajuda a calcular o que sobra." },
  { label: "Onde lança o diesel?", prompt: "Onde eu lanço o diesel no app?" },
  { label: "Como uso o app?", prompt: "Opa, como q usa esse app?" },
  { label: "Quanto sobra do frete?", prompt: "Quanto sobra desse frete depois de diesel e pedágio?" },
  { label: "Revisão antes de sair", prompt: "O que olhar no caminhão antes de sair?" },
  { label: "Minhas contas", prompt: "Onde vejo minhas contas e gastos?" },
  { label: "Cadastrar viagem", prompt: "Como cadastro uma viagem nova?" },
  { label: "Viagens passadas", prompt: "Onde vejo minhas viagens passadas?" },
  { label: "Pedágio na rota", prompt: "Como vejo os pedágios da minha rota?" },
  { label: "Manutenção", prompt: "Quando faço a manutenção do caminhão?" },
  { label: "Frete de volta", prompt: "Como acho frete para voltar sem rodar vazio?" },
  { label: "Registrar abastecimento", prompt: "Onde registro o abastecimento?" },
  { label: "Comissão do frete", prompt: "Como funciona a comissão do frete?" },
  { label: "Documentos da viagem", prompt: "Onde guardo os documentos da viagem?" },
  { label: "Avisar no PX", prompt: "Como aviso de blitz ou problema na estrada?" },
  { label: "Gastos do mês", prompt: "Quanto gastei esse mês?" },
  { label: "Cadastrar caminhão", prompt: "Onde cadastro meu caminhão?" },
  { label: "Falar com o suporte", prompt: "Como falo com o suporte?" },
  { label: "Finalizar viagem", prompt: "Como finalizo uma viagem?" },
  { label: "Rota Osório–SP", prompt: "Qual a melhor rota de Osório para São Paulo?" },
  { label: "Análise de frete", prompt: "Onde analiso se um frete compensa?" },
];

/**
 * Sorteia `count` sugestões sem repetir nenhuma das anteriores.
 * Se a lista acabar, recomeça do zero — com 21 sugestões, um trio só
 * volta a se repetir depois de muitos sorteios.
 */
export function drawBinoSuggestions(
  previousLabels: string[] = [],
  count = 3,
): BinoSuggestion[] {
  const pool = BINO_SUGGESTIONS.filter(
    (suggestion) => !previousLabels.includes(suggestion.label),
  );
  const source = pool.length >= count ? pool : [...BINO_SUGGESTIONS];
  const picked: BinoSuggestion[] = [];
  const remaining = [...source];
  while (picked.length < count && remaining.length > 0) {
    const index = Math.floor(Math.random() * remaining.length);
    picked.push(remaining.splice(index, 1)[0]);
  }
  return picked;
}

/** Últimas mensagens da conversa, no formato que a função `bino` aceita. */
export function historyForBino(
  messages: BinoChatMessage[],
): Array<{ role: "user" | "bino"; text: string }> {
  return messages
    .filter(
      (message) =>
        !message.pending &&
        // Só o placeholder do áudio sai; "[Áudio]" digitado é pergunta.
        !(
          message.role === "user" &&
          message.text === "[Áudio]" &&
          // Áudio maior perde o audioUrl ao salvar, mas mantém a
          // duração: continua placeholder, não pergunta digitada.
          (message.audioUrl || message.audioDurationSeconds !== undefined)
        ),
    )
    .slice(-MAX_HISTORY_SENT)
    .map((message) => ({ role: message.role, text: message.text }));
}

export interface BinoAudioPayload {
  /** Áudio em base64, sem o prefixo data:. */
  data: string;
  mimeType: string;
}

export interface BinoPendingMessage {
  conversationId: string;
  text: string;
  /** Pergunta em áudio guardada sem sinal: o áudio vai junto na fila. */
  audio?: BinoAudioPayload;
  /** Bolha dona desta pergunta: a transcrição entra só nela. */
  messageId?: string;
  /**
   * Identidade estável da entrada na fila. Itens legados sem
   * messageId ganham uma ao serem lidos (gravada de volta), para a
   * posição deles na ordem não se perder atrás de um retry novo.
   */
  queueId?: string;
  /**
   * Limite diário já atingido neste item: nunca drena sozinho na
   * reconexão/reabertura, só pelo botão "Tentar de novo" (que tira
   * o item da fila antes de enviar). Persistido porque o bloqueio
   * só em memória sumia ao fechar o app e a pergunta saía sozinha.
   */
  manualOnly?: boolean;
}

export function readPendingBinoMessagesForChat(
  userId: string | null | undefined,
  conversationId: string,
): string[] {
  return readJsonArray(scopedKey(PENDING_V2_PREFIX, userId))
    .filter(
      (item): item is BinoPendingMessage =>
        typeof item === "object" &&
        item !== null &&
        (item as BinoPendingMessage).conversationId === conversationId &&
        typeof (item as BinoPendingMessage).text === "string",
    )
    .map((item) => item.text);
}

export function queueBinoMessageForChat(
  userId: string | null | undefined,
  conversationId: string,
  text: string,
  audio?: BinoAudioPayload,
  messageId?: string,
  options?: {
    /**
     * Envio que estava em andamento e falhou por rede: ele volta
     * para a fila ANTES dos itens da mesma conversa guardados
     * durante a chamada (ids que não estavam na fila no início),
     * sem furar os itens mais antigos que já esperavam.
     */
    queuedBeforeMessageIds?: ReadonlySet<string>;
    /** Volta para a fila já marcada só-manual (limite diário). */
    manualOnly?: boolean;
    /** Identidade legada preservada ao repor a entrada. */
    queueId?: string;
  },
): boolean {
  const pending = readJsonArray(scopedKey(PENDING_V2_PREFIX, userId)).filter(
    (item): item is BinoPendingMessage =>
      typeof item === "object" && item !== null &&
      typeof (item as BinoPendingMessage).text === "string",
  );
  const entry: BinoPendingMessage = {
    conversationId,
    text,
    ...(audio ? { audio } : {}),
    ...(messageId ? { messageId } : {}),
    ...(options?.queueId ? { queueId: options.queueId } : {}),
    ...(options?.manualOnly ? { manualOnly: true } : {}),
  };
  const beforeIds = options?.queuedBeforeMessageIds;
  const insertAt = beforeIds
    ? pending.findIndex((item) => {
        const identity = item.messageId ?? item.queueId;
        return (
          item.conversationId === conversationId &&
          identity !== undefined &&
          !beforeIds.has(identity)
        );
      })
    : -1;
  if (insertAt >= 0) {
    pending.splice(insertAt, 0, entry);
  } else {
    pending.push(entry);
  }
  // Devolve se guardou de verdade: áudio em base64 é grande e o
  // celular pode não ter espaço — quem chama avisa em vez de prometer
  // envio automático de uma pergunta que não foi guardada.
  return writeJsonArray(scopedKey(PENDING_V2_PREFIX, userId), pending);
}

/**
 * Tira da fila só o item que acabou de ser enviado, relendo a fila
 * atual: pergunta guardada enquanto o envio estava na rede não pode
 * ser apagada por uma foto antiga da fila.
 */
export function removePendingBinoMessage(
  userId: string | null | undefined,
  sent: BinoPendingMessage,
): boolean {
  const current = listPendingBinoMessages(userId);
  let index = current.findIndex((item) =>
    sent.messageId
      ? item.messageId === sent.messageId
      : sent.queueId
        ? item.queueId === sent.queueId
        : false,
  );
  if (index < 0 && !sent.messageId) {
    // Identidade não casou (fila mudou entre leituras): volta ao
    // casamento por conteúdo, senão o item já respondido fica na
    // fila e é reenviado na próxima reconexão.
    index = current.findIndex(
      (item) =>
        // Só entrada legada (sem messageId) casa por conteúdo:
        // pergunta nova repetida tem identidade própria e nunca é
        // apagada no lugar da antiga.
        !item.messageId &&
        item.conversationId === sent.conversationId &&
        item.text === sent.text &&
        item.audio?.data === sent.audio?.data,
    );
  }
  if (index >= 0) current.splice(index, 1);
  // Devolve se a remoção foi gravada: se a escrita falhar, quem drena
  // a fila precisa parar em vez de reler e reenviar o mesmo item.
  return writeJsonArray(scopedKey(PENDING_V2_PREFIX, userId), current);
}

/** Marca o item como só-manual (limite diário), gravado na fila. */
export function markPendingBinoMessageManualOnly(
  userId: string | null | undefined,
  target: BinoPendingMessage,
): boolean {
  const current = listPendingBinoMessages(userId);
  const index = current.findIndex((item) =>
    target.messageId
      ? item.messageId === target.messageId
      : target.queueId
        ? item.queueId === target.queueId
        : false,
  );
  if (index < 0) return false;
  current[index] = { ...current[index], manualOnly: true };
  return writeJsonArray(scopedKey(PENDING_V2_PREFIX, userId), current);
}

export function clearPendingBinoMessagesForChat(
  userId: string | null | undefined,
  conversationId: string,
): void {
  const remaining = readJsonArray(scopedKey(PENDING_V2_PREFIX, userId)).filter(
    (item) =>
      !(
        typeof item === "object" &&
        item !== null &&
        (item as BinoPendingMessage).conversationId === conversationId
      ),
  );
  writeJsonArray(scopedKey(PENDING_V2_PREFIX, userId), remaining);
}

export function countPendingBinoMessages(
  userId: string | null | undefined,
): number {
  return readJsonArray(scopedKey(PENDING_V2_PREFIX, userId)).length;
}

export function listPendingBinoMessages(
  userId: string | null | undefined,
): BinoPendingMessage[] {
  const pending = readJsonArray(scopedKey(PENDING_V2_PREFIX, userId)).filter(
    (item): item is BinoPendingMessage =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as BinoPendingMessage).conversationId === "string" &&
      typeof (item as BinoPendingMessage).text === "string",
  );
  // Fila legada sem messageId: cada entrada ganha identidade estável
  // gravada de volta, senão a posição dela some do snapshot de ordem
  // e um retry novo fura a pergunta antiga. Texto não serve de id:
  // a fila aceita perguntas iguais em posições diferentes.
  let changed = false;
  pending.forEach((item, index) => {
    if (!item.messageId && !item.queueId) {
      // Determinístico (posição + conteúdo): se gravar de volta
      // falhar por falta de espaço, a próxima leitura gera o mesmo
      // id e o snapshot de ordem continua casando. Posição separa
      // perguntas iguais em lugares diferentes da fila.
      const seed = `${item.conversationId}|${item.text}|${item.audio?.data ?? ""}`;
      let hash = 0;
      for (let i = 0; i < seed.length; i += 1) {
        hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
      }
      item.queueId = `legado-${index}-${hash.toString(36)}`;
      changed = true;
    }
  });
  if (changed) {
    writeJsonArray(scopedKey(PENDING_V2_PREFIX, userId), pending);
  }
  return pending;
}

export function clearAllBinoConversations(
  userId: string | null | undefined,
): void {
  try {
    localStorage.removeItem(scopedKey(CONVERSATIONS_PREFIX, userId));
    localStorage.removeItem(scopedKey(PENDING_V2_PREFIX, userId));
    localStorage.removeItem(scopedKey(HISTORY_PREFIX, userId));
    localStorage.removeItem(scopedKey(PENDING_PREFIX, userId));
  } catch {
    // Armazenamento indisponível: nada a apagar.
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
    return "Entra na tua conta pra falar comigo.";
  }
  if (/limite_diario|\b429\b/.test(haystack)) {
    return "Tu já falou bastante comigo hoje. Amanhã a gente continua.";
  }
  if (/audio_sem_fala/.test(haystack)) {
    return "Não ouvi fala nesse áudio. Grava de novo, falando perto do celular.";
  }
  if (/audio_muito_longo/.test(haystack)) {
    return "Esse áudio ficou longo demais. Grava um de até 1 minuto.";
  }
  if (/audio_invalido|audio_formato_nao_suportado|audio_so_no_chat/.test(haystack)) {
    return "Não consegui entender esse áudio. Tenta gravar de novo.";
  }
  if (/audio_configuracao/.test(haystack)) {
    return "Não consegui ouvir teu áudio por um problema meu aqui. Tenta digitar a pergunta.";
  }
  if (/audio_indisponivel/.test(haystack)) {
    return "Não consegui ouvir teu áudio agora. Tenta de novo em alguns minutos.";
  }
  if (/ia_nao_configurada|ia_indisponivel|\b503\b/.test(haystack)) {
    return "Tô indisponível no momento. Tenta de novo em alguns minutos.";
  }
  if (/Failed to fetch|NetworkError|Network request failed|sem sinal|offline/i.test(haystack)) {
    return BINO_PENDING_NOTICE;
  }
  return "Não consegui te responder agora. Tenta de novo em alguns minutos.";
}

interface BinoChatResponse {
  ok?: boolean;
  reply?: string;
  /** O que o Bino ouviu no áudio, já sem dado sensível. */
  transcript?: string;
  decision?: string;
  reason?: string;
  reasonCode?: string;
  /** Lançamento proposto junto da resposta; conferido antes de usar. */
  proposal?: unknown;
  /** Registro lançado ao confirmar; conferido antes de usar. */
  record?: unknown;
  alreadySaved?: boolean;
  /** Desfazer de registro que já não existia: já estava desfeito. */
  alreadyUndone?: boolean;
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
 * O `history` é o que o Bino lembra desta conversa: as últimas mensagens
 * vão junto, para ele não tratar cada pergunta como se fosse a primeira.
 * Quando a função devolve "reject" ou "hold" pelas regras, a resposta é o
 * motivo em português — não é erro. Erro de rede ou de servidor vira
 * BinoChatError com mensagem simples.
 */
function isNetworkFailure(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: unknown }).name;
  const message = error instanceof Error ? error.message : "";
  // O SDK do Supabase embrulha a queda de conexão em
  // FunctionsFetchError, cuja mensagem não casa com os padrões de
  // rede do mapBinoChatError — sem isto, cair a conexão no meio do
  // envio não enfileirava a pergunta para quando o sinal voltasse.
  return (
    name === "FunctionsFetchError" ||
    /Failed to fetch|NetworkError|Network request failed/i.test(message)
  );
}

async function invokeBino(
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<BinoChatResponse> {
  let data: BinoChatResponse | null = null;
  let error: unknown = null;

  try {
    const result = await supabase.functions.invoke("bino", { body, signal });
    data = result.data as BinoChatResponse | null;
    error = result.error;
  } catch (error_) {
    error = error_;
  }

  if (error) {
    if (signal?.aborted) {
      throw new BinoChatError(
        "Parei por aqui. Tua pergunta tá guardada, é só tentar de novo quando quiser.",
        "cancelado",
      );
    }
    if (isNetworkFailure(error)) {
      throw new BinoChatError(BINO_PENDING_NOTICE);
    }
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

  if (!data) {
    throw new BinoChatError(mapBinoChatError());
  }
  return data;
}

export interface BinoChatResult {
  reply: string;
  /** Lançamento para o motorista confirmar, quando eu montei um. */
  proposal?: BinoProposal;
}

/**
 * Igual ao `callBinoChat`, mas devolve também o lançamento proposto
 * junto da resposta (despesa, abastecimento ou frete), já conferido.
 * Proposta inválida é ignorada e a resposta segue normal. Quando a
 * regra segura o texto ("reject"/"hold"), nunca vem cartão junto.
 */
export async function callBinoChatWithProposal(
  text: string,
  history: Array<{ role: "user" | "bino"; text: string }> = [],
  signal?: AbortSignal,
): Promise<BinoChatResult> {
  const data = await invokeBino({ role: "chat", text, history }, signal);

  if (data.decision === "reject" || data.decision === "hold") {
    return { reply: data.reason ?? "Não consegui responder isso agora." };
  }

  const proposal = parseBinoProposal(data.proposal);
  const reply = typeof data.reply === "string" ? data.reply.trim() : "";
  if (!reply) {
    // Cartão sem texto não se perde: a frase só aponta para ele.
    if (proposal) {
      return {
        reply: "Montei o lançamento pra ti. Confere aí embaixo e confirma se tiver certo.",
        proposal,
      };
    }
    throw new BinoChatError(mapBinoChatError());
  }
  return proposal ? { reply, proposal } : { reply };
}

export async function callBinoChat(
  text: string,
  history: Array<{ role: "user" | "bino"; text: string }> = [],
  signal?: AbortSignal,
): Promise<string> {
  const { reply } = await callBinoChatWithProposal(text, history, signal);
  return reply;
}

export interface BinoAudioResult {
  reply: string;
  /** O que o Bino ouviu, para mostrar na conversa. */
  transcript: string;
  /** Lançamento para o motorista confirmar, quando eu montei um. */
  proposal?: BinoProposal;
}

/**
 * Envia um áudio para o Bino (papel "chat"): a função transcreve,
 * trata a transcrição como a pergunta e devolve a resposta junto com
 * o que ouviu. Mesmo login, mesmo limite diário e mesma privacidade
 * de uma pergunta digitada. Erro vira BinoChatError em pt-BR simples.
 */
export async function callBinoAudio(
  audio: BinoAudioPayload,
  history: Array<{ role: "user" | "bino"; text: string }> = [],
): Promise<BinoAudioResult> {
  const data = await invokeBino({ role: "chat", audio, history });
  const transcript = typeof data.transcript === "string" ? data.transcript.trim() : "";

  if (data.decision === "reject" || data.decision === "hold") {
    return {
      reply: data.reason ?? "Não consegui responder isso agora.",
      transcript,
    };
  }

  const proposal = parseBinoProposal(data.proposal);
  const reply = typeof data.reply === "string" ? data.reply.trim() : "";
  if (!reply) {
    if (proposal) {
      return {
        reply: "Montei o lançamento pra ti. Confere aí embaixo e confirma se tiver certo.",
        transcript,
        proposal,
      };
    }
    throw new BinoChatError(mapBinoChatError());
  }
  return proposal ? { reply, transcript, proposal } : { reply, transcript };
}

// ---------------------------------------------------------------------------
// Confirmar / desfazer o lançamento do cartão.
// ---------------------------------------------------------------------------
// Lançamento NÃO entra em fila offline: sem sinal, o cartão mostra o
// erro e espera o motorista tocar de novo. Dinheiro não se lança
// sozinho depois, sem ele ver.

// Só vale ANTES do envio (celular já sem sinal, nada foi mandado):
// aí sim dá para afirmar que não lançou. Falha depois de enviar é
// resultado desconhecido (BINO_PROPOSAL_UNKNOWN_NOTICE).
export const BINO_PROPOSAL_OFFLINE_NOTICE =
  "Sem sinal agora, então não lancei nada. Confirma de novo quando o sinal voltar.";

/**
 * Recusas definitivas do servidor: repetir o mesmo lançamento
 * recusaria de novo, então o cartão mostra o motivo em frase
 * própria e não oferece "Tentar de novo".
 */
export const BINO_PROPOSAL_DEFINITIVE_ERRORS: Readonly<Record<string, string>> = {
  viagem_encerrada:
    "Essa viagem já foi encerrada, então não lancei nada nela. Abre uma viagem nova e me pede de novo.",
  viagem_nao_encontrada:
    "Não achei essa viagem na tua conta, então não lancei nada. Abre a viagem e me pede de novo.",
  valor_invalido:
    "Esse valor não serve pra lançar, então não lancei nada. Me fala o valor certinho de novo.",
  categoria_invalida:
    "Essa categoria não existe no app, então não lancei nada. Me pede de novo falando o tipo do gasto.",
};

/**
 * Falha depois do envio sem recusa definitiva do servidor: o
 * lançamento pode ter entrado e a resposta se perdido. O cartão
 * fica sem Cancelar e só oferece tentar de novo. Recusa definitiva
 * e falta de login são respostas do servidor — nada foi lançado.
 */
export function isUncertainBinoProposalError(error_: unknown): boolean {
  if (isDefinitiveBinoProposalError(error_)) return false;
  if (
    error_ instanceof BinoChatError &&
    (error_.reasonCode === "nao_autenticado" ||
      error_.reasonCode === "token_invalido" ||
      // Proposta torta nem chegou a ser enviada.
      error_.reasonCode === "proposta_invalida")
  ) {
    return false;
  }
  return true;
}

export function isDefinitiveBinoProposalError(error_: unknown): boolean {
  return (
    error_ instanceof BinoChatError &&
    error_.reasonCode !== undefined &&
    error_.reasonCode in BINO_PROPOSAL_DEFINITIVE_ERRORS
  );
}

function mapBinoProposalError(
  error_: unknown,
  action: "confirmar" | "desfazer",
): BinoChatError {
  if (error_ instanceof BinoChatError) {
    // Queda de rede no meio da chamada: o invoke traduz para o aviso
    // da fila de perguntas, que aqui seria mentira (nada foi
    // guardado). A idempotencyKey torna o novo toque seguro.
    if (error_.message === BINO_PENDING_NOTICE) {
      // A chamada já tinha sido enviada: o resultado é desconhecido,
      // pode ter gravado/desfeito. Não afirmar o contrário.
      return new BinoChatError(
        action === "confirmar"
          ? BINO_PROPOSAL_UNKNOWN_NOTICE
          : "Sem sinal agora e não sei se desfiz. Tenta de novo quando o sinal voltar — desfazer de novo não quebra nada.",
      );
    }
    if (
      error_.reasonCode !== undefined &&
      error_.reasonCode in BINO_PROPOSAL_DEFINITIVE_ERRORS
    ) {
      return new BinoChatError(
        BINO_PROPOSAL_DEFINITIVE_ERRORS[error_.reasonCode],
        error_.reasonCode,
      );
    }
    if (
      error_.reasonCode === "nao_autenticado" ||
      error_.reasonCode === "token_invalido"
    ) {
      return new BinoChatError(
        "Entra na tua conta pra eu mexer nos teus lançamentos.",
        error_.reasonCode,
      );
    }
  }
  return new BinoChatError(
    action === "confirmar"
      ? BINO_PROPOSAL_UNKNOWN_NOTICE
      : "Não sei se desfiz agora. Tenta de novo em alguns minutos — desfazer de novo não quebra nada.",
    error_ instanceof BinoChatError ? error_.reasonCode : undefined,
  );
}

export interface BinoConfirmResult {
  record: BinoSavedRecord;
  /** Já tinha sido lançado antes (mesma idempotencyKey). */
  alreadySaved: boolean;
}

/**
 * Confirma o lançamento do cartão. Só é chamado pelo toque do
 * motorista em "Confirmar" — nunca sozinho. Confirmar de novo a
 * mesma proposta não lança em dobro: o servidor reconhece a
 * idempotencyKey e devolve o registro que já existe.
 */
export async function confirmBinoProposal(
  proposal: BinoProposal,
): Promise<BinoConfirmResult> {
  const clean = parseBinoProposal(proposal);
  if (!clean) {
    throw new BinoChatError(
      "Esse lançamento veio torto e eu não lancei nada. Me pede de novo, por favor.",
      "proposta_invalida",
    );
  }
  let data: BinoChatResponse;
  try {
    data = await invokeBino({ action: "confirmar_lancamento", proposal: clean });
  } catch (error_) {
    throw mapBinoProposalError(error_, "confirmar");
  }
  const record = parseBinoSavedRecord(data.record);
  if (data.ok !== true || !record) {
    throw new BinoChatError(BINO_PROPOSAL_UNKNOWN_NOTICE);
  }
  return { record, alreadySaved: data.alreadySaved === true };
}

/** Desfaz um lançamento já confirmado, pelo registro guardado. */
export async function undoBinoRecord(record: BinoSavedRecord): Promise<void> {
  const clean = parseBinoSavedRecord(record);
  if (!clean) {
    throw new BinoChatError(
      "Não achei esse lançamento pra desfazer. Confere ele na viagem, por favor.",
    );
  }
  let data: BinoChatResponse;
  try {
    data = await invokeBino({ action: "desfazer_lancamento", record: clean });
  } catch (error_) {
    // Idempotente também no cliente: registro que já não existe
    // (apagado na viagem) já está desfeito, não é erro preso.
    if (
      error_ instanceof BinoChatError &&
      error_.reasonCode === "registro_nao_encontrado"
    ) {
      return;
    }
    throw mapBinoProposalError(error_, "desfazer");
  }
  if (data.ok !== true) {
    throw new BinoChatError(
      "Não sei se desfiz agora. Tenta de novo em alguns minutos — desfazer de novo não quebra nada.",
    );
  }
}

import { addDaysToDateKey, formatDateKeyBR } from "./bino/dates.ts";
import { extractStationName, stationPlacePhrase } from "./bino/station.ts";
import { enforceBinoCopy } from "./bino/copy.ts";
import {
  classifyCancellationText,
  decodeProposalButtonId,
  encodeProposalButtonId,
  proposalPayloadVersion,
} from "./bino/cancel.ts";
export { classifyCancellationText, decodeProposalButtonId, proposalPayloadVersion };
export type WhatsAppMode = "support" | "bino" | "human" | "ambiguous";
export interface WhatsAppInbound {
  id: string; from: string; type: string; text: string;
  /** Botão antigo sem identidade nunca age como texto digitado. */
  source?: "text" | "button" | "media";
  buttonId?: string;
  mediaId?: string; mediaMimeType?: string; mediaSha256?: string;
  /** Epoch em segundos da Meta, para a janela de 24h. */
  timestampSec?: number;
}
export interface WhatsAppButton { id: string; title: string; }

/** Payload interativo oficial da Meta (reply buttons, máx. 3). */
export function buildButtonsPayload(to: string, body: string, buttons: WhatsAppButton[]) {
  return {
    messaging_product: "whatsapp",
    to,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body.slice(0, 1024) },
      action: {
        buttons: buttons.slice(0, 3).map((b) => ({
          type: "reply",
          reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) },
        })),
      },
    },
  };
}

const BUTTON_COMMANDS: Record<string, string> = {
  confirmar: "CONFIRMAR",
  cancelar: "CANCELAR",
  desfazer: "DESFAZER",
  lancamento: "LANÇAMENTO",
  duvida: "DÚVIDA",
  atendimento: "ATENDIMENTO",
  bino: "BINO",
  "lancar no bino": "BINO",
};
export function normalizePhone(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  const withCountry = digits.length === 11 ? `55${digits}` : digits;
  return /^55\d{10,11}$/.test(withCountry) ? withCountry : null;
}
export function normalizeText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g," ").replace(/\s+/g, " ").trim();
}
const HUMAN = /\b(atendimento|humano|pessoa|suporte|problema|cobranca|reembolso|cancelar assinatura|falar com alguem)\b|erro que impede|impede o uso|nao consigo usar/;
const SUPPORT = /^(como|onde|quando|quanto|qual|quais|por que|porque|duvida|ajuda)\b|\b(como funciona|nao consigo|erro|nao abre|nao entra)\b/;
const LAUNCH = /\b(lanca|lance|lancar|registra|registrar|anota|anotar|gastei|paguei|pagar|abasteci|abastecer|despesa|gasto|frete|diesel|pedagio|alimentacao|hospedagem|estacionamento|multa|manutencao)\b/;
export function routeIntent(text: string, linkedCommand: boolean): WhatsAppMode {
  const n = normalizeText(text);
  // Assinatura em qualquer frase natural é atendimento, nunca
  // ambiguidade nova nem descarte da proposta.
  if (classifyCancellationText(text) === "subscription") return "human";
  if (HUMAN.test(n)) return "human";
  const support = SUPPORT.test(n);
  const launch = LAUNCH.test(n) && /\d/.test(n);
  if (support && launch) return "ambiguous";
  if (launch) return linkedCommand ? "bino" : "support";
  if (support) return "support";
  return linkedCommand ? "ambiguous" : "support";
}
export function extractLinkCode(text: string): string | null {
  const m = normalizeText(text).match(/\bvincular\s+(\d{6})\b/);
  return m?.[1] ?? null;
}
export function isConfirm(text: string): boolean { return /^(confirmar|confirma|sim|isso|ok|pode lancar)$/.test(normalizeText(text)); }
export function isCancel(text: string): boolean {
  return classifyCancellationText(text) === "withdrawal" ||
    normalizeText(text) === "nao";
}
export function isUndo(text: string): boolean { return /^(desfazer|desfaz|apaga o ultimo|remove o ultimo)$/.test(normalizeText(text)); }
/**
 * Hash SHA-256 como a Meta entrega: base64 padrão de 32 bytes.
 * Hex de 64 caracteres também é aceito por compatibilidade.
 * Qualquer outro formato vira undefined e nunca é comparado.
 */
export function normalizeMetaSha256(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (/^[0-9a-f]{64}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^[A-Za-z0-9+/]{43}=$/.test(trimmed)) {
    try {
      const raw = atob(trimmed);
      if (raw.length !== 32) return undefined;
      return [...raw]
        .map((char) => char.charCodeAt(0).toString(16).padStart(2, "0"))
        .join("");
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function parseMetaWebhook(payload: unknown): WhatsAppInbound[] {
  const out: WhatsAppInbound[] = [];
  const entries = (payload as {entry?: unknown[]})?.entry ?? [];
  for (const entry of entries) {
    const changes = (entry as {changes?: unknown[]})?.changes ?? [];
    for (const change of changes) {
      const messages = ((change as {value?: {messages?: unknown[]}})?.value?.messages) ?? [];
      for (const raw of messages) {
        const m = raw as Record<string, unknown>;
        const from = normalizePhone(String(m.from ?? ""));
        if (!from || typeof m.id !== "string") continue;
        const textObj = m.text as {body?: unknown} | undefined;
        const button = m.button as {text?: unknown; payload?: unknown} | undefined;
        const interactive = m.interactive as {button_reply?: {title?: unknown; id?: unknown}; list_reply?: {title?: unknown; id?: unknown}} | undefined;
        const type = String(m.type ?? "unknown");
        const media = (type === "audio" || type === "image")
          ? m[type] as { id?: unknown; mime_type?: unknown; caption?: unknown; sha256?: unknown } | undefined
          : undefined;
        const buttonIdRaw = button?.payload ?? interactive?.button_reply?.id ??
          interactive?.list_reply?.id;
        const buttonId = typeof buttonIdRaw === "string"
          ? buttonIdRaw.slice(0, 256)
          : undefined;
        const rawText = String(textObj?.body ?? media?.caption ?? button?.payload ?? button?.text ?? interactive?.button_reply?.id ?? interactive?.button_reply?.title ?? interactive?.list_reply?.id ?? interactive?.list_reply?.title ?? "").slice(0, 4000);
        const key = normalizeText(rawText);
        const text = Object.prototype.hasOwnProperty.call(BUTTON_COMMANDS, key) ? BUTTON_COMMANDS[key] : rawText;
        out.push({
          id: m.id, from, type, text,
          source: buttonId !== undefined || button || interactive
            ? "button"
            : media
            ? "media"
            : "text",
          ...(buttonId !== undefined ? { buttonId } : {}),
          ...(Number.isFinite(Number(m.timestamp)) && Number(m.timestamp) > 0
            ? { timestampSec: Number(m.timestamp) }
            : {}),
          mediaId: typeof media?.id === "string" ? media.id : undefined,
          mediaMimeType: typeof media?.mime_type === "string" ? media.mime_type : undefined,
          mediaSha256: normalizeMetaSha256(media?.sha256),
        });
      }
    }
  }
  return out;
}
export async function verifyMetaSignature(raw: string, header: string | null, secret: string): Promise<boolean> {
  if (!header?.startsWith("sha256=") || !secret) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw));
  const hex = [...new Uint8Array(sig)].map(b=>b.toString(16).padStart(2,"0")).join("");
  const given = header.slice(7).toLowerCase();
  if (given.length !== hex.length) return false;
  let diff = 0; for (let i=0;i<hex.length;i++) diff |= hex.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
export function supportReply(text: string): string {
  return enforceBinoCopy(supportReplyInner(text));
}
function supportReplyInner(text: string): string {
  const n = normalizeText(text);
  if (isGreetingOnly(text)) return "Opa, e aí? Sou o Bino, seu copiloto aqui no Space Truck. Posso explicar a fila do acesso antecipado, ajudar você a vincular sua conta ou chamar atendimento. O que você precisa agora?";
  if (/\b(fila|acesso|entrar|liberacao|lote|cadastro|baixar|download)\b/.test(n)) return "Opa. O Space Truck está em acesso antecipado, com liberação em lotes por ordem de chegada. Você entra na fila pelo cadastro em spacetruckapp.com e recebe o aviso quando chegar a sua vez.";
  if (/\b(plano|command|orbit|preco|valor|custa|custo|pagar|assinatura)\b/.test(n)) return "Opa. Nessa fase de acesso antecipado, você não paga para entrar na fila. Os planos pagos ainda não estão à venda, e nenhum preço será cobrado sem aviso antes.";
  if (/\b(vincular|telefone|whatsapp|codigo)\b/.test(n)) return "Opa. Para vincular, abra Configurações no aplicativo, entre em Bino no WhatsApp e gere o código. Depois envie aqui a mensagem pronta com esse código. Nunca envie senha, CPF, placa ou código de login.";
  if (/\b(o que|como funciona|serve|faz|ajuda|duvida)\b/.test(n)) return "Opa. O Space Truck ajuda você a controlar a viagem, os fretes, o diesel e as despesas para enxergar quanto sobrou no fim do trecho. Se quiser, eu explico como entrar na fila do acesso antecipado.";
  return "Opa. Posso explicar a fila do acesso antecipado, ajudar você a vincular sua conta ou chamar atendimento. Se preferir uma pessoa, responda ATENDIMENTO.";
}

export const MAX_WHATSAPP_MEDIA_BYTES = 2_000_000;
const AUDIO_MIMES = new Set(["audio/ogg","audio/opus","audio/mp4","audio/mpeg","audio/aac","audio/wav","audio/flac","audio/webm","audio/m4a"]);
const IMAGE_MIMES = new Set(["image/jpeg","image/png","image/webp"]);
export function validateMediaMeta(kind: "audio" | "image", mimeType: unknown, fileSize: unknown): string | null {
  const mime = String(mimeType ?? "").split(";")[0].trim().toLowerCase();
  if (!(kind === "audio" ? AUDIO_MIMES : IMAGE_MIMES).has(mime)) return null;
  const size = Number(fileSize);
  if (fileSize == null || fileSize === "" || !Number.isFinite(size) || size <= 0 || size > MAX_WHATSAPP_MEDIA_BYTES) return null;
  return mime;
}
export type MediaGate = "human" | "support" | "download";
export function mediaGate(linkedCommand: boolean, humanActive: boolean, caption: string): MediaGate {
  if (humanActive || routeIntent(caption, linkedCommand) === "human") return "human";
  return linkedCommand ? "download" : "support";
}

export const VISITOR_DAILY_LIMIT = 20;
export function isGreetingOnly(text: string): boolean {
  return /^(oi|ola|bom dia|boa tarde|boa noite)$/.test(normalizeText(text));
}
export interface WhatsAppProposal {
  kind: "despesa" | "abastecimento" | "frete";
  idempotencyKey: string; version?: number; tripId: string; tripLabel: string; value: number; date: string;
  category?: string; categoryLabel?: string; description?: string;
  station?: string; liters?: number; fullTank?: boolean; kmCurrent?: number;
  origin?: string; destination?: string;
  informed?: Record<string, boolean>;
}
const CATEGORIES: Record<string, [string, string]> = {
  pedagio: ["pedagio", "Pedágio"], estacionamento: ["estacionamento", "Estacionamento"],
  alimentacao: ["alimentacao", "Alimentação"], almoco: ["alimentacao", "Alimentação"],
  janta: ["alimentacao", "Alimentação"], cafe: ["alimentacao", "Alimentação"],
  comida: ["alimentacao", "Alimentação"], restaurante: ["alimentacao", "Alimentação"], lanche: ["alimentacao", "Alimentação"], marmita: ["alimentacao", "Alimentação"], hospedagem: ["hospedagem", "Hospedagem"],
  hotel: ["hospedagem", "Hospedagem"], multa: ["multa", "Multa"],
  manutencao: ["manutencao", "Manutenção"], oficina: ["manutencao", "Manutenção"],
  pneu: ["manutencao", "Manutenção"], oleo: ["manutencao", "Manutenção"], borracharia: ["manutencao", "Manutenção"], mecanica: ["manutencao", "Manutenção"],
};
function money(text: string): number | null {
  const explicit = text.match(/r\$\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/i);
  const candidates = explicit ? [explicit[1]] : [...text.matchAll(/(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(\s*(?:l|litros?|km|quilometros?)\b)?/gi)]
    .filter((m) => !m[2] && !/(?:km(?: atual)?|painel)\s*(?:de\s*|em\s*)?$/i.test(text.slice(0, m.index)))
    .map((m) => m[1]);
  if (!candidates.length) return null;
  const v = Number(candidates[0].replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", "."));
  return Number.isFinite(v) && v > 0 && v <= 1_000_000 ? Math.round(v * 100) / 100 : null;
}
function dateFrom(text: string, today: string): string {
  const n = normalizeText(text);
  if (/\banteontem\b/.test(n)) return addDaysToDateKey(today, -2);
  if (/\bontem\b/.test(n)) return addDaysToDateKey(today, -1);
  if (/\bamanha\b/.test(n)) return addDaysToDateKey(today, 1);
  return today;
}
export function parseWhatsAppProposal(text: string, tripId: string, today: string): WhatsAppProposal | null {
  const n = normalizeText(text); const value = money(text);
  if (value === null) return null;
  const base = { idempotencyKey: crypto.randomUUID(), version: 1, tripId, tripLabel: "Viagem aberta", value, date: dateFrom(text, today) };
  if (/\b(diesel|abastec\w*|combustivel)\b/.test(n)) {
    const liters = Number(text.match(/(\d+(?:[.,]\d+)?)\s*(?:l|litros?)\b/i)?.[1]?.replace(",", "."));
    const km = Number(text.match(/(?:km(?: atual)?\s*(?:de\s*)?|painel\s*(?:em\s*)?)(\d{1,3}(?:\.\d{3})+|\d{3,7})\b/i)?.[1]?.replace(/\./g, ""));
    const fullTank = /parcial|nao encheu|nao completou/.test(n) ? false : /tanque cheio|encheu|completou/.test(n) ? true : undefined;
    const station = extractStationName(text);
    return { ...base, kind: "abastecimento", station, liters: liters > 0 ? liters : undefined,
      kmCurrent: km > 0 && km <= 9_999_999 ? km : 0, fullTank: fullTank ?? false,
      informed: { station: Boolean(station), liters: liters > 0, kmCurrent: km > 0 && km <= 9_999_999, fullTank: fullTank !== undefined } };
  }
  if (/\bfrete\b/.test(n)) {
    const route = text.replace(/(?:r\$\s*)?\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|(?:r\$\s*)?\d+(?:[.,]\d{1,2})?/gi," ").match(/\bde\s+(.+?)\s+(?:para|pra|ate)\s+(.+?)(?:[.!?]|$)/i);
    const origin = route?.[1]?.trim().replace(/^de\s+/i,""); const destination = route?.[2]?.trim();
    return { ...base, kind: "frete", origin: origin || "Não informado", destination: destination || "Não informado",
      informed: { origin: Boolean(origin), destination: Boolean(destination) } };
  }
  const categoryHits = Object.keys(CATEGORIES).flatMap((k) => [...n.matchAll(new RegExp(`\\b${k}\\b`, "g"))].map((m) => ({ k, index: m.index ?? 0 })))
    .filter(({ index }) => !/nao foi\s*$/.test(n.slice(Math.max(0, index - 12), index)))
    .sort((a, b) => a.index - b.index);
  const key = categoryHits.at(-1)?.k;
  if (!key && !/\b(gastei|paguei|despesa|gasto)\b/.test(n)) return null;
  const [category, categoryLabel] = key ? CATEGORIES[key] : ["outros", "Outros"];
  return { ...base, kind: "despesa", category, categoryLabel };
}
export function proposalSummary(p: WhatsAppProposal): string {
  const value = p.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const date = formatDateKeyBR(p.date);
  const parts: string[] = [];
  if (p.kind === "despesa") parts.push(`${(p.categoryLabel ?? "Despesa").toLowerCase()} de ${value}`);
  if (p.kind === "abastecimento") {
    parts.push(`diesel de ${value}`);
    if (p.informed?.liters && p.liters) parts.push(`${String(p.liters).replace(".", ",")} litros`);
    if (p.informed?.fullTank) parts.push(p.fullTank ? "tanque cheio" : "tanque parcial");
    if (p.informed?.kmCurrent && p.kmCurrent) parts.push(`quilômetro ${p.kmCurrent.toLocaleString("pt-BR")}`);
    if (p.station) parts.push(stationPlacePhrase(p.station));
  }
  if (p.kind === "frete") {
    parts.push(`frete de ${value}`);
    if (p.informed?.origin && p.informed?.destination) parts.push(`de ${p.origin} para ${p.destination}`);
    else if (p.informed?.origin) parts.push(`saindo de ${p.origin}`);
    else if (p.informed?.destination) parts.push(`para ${p.destination}`);
  }
  parts.push(`em ${date}`, "na viagem aberta");
  return enforceBinoCopy(`Montei assim: ${parts.join(", ")}. Confirma pra eu salvar?`, { hasCard: true });
}
export function applyProposalCorrection(p: WhatsAppProposal, text: string, today: string): WhatsAppProposal | null {
  const n = normalizeText(text); const next: WhatsAppProposal = { ...p, informed: { ...(p.informed ?? {}) } };
  let changed = false;
  if (/\b(era|troca|corrige|muda|na verdade|foi)\b/.test(n)) {
    const value = money(text);
    if (value !== null) { next.value = value; changed = true; }
  }
  const categoryHits = Object.keys(CATEGORIES).flatMap((k) => [...n.matchAll(new RegExp(`\\b${k}\\b`, "g"))].map((m) => ({ k, index: m.index ?? 0 })))
    .filter(({ index }) => !/nao foi\s*$/.test(n.slice(Math.max(0, index - 12), index)))
    .sort((a, b) => a.index - b.index);
  const key = categoryHits.at(-1)?.k;
  if (key && next.kind === "despesa" && /\b(troca|corrige|muda|nao foi|foi)\b/.test(n)) {
    [next.category, next.categoryLabel] = CATEGORIES[key]; changed = true;
  }
  if (/\b(hoje|ontem|anteontem|amanha)\b/.test(n) && /\b(foi|troca|corrige|muda)\b/.test(n)) {
    next.date = dateFrom(text, today); changed = true;
  }
  const station = extractStationName(text);
  if (next.kind === "abastecimento" && station) { next.station = station; next.informed!.station = true; changed = true; }
  const liters = Number(text.match(/(\d+(?:[.,]\d+)?)\s*(?:l|litros?)\b/i)?.[1]?.replace(",", "."));
  if (next.kind === "abastecimento" && liters > 0) { next.liters = liters; next.informed!.liters = true; changed = true; }
  const km = Number(text.match(/(?:km(?: atual)?\s*(?:de\s*)?|painel\s*(?:em\s*)?)(\d{1,3}(?:\.\d{3})+|\d{3,7})\b/i)?.[1]?.replace(/\./g, ""));
  if (next.kind === "abastecimento" && km > 0 && km <= 9_999_999) { next.kmCurrent = km; next.informed!.kmCurrent = true; changed = true; }
  if (next.kind === "abastecimento" && !/parcial|nao encheu|nao completou/.test(n) && /tanque cheio|encheu|completou/.test(n)) { next.fullTank = true; next.informed!.fullTank = true; changed = true; }
  if (next.kind === "abastecimento" && /parcial|nao encheu/.test(n)) { next.fullTank = false; next.informed!.fullTank = true; changed = true; }
  const route = text.replace(/(?:r\$\s*)?\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|(?:r\$\s*)?\d+(?:[.,]\d{1,2})?/gi," ").match(/\bde\s+(.+?)\s+(?:para|pra|ate)\s+(.+?)(?:[.!?]|$)/i);
  if (next.kind === "frete" && route) {
    next.origin = route[1].trim().replace(/^de\s+/i,""); next.destination = route[2].trim();
    next.informed!.origin = true; next.informed!.destination = true; changed = true;
  }
  if (!changed) return null;
  // Correção sobe a versão: botão do cartão anterior fica antigo
  // mesmo com a mesma chave.
  next.version = proposalPayloadVersion(p as unknown as Record<string, unknown>) + 1;
  return next;
}

/** Botões do cartão com chave e versão, nunca genéricos. */
export function proposalButtons(p: WhatsAppProposal): WhatsAppButton[] {
  const version = proposalPayloadVersion(p as unknown as Record<string, unknown>);
  return [
    { id: encodeProposalButtonId("confirm", p.idempotencyKey, version), title: "Confirmar" },
    { id: encodeProposalButtonId("cancel", p.idempotencyKey, version), title: "Cancelar" },
  ];
}

export interface WhatsAppPendingState {
  pending?: WhatsAppProposal | null;
  pendingValid: boolean;
  ambiguous?: string | null;
  ambiguousValid: boolean;
}
export type WhatsAppCancellationDecision =
  | { kind: "confirm-current" }
  | { kind: "cancel-current" }
  | { kind: "stale-button"; clearExpired: boolean }
  | { kind: "clear-all" }
  | { kind: "preserve-negated" }
  | { kind: "confirm-typed" }
  | { kind: "confirm-expired" }
  | { kind: "cancel-typed" }
  | { kind: "bypass-collection" }
  | { kind: "none" };

/**
 * Decisão pura do portão 5.0 no WhatsApp. O webhook só executa:
 * botão antigo nunca age no atual, desistência pura limpa tudo,
 * assinatura/negação/mista não são sequestradas.
 */
export function whatsappCancellationDecision(
  msg: WhatsAppInbound,
  state: WhatsAppPendingState,
  linkedCommand: boolean,
): WhatsAppCancellationDecision {
  const pending = state.pending ?? null;
  const ambiguous = state.ambiguous ?? null;
  const hasState = Boolean(pending || ambiguous);
  const buttonRef = msg.source === "button"
    ? decodeProposalButtonId(msg.buttonId ?? msg.text)
    : null;
  const legacyButton = msg.source === "button" &&
    ["confirmar", "cancelar"].includes((msg.buttonId ?? "").toLowerCase());
  if (buttonRef || legacyButton) {
    if (
      buttonRef && pending && state.pendingValid && linkedCommand &&
      buttonRef.idempotencyKey === pending.idempotencyKey.toLowerCase() &&
      buttonRef.version ===
        proposalPayloadVersion(pending as unknown as Record<string, unknown>)
    ) {
      return {
        kind: buttonRef.action === "confirm"
          ? "confirm-current"
          : "cancel-current",
      };
    }
    if (!hasState && !linkedCommand) return { kind: "none" };
    return {
      kind: "stale-button",
      // Só limpa vencido quando nenhum estado válido coexiste:
      // botão antigo nunca apaga proposta/coleta atual válida.
      clearExpired: Boolean(
        ((pending && !state.pendingValid) ||
          (ambiguous && !state.ambiguousValid)) &&
          !state.pendingValid && !state.ambiguousValid,
      ),
    };
  }
  if (msg.type !== "text" && !(msg.type === "image" && msg.text)) {
    return { kind: "none" };
  }
  const kind = classifyCancellationText(msg.text);
  if (kind === "subscription") {
    // Não consome a coleta como resposta: cai no atendimento
    // humano preservando proposta/coleta/ambiguidade.
    return state.ambiguousValid && ambiguous?.startsWith("WA_COLETA:")
      ? { kind: "bypass-collection" }
      : { kind: "none" };
  }
  if (kind === "negated") {
    // Sem vínculo e sem pendência, cai no fluxo do visitante e no
    // teto diário dele: repetir "não cancela" não fura o limite.
    return hasState || linkedCommand
      ? { kind: "preserve-negated" }
      : { kind: "none" };
  }
  if (kind === "withdrawal" && (hasState || linkedCommand)) {
    if (msg.type === "image" && !hasState) return { kind: "none" };
    return { kind: "clear-all" };
  }
  if (pending && linkedCommand && msg.type === "text" && isConfirm(msg.text)) {
    return { kind: state.pendingValid ? "confirm-typed" : "confirm-expired" };
  }
  if (
    pending && state.pendingValid && linkedCommand && msg.type === "text" &&
    isCancel(msg.text)
  ) {
    return { kind: "cancel-typed" };
  }
  if (
    kind === "mixed" && state.ambiguousValid &&
    ambiguous?.startsWith("WA_COLETA:") &&
    /\b(gastei|paguei|abasteci|lanca|lance|lancar|registra|registrar|anota|anotar)\b/i
      .test(msg.text.normalize("NFD").replace(/[\u0300-\u036f]/g, ""))
  ) {
    return { kind: "bypass-collection" };
  }
  return { kind: "none" };
}

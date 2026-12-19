export type WhatsAppMode = "support" | "bino" | "human" | "ambiguous";
export interface WhatsAppInbound {
  id: string; from: string; type: string; text: string;
  mediaId?: string; mediaMimeType?: string;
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
const HUMAN = /\b(atendimento|humano|pessoa|suporte|problema|cobranca|reembolso|cancelar assinatura|falar com alguem)\b/;
const SUPPORT = /^(como|onde|quando|quanto|qual|quais|por que|porque|duvida|ajuda)\b|\b(como funciona|nao consigo|erro|nao abre|nao entra)\b/;
const LAUNCH = /\b(lanca|lance|lancar|registra|registrar|anota|anotar|gastei|paguei|pagar|abasteci|abastecer|despesa|gasto|frete|diesel|pedagio|alimentacao|hospedagem|estacionamento|multa|manutencao)\b/;
export function routeIntent(text: string, linkedCommand: boolean): WhatsAppMode {
  const n = normalizeText(text);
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
export function isCancel(text: string): boolean { return /^(cancelar|cancela|nao|deixa pra la|esquece)$/.test(normalizeText(text)); }
export function isUndo(text: string): boolean { return /^(desfazer|desfaz|apaga o ultimo|remove o ultimo)$/.test(normalizeText(text)); }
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
          ? m[type] as { id?: unknown; mime_type?: unknown; caption?: unknown } | undefined
          : undefined;
        const rawText = String(textObj?.body ?? media?.caption ?? button?.payload ?? button?.text ?? interactive?.button_reply?.id ?? interactive?.button_reply?.title ?? interactive?.list_reply?.id ?? interactive?.list_reply?.title ?? "").slice(0, 4000);
        const key = normalizeText(rawText);
        const text = Object.prototype.hasOwnProperty.call(BUTTON_COMMANDS, key) ? BUTTON_COMMANDS[key] : rawText;
        out.push({
          id: m.id, from, type, text,
          mediaId: typeof media?.id === "string" ? media.id : undefined,
          mediaMimeType: typeof media?.mime_type === "string" ? media.mime_type : undefined,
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
  const n = normalizeText(text);
  if (/\b(fila|acesso|entrar|liberacao|lote)\b/.test(n)) return "A fila do acesso antecipado libera em lotes, por ordem de chegada. Teu número não muda e ninguém fura a fila. Se quiser uma pessoa, responde ATENDIMENTO.";
  if (/\b(plano|command|orbit|preco|valor)\b/.test(n)) return "Os planos ainda não estão à venda. O Bino no WhatsApp para lançamentos é recurso do Command quando ele abrir. Se quiser uma pessoa, responde ATENDIMENTO.";
  if (/\b(vincular|telefone|whatsapp)\b/.test(n)) return "Pra vincular, gera o código no app e manda aqui: VINCULAR 123456. Nunca manda senha, CPF, placa ou código de login.";
  return "Opa, e aí? Posso tirar dúvida do Space Truck. Se for lançamento da viagem, precisa conta Command vinculada. Pra falar com pessoa, responde ATENDIMENTO.";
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

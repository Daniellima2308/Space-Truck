// Adaptador fino do WhatsApp sobre o núcleo canônico (Passo 5.2).
//
// Aqui só mora tradução de canal, sem regra de negócio nova:
// lista fechada de usuários Command que entram no canônico,
// formatação Markdown -> WhatsApp e botões de cartão com chave e
// versão. Conversa, proposta, confirmação, telemetria e teto
// diário são do núcleo (processBinoTurn, canal whatsapp); quem
// está fora da lista segue no fluxo legado intacto.

import {
  decodeProposalButtonId,
  encodeProposalButtonId,
  proposalPayloadVersion,
} from "./bino/cancel.ts";
import type { WhatsAppButton } from "./whatsapp.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Lista fechada (canário) de user_ids Command no canônico, vinda
 * de WHATSAPP_CANONICAL_USER_IDS (UUIDs separados por vírgula).
 * Vazia ou torta = ninguém entra; nunca abre para todo Command
 * por acidente de configuração.
 */
export function parseCanonicalAllowlist(raw: string): Set<string> {
  const out = new Set<string>();
  for (const part of raw.split(",")) {
    const id = part.trim().toLowerCase();
    if (UUID_PATTERN.test(id)) out.add(id);
  }
  return out;
}

export function isCanonicalAllowlisted(
  allowlist: Set<string>,
  userId: string | null | undefined,
): boolean {
  return Boolean(userId && allowlist.has(userId.toLowerCase()));
}

/**
 * Markdown do núcleo -> formatação do WhatsApp. Negrito de
 * asterisco duplo vira simples, título vira negrito, link vira
 * texto e endereço, tabela vira linha corrida e cerca de código
 * some mantendo o conteúdo. Nada de HTML vaza para a conversa.
 */
export function formatWhatsAppText(text: string): string {
  let out = text.replace(/\r\n/g, "\n");
  out = out.replace(/```[a-zA-Z0-9_-]*\n?/g, "");
  out = out.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  out = out.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "$1: $2");
  out = out.replace(/^#{1,6}\s+(.+)$/gm, "*$1*");
  out = out.replace(/\*\*([^*]+)\*\*/g, "*$1*");
  out = out.replace(/__([^_]+)__/g, "*$1*");
  out = out.replace(/~~([^~]+)~~/g, "~$1~");
  out = out.replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, "");
  out = out.replace(
    /^\s*\|(.+)\|\s*$/gm,
    (_m, row: string) =>
      row.split("|").map((cell) => cell.trim()).filter(Boolean).join(" · "),
  );
  out = out.replace(/<[^>]+>/g, "");
  out = out.replace(/\n{3,}/g, "\n\n");
  return out.trim();
}

export type CanonicalCardKind = "proposal" | "batch" | "skill";

export interface CanonicalCardRef {
  kind: CanonicalCardKind;
  idempotencyKey: string;
  version: number;
}

function cardRef(
  kind: CanonicalCardKind,
  value: unknown,
): CanonicalCardRef | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const key = record.idempotencyKey;
  if (typeof key !== "string" || !UUID_PATTERN.test(key)) return null;
  return {
    kind,
    idempotencyKey: key.toLowerCase(),
    version: proposalPayloadVersion(record),
  };
}

/** Cartão pendente do payload do núcleo, se houver. */
export function canonicalCardFromPayload(
  payload: Record<string, unknown>,
): CanonicalCardRef | null {
  return cardRef("proposal", payload.proposal) ??
    cardRef("batch", payload.batchProposal) ??
    cardRef("skill", payload.skillProposal);
}

/**
 * Botões confirmar/cancelar com chave e versão do cartão, no
 * mesmo formato que o portão 5.0 já decodifica. Título dentro
 * dos 20 caracteres e id dentro dos 256 da Meta.
 */
export function canonicalCardButtons(card: CanonicalCardRef): WhatsAppButton[] {
  return [
    {
      id: encodeProposalButtonId("confirm", card.idempotencyKey, card.version),
      title: "Confirmar",
    },
    {
      id: encodeProposalButtonId("cancel", card.idempotencyKey, card.version),
      title: "Cancelar",
    },
  ];
}

const UNDO_TABLES = new Set(["expenses", "fuelings", "freights"]);

/**
 * Botão desfazer depois de salvar. Lançamento único carrega
 * tabela e id; lote e habilidade carregam a chave do cartão e o
 * adaptador reidrata os registros do pendente canônico resolvido,
 * sem inventar dado no botão.
 */
export function canonicalUndoButtons(
  payload: Record<string, unknown>,
  confirmedCard: CanonicalCardRef | null,
): WhatsAppButton[] {
  const record = payload.record as Record<string, unknown> | undefined;
  if (
    record && typeof record.table === "string" &&
    UNDO_TABLES.has(record.table) &&
    typeof record.id === "string" && UUID_PATTERN.test(record.id)
  ) {
    return [{
      id: `undo:${record.table}:${record.id.toLowerCase()}`,
      title: "Desfazer",
    }];
  }
  if (Array.isArray(payload.records) && confirmedCard?.kind === "batch") {
    return [{
      id: `undobatch:${confirmedCard.idempotencyKey}`,
      title: "Desfazer",
    }];
  }
  if (
    record?.table === "trips" && typeof record.id === "string" &&
    UUID_PATTERN.test(record.id) && confirmedCard?.kind === "skill"
  ) {
    return [{
      id: `undoskill:${confirmedCard.idempotencyKey}`,
      title: "Desfazer",
    }];
  }
  return [];
}

export type CanonicalButtonAction =
  | { kind: "confirm" | "cancel"; idempotencyKey: string; version: number }
  | { kind: "undo"; table: string; id: string }
  | { kind: "undobatch" | "undoskill"; idempotencyKey: string };

/** Decodifica botão do adaptador; botão desconhecido não age. */
export function decodeCanonicalButtonId(
  buttonId: string | undefined,
): CanonicalButtonAction | null {
  if (!buttonId) return null;
  const card = decodeProposalButtonId(buttonId);
  if (card) {
    return {
      kind: card.action,
      idempotencyKey: card.idempotencyKey,
      version: card.version,
    };
  }
  const undo = buttonId.trim().match(
    /^undo:(expenses|fuelings|freights):([0-9a-f-]{36})$/i,
  );
  if (undo && UUID_PATTERN.test(undo[2])) {
    return {
      kind: "undo",
      table: undo[1].toLowerCase(),
      id: undo[2].toLowerCase(),
    };
  }
  const batch = buttonId.trim().match(
    /^(undobatch|undoskill):([0-9a-f-]{36})$/i,
  );
  if (batch && UUID_PATTERN.test(batch[2])) {
    return {
      kind: batch[1].toLowerCase() as "undobatch" | "undoskill",
      idempotencyKey: batch[2].toLowerCase(),
    };
  }
  return null;
}

/**
 * Texto público do adaptador quando a mídia chega de quem já
 * está na lista fechada: nesta fatia mídia não baixa, não passa
 * por IA e não cai no legado. O aviso é honesto e curto.
 */
export const CANONICAL_MEDIA_NOTICE =
  "Recebi sua mídia. Nesta etapa eu ainda não leio áudio nem foto por aqui, então nada foi salvo. Envie o lançamento por texto que eu monto a proposta para você confirmar.";

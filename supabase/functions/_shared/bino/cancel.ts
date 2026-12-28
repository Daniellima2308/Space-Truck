// Portão determinístico de desistência do Bino (PR 5.0).
//
// Cancelar proposta, coleta ou ambiguidade é decisão de estado, não
// conversa livre: o código reconhece somente a desistência pura e
// limpa o pendente sem chamar modelo. Frase com outro pedido junto
// (editar, lançar outra coisa, cancelar assinatura) nunca é
// sequestrada por este portão.

import { normalizeForRules } from "./rules.ts";

export type CancellationTextKind =
  | "withdrawal"
  | "subscription"
  | "negated"
  | "mixed"
  | "none";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function clean(text: string): string {
  return normalizeForRules(text)
    .replace(/[.!?]+$/g, "")
    .replace(/,/g, " , ")
    .replace(/\s+/g, " ")
    .trim();
}

const WITHDRAWAL_CORE =
  "(?:cancela|cancelar|cancelado|desiste|desistir|deixa pra la|deixa para la|esquece isso|esquece|nao quero mais|para com isso|nao confirma|nao confirmar|nao lanca|nao lancar)";
const WITHDRAWAL_OBJECT =
  "(?:disso|dessa|desse|isso|esse|essa|esse lancamento|essa proposta|esse cartao|essa coleta|o lancamento|a proposta|o cartao|a coleta|tudo)?";
const PURE_WITHDRAWAL = new RegExp(
  `^(?:por favor\\s*,?\\s*)?(?:pode\\s+)?${WITHDRAWAL_CORE}(?:\\s+${WITHDRAWAL_OBJECT})?(?:\\s*(?:,|e)\\s*(?:pode\\s+)?${WITHDRAWAL_CORE}(?:\\s+${WITHDRAWAL_OBJECT})?)*(?:\\s*,?\\s*por favor)?$`,
);

const EDIT_OR_NEW_LAUNCH =
  /\b(corrige|corrigir|troca|trocar|muda|mudar|altera|alterar|edita|editar|lanca|lance|lancar|registra|registre|registrar|anota|anote|anotar|adiciona|adicione|adicionar|coloca|coloque|colocar|bota|bote|botar|gastei|paguei|abasteci)\b|\br\$\s*\d|\b\d+(?:[.,]\d+)?\s*(?:reais|litros?|km)\b/;

export function classifyCancellationText(
  text: string,
): CancellationTextKind {
  const normalized = clean(text);
  if (!normalized) return "none";

  // Assinatura é atendimento/cobrança, nunca descarte da proposta.
  if (
    /\b(cancela|cancelar|cancelamento)\b[^.?!]*\bassinatura\b/.test(
      normalized,
    ) ||
    /\bassinatura\b[^.?!]*\b(cancela|cancelar|cancelamento)\b/.test(
      normalized,
    )
  ) {
    return "subscription";
  }

  // Pergunta sobre como cancelar não é ordem de cancelar.
  if (/^(como|onde|quando|qual|quais|por que|porque)\b/.test(normalized)) {
    return "none";
  }

  const hasWithdrawalSignal = new RegExp(`\\b${WITHDRAWAL_CORE}\\b`).test(
    normalized,
  );
  if (!hasWithdrawalSignal) return "none";

  // "não cancela" preserva o estado. Já "não confirma"/"não lança"
  // são a própria desistência pura tratada abaixo.
  const negatedCancel =
    /\bnao\s+(?:e\s+pra\s+|e\s+para\s+)?(?:cancela|cancelar|desiste|desistir)\b/
      .test(normalized);
  if (negatedCancel) {
    return EDIT_OR_NEW_LAUNCH.test(normalized) ? "mixed" : "negated";
  }

  if (PURE_WITHDRAWAL.test(normalized)) return "withdrawal";

  // Edição ou lançamento novo junto torna a frase mista. Objeto
  // externo ("cancela a multa") não é desistência da proposta.
  return EDIT_OR_NEW_LAUNCH.test(normalized) ? "mixed" : "none";
}

export function isPureWithdrawal(text: string): boolean {
  return classifyCancellationText(text) === "withdrawal";
}

export type ProposalButtonAction = "confirm" | "cancel";

export interface ProposalButtonRef {
  action: ProposalButtonAction;
  idempotencyKey: string;
  version: number;
}

/**
 * Identidade completa do botão de um cartão. A chave separa um
 * cartão do outro e a versão separa correções do mesmo cartão;
 * botão antigo sem os dois nunca age sobre o pendente atual.
 */
export function encodeProposalButtonId(
  action: ProposalButtonAction,
  idempotencyKey: string,
  version = 1,
): string {
  const key = idempotencyKey.toLowerCase();
  const safeVersion = Number.isSafeInteger(version) && version >= 1
    ? version
    : 1;
  return `${action}:${key}:${safeVersion}`;
}

export function decodeProposalButtonId(
  id: string,
): ProposalButtonRef | null {
  const match = id.trim().match(
    /^(confirm|cancel):([0-9a-f-]{36}):([1-9]\d*)$/i,
  );
  if (!match || !UUID_PATTERN.test(match[2])) return null;
  const version = Number(match[3]);
  if (!Number.isSafeInteger(version) || version < 1) return null;
  return {
    action: match[1].toLowerCase() as ProposalButtonAction,
    idempotencyKey: match[2].toLowerCase(),
    version,
  };
}

export function proposalButtonMatches(
  id: string,
  idempotencyKey: string,
  version = 1,
): boolean {
  const decoded = decodeProposalButtonId(id);
  return Boolean(
    decoded &&
      decoded.idempotencyKey === idempotencyKey.toLowerCase() &&
      decoded.version === version,
  );
}

/** Versão vinda do cliente; ausente é legado 1, torta não passa. */
export function validProposalVersion(value: unknown): number | null {
  if (value === undefined || value === null) return 1;
  return typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= 1
    ? value
    : null;
}

/** Versão guardada no payload; cartão legado sem versão é a 1. */
export function proposalPayloadVersion(
  payload: Record<string, unknown> | null | undefined,
): number {
  const version = payload?.version;
  return typeof version === "number" &&
      Number.isSafeInteger(version) &&
      version >= 1
    ? version
    : 1;
}

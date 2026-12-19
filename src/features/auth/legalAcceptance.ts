/**
 * Aceite legal versionado do cadastro.
 *
 * A versão identifica o texto dos Termos/Privacidade aceito. Quando o
 * texto mudar de forma relevante, subir a versão aqui — cadastros novos
 * registram a nova, e dá pra saber quem aceitou o quê.
 *
 * E-mail/senha: o aceite vai direto no `user_metadata` do signUp.
 * Google (OAuth): não dá pra mandar metadata no redirect, então o
 * aceite fica guardado no aparelho e é gravado na conta no primeiro
 * acesso (tela /aguardando chama `flushPendingLegalAcceptance`).
 */
import { LEGAL_VERSION } from "@/lib/legalConfig";

export const LEGAL_TERMS_VERSION = LEGAL_VERSION;

export type LegalAcceptance = {
  version: string;
  accepted_at: string;
  /** Origem do link de cadastro (indicação/Instagram), quando houver. */
  origin?: string;
  /** Consentimento opcional de novidades (checkbox separado). */
  marketing_consent?: boolean;
};

const PENDING_KEY = "space-truck:legal-acceptance-pending";

/**
 * Validade curta do aceite pendente: o retorno do Google é imediato.
 * Sem isso, um aceite abandonado num aparelho compartilhado poderia ser
 * gravado depois na conta de outra pessoa (achado do CodeAnt na PR #345).
 */
export const PENDING_ACCEPTANCE_MAX_AGE_MS = 30 * 60 * 1000;

export function buildLegalAcceptance(
  now = new Date(),
  opts: { origin?: string; marketingConsent?: boolean } = {},
): LegalAcceptance {
  return {
    version: LEGAL_TERMS_VERSION,
    accepted_at: now.toISOString(),
    ...(opts.origin ? { origin: opts.origin } : {}),
    ...(opts.marketingConsent !== undefined
      ? { marketing_consent: opts.marketingConsent }
      : {}),
  };
}

export function storePendingLegalAcceptance(acceptance: LegalAcceptance): void {
  try {
    window.localStorage.setItem(PENDING_KEY, JSON.stringify(acceptance));
  } catch {
    // Aparelho sem storage: o aceite foi dado na tela; sem travar o fluxo.
  }
}

export function readPendingLegalAcceptance(now = Date.now()): LegalAcceptance | null {
  try {
    const raw = window.localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LegalAcceptance>;
    if (typeof parsed.version !== "string" || typeof parsed.accepted_at !== "string") return null;
    const age = now - Date.parse(parsed.accepted_at);
    if (!Number.isFinite(age) || age < 0 || age > PENDING_ACCEPTANCE_MAX_AGE_MS) {
      window.localStorage.removeItem(PENDING_KEY);
      return null;
    }
    return {
      version: parsed.version,
      accepted_at: parsed.accepted_at,
      ...(typeof parsed.origin === "string" ? { origin: parsed.origin } : {}),
      ...(typeof parsed.marketing_consent === "boolean"
        ? { marketing_consent: parsed.marketing_consent }
        : {}),
    };
  } catch {
    return null;
  }
}

type UpdateUserFn = (attrs: {
  data: { legal_acceptance: LegalAcceptance };
}) => Promise<{ error: unknown }>;

/**
 * Grava o aceite pendente (fluxo Google) na conta logada.
 * Só apaga do aparelho depois que a gravação confirma.
 */
export async function flushPendingLegalAcceptance(updateUser: UpdateUserFn): Promise<boolean> {
  const pending = readPendingLegalAcceptance();
  if (!pending) return false;
  const { error } = await updateUser({ data: { legal_acceptance: pending } });
  if (error) return false;
  try {
    window.localStorage.removeItem(PENDING_KEY);
  } catch {
    // Já gravou na conta; resíduo no aparelho é inofensivo.
  }
  return true;
}

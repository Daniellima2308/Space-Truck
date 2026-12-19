import { supabase } from "@/integrations/supabase/client";
import { PUBLIC_ORIGIN, isNativeApp } from "@/lib/nativeBridge";

/**
 * Presente pós-cadastro da fila do acesso antecipado (Daniel, 18/12/2026):
 * credencial numerada, número fixo por ordem de chegada (ninguém fura,
 * nem indicando) e compartilhamento pra autodivulgação. Indicação
 * simples: 3 parceiros com e-mail confirmado = 1 mês grátis no plano Command registrado
 * no banco. Origem do link registrada sem furar a fila.
 *
 * E-mail/senha: marcas vão no user_metadata do signUp e o banco grava no
 * nascimento do perfil. Google: marcas ficam no aparelho (validade curta,
 * mesmo desenho do aceite legal) e são reivindicadas no primeiro acesso
 * via RPC `claim_signup_marks`, que só preenche campo vazio.
 */

export type SignupMarks = {
  referralCode?: string;
  origin?: string;
  keyword?: string;
  post?: string;
};

export type WaitlistGift = {
  queuePosition: number;
  referralCode: string;
  confirmedReferrals: number;
  freeMonthEarned: boolean;
  signupOrigin: string | null;
  signupKeyword: string | null;
};

const PENDING_KEY = "space-truck:signup-marks-pending";
const PENDING_MARKS_MAX_AGE_MS = 30 * 60 * 1000;

/** Mesmo formato que o banco aceita: curto, sem espaço, sem injeção. */
export function sanitizeMark(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const clean = raw.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
  return clean || undefined;
}

export function sanitizeReferralCode(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const clean = raw.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 16);
  return /^BINO-[A-Z0-9]{6}$/.test(clean) ? clean : undefined;
}

/** Lê as marcas do link de cadastro (?ref=&origem=&palavra=&post=). */
export function readSignupMarksFromSearch(search: string): SignupMarks {
  const params = new URLSearchParams(search);
  return {
    referralCode: sanitizeReferralCode(params.get("ref")),
    origin: sanitizeMark(params.get("origem") ?? params.get("utm_source")),
    keyword: sanitizeMark(params.get("palavra") ?? params.get("utm_campaign")),
    post: sanitizeMark(params.get("post") ?? params.get("utm_content")),
  };
}

export function hasSignupMarks(marks: SignupMarks): boolean {
  return Boolean(marks.referralCode || marks.origin || marks.keyword || marks.post);
}

/** Metadata do signUp (e-mail/senha): o banco lê no nascimento do perfil. */
export function signupMarksMetadata(marks: SignupMarks): Record<string, string> {
  const data: Record<string, string> = {};
  if (marks.referralCode) data.referral_code = marks.referralCode;
  if (marks.origin) data.signup_origin = marks.origin;
  if (marks.keyword) data.signup_keyword = marks.keyword;
  if (marks.post) data.signup_post = marks.post;
  return data;
}

export function storePendingSignupMarks(marks: SignupMarks, now = Date.now()): void {
  if (!hasSignupMarks(marks)) return;
  try {
    window.localStorage.setItem(PENDING_KEY, JSON.stringify({ marks, storedAt: now }));
  } catch {
    // Aparelho sem storage: cadastro segue igual, sem travar o fluxo.
  }
}

export function readPendingSignupMarks(now = Date.now()): SignupMarks | null {
  try {
    const raw = window.localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { marks?: SignupMarks; storedAt?: number };
    const age = now - (parsed.storedAt ?? 0);
    if (!parsed.marks || !Number.isFinite(age) || age < 0 || age > PENDING_MARKS_MAX_AGE_MS) {
      window.localStorage.removeItem(PENDING_KEY);
      return null;
    }
    const marks: SignupMarks = {
      referralCode: sanitizeReferralCode(parsed.marks.referralCode),
      origin: sanitizeMark(parsed.marks.origin),
      keyword: sanitizeMark(parsed.marks.keyword),
      post: sanitizeMark(parsed.marks.post),
    };
    return hasSignupMarks(marks) ? marks : null;
  } catch {
    return null;
  }
}

type RpcClient = {
  rpc(
    fn: string,
    args?: Record<string, unknown>,
  ): Promise<{ data: unknown; error: { message: string } | null }>;
};

const rpcClient = () => supabase as unknown as RpcClient;

/**
 * Google: reivindica as marcas guardadas no aparelho. Só apaga depois
 * que o banco confirma; RPC ainda não aplicada em produção = mantém
 * pra tentar no próximo acesso dentro da validade.
 */
export async function flushPendingSignupMarks(): Promise<boolean> {
  const marks = readPendingSignupMarks();
  if (!marks) return false;
  const { error } = await rpcClient().rpc("claim_signup_marks", {
    p_referral_code: marks.referralCode ?? null,
    p_signup_origin: marks.origin ?? null,
    p_signup_keyword: marks.keyword ?? null,
    p_signup_post: marks.post ?? null,
  });
  if (error) return false;
  try {
    window.localStorage.removeItem(PENDING_KEY);
  } catch {
    // Já gravou na conta; resíduo no aparelho é inofensivo.
  }
  return true;
}

type WaitlistRow = {
  queue_position: number | string;
  referral_code: string;
  confirmed_referrals: number | string;
  free_month_earned: boolean;
  signup_origin: string | null;
  signup_keyword: string | null;
};

/**
 * Dados da tela do presente. Se a migration ainda não foi aplicada em
 * produção, devolve null e a tela mostra o lugar guardado sem número —
 * nunca número inventado.
 */
export async function getMyWaitlistGift(): Promise<WaitlistGift | null> {
  const { data, error } = await rpcClient().rpc("get_my_waitlist");
  if (error || !Array.isArray(data) || data.length === 0) return null;
  const row = data[0] as WaitlistRow;
  const position = Number(row.queue_position);
  if (!Number.isFinite(position) || position < 0 || !row.referral_code) return null;
  return {
    queuePosition: position,
    referralCode: row.referral_code,
    confirmedReferrals: Number(row.confirmed_referrals) || 0,
    freeMonthEarned: Boolean(row.free_month_earned),
    signupOrigin: row.signup_origin,
    signupKeyword: row.signup_keyword,
  };
}

export const REFERRAL_GOAL = 3;

/** Link curto pessoal: /i/XXXXXX redireciona pro cadastro com a indicação. */
export function referralLink(referralCode: string, origin?: string): string {
  // No APK a origem é https://localhost: link compartilhado tem que ser o público.
  origin ??= isNativeApp() || typeof window === "undefined" ? PUBLIC_ORIGIN : window.location.origin;
  const suffix = referralCode.replace(/^BINO-/, "");
  return `${origin}/i/${encodeURIComponent(suffix)}`;
}

export function referralShareText(): string {
  return "Fala parceiro, dá uma olhada nessa calculadora de frete feita por caminhoneiro. Bota carga, diesel, pedágio e comissão e vê na hora se o frete paga. Já tá aberta no site e entrei na fila do app:";
}

/** d***@gmail.com: confirma o destino sem expor o e-mail inteiro. */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [local, domain] = email.split("@");
  if (!local || !domain) return null;
  return `${local.slice(0, 1)}***@${domain}`;
}

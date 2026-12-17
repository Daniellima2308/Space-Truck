/**
 * Traduz erros do Supabase Auth para pt-BR humano.
 * Nunca mostrar `error.message` cru (inglês técnico) pro caminhoneiro.
 */
type AuthErrorLike = {
  code?: string;
  message?: string;
  status?: number;
} | null | undefined;

const BY_CODE: Record<string, string> = {
  invalid_credentials: "E-mail ou senha não conferem. Confere e tenta de novo.",
  email_not_confirmed: "Teu e-mail ainda não foi confirmado. Abre a caixa de entrada e toca no link que a gente mandou.",
  user_already_exists: "Esse e-mail já tem conta. Entra com ele ou recupera a senha.",
  email_exists: "Esse e-mail já tem conta. Entra com ele ou recupera a senha.",
  weak_password: "Senha fraca demais. Usa pelo menos 6 caracteres, misturando letras e números.",
  signup_disabled: "O cadastro tá fechado por enquanto. Tenta de novo mais tarde.",
  over_email_send_rate_limit: "Muitos e-mails pedidos em pouco tempo. Espera uns minutos e tenta de novo.",
  over_request_rate_limit: "Muitas tentativas em pouco tempo. Espera um pouco e tenta de novo.",
  same_password: "A nova senha precisa ser diferente da atual.",
  session_not_found: "O link expirou ou já foi usado. Pede um novo link de recuperação.",
  otp_expired: "O link expirou. Pede um novo e usa logo em seguida.",
  validation_failed: "Confere os dados preenchidos e tenta de novo.",
  email_address_invalid: "Esse e-mail não parece válido. Confere a escrita.",
  email_address_not_authorized: "Esse e-mail não pode ser usado aqui. Tenta outro.",
  provider_disabled: "Esse jeito de entrar tá desligado por enquanto. Usa e-mail e senha.",
  oauth_provider_not_supported: "Esse jeito de entrar tá desligado por enquanto. Usa e-mail e senha.",
};

const BY_MESSAGE: Array<[RegExp, string]> = [
  [/invalid login credentials/i, BY_CODE.invalid_credentials],
  [/email not confirmed/i, BY_CODE.email_not_confirmed],
  [/already registered|already exists/i, BY_CODE.user_already_exists],
  [/password should be at least|weak password/i, BY_CODE.weak_password],
  [/rate limit|too many requests/i, BY_CODE.over_request_rate_limit],
  [/same password|different from the old/i, BY_CODE.same_password],
  [/token has expired|otp.*expired|link.*expired/i, BY_CODE.otp_expired],
  [/invalid email|unable to validate email/i, BY_CODE.email_address_invalid],
  [/signups not allowed|signup.*disabled/i, BY_CODE.signup_disabled],
  [/network|fetch failed|failed to fetch/i, "Sem conexão agora. Confere o sinal e tenta de novo."],
];

export function authErrorMessage(error: AuthErrorLike): string {
  if (!error) return "Algo deu errado. Tenta de novo em instantes.";
  if (error.code && BY_CODE[error.code]) return BY_CODE[error.code];
  if (error.status === 429) return BY_CODE.over_request_rate_limit;
  const message = error.message ?? "";
  for (const [pattern, text] of BY_MESSAGE) {
    if (pattern.test(message)) return text;
  }
  return "Algo deu errado. Tenta de novo em instantes.";
}

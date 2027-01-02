/**
 * Acesso de autenticação fora das telas (burndown qualidade, opção B).
 *
 * Páginas e componentes chamam estas funções em vez de importar o
 * cliente Supabase direto. Cada função preserva a chamada e o retorno
 * originais do `supabase.auth`, sem mudar regra de autenticação.
 */
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

type SignUpInput = Parameters<typeof supabase.auth.signUp>[0];
type UpdateUserInput = Parameters<typeof supabase.auth.updateUser>[0];
type AuthStateChangeCallback = (
  event: AuthChangeEvent,
  session: Session | null,
) => void;

export function signInWithPassword(email: string, password: string) {
  return supabase.auth.signInWithPassword({ email, password });
}

export function signUpWithPassword(input: SignUpInput) {
  return supabase.auth.signUp(input);
}

export function requestPasswordReset(email: string, redirectTo: string) {
  return supabase.auth.resetPasswordForEmail(email, { redirectTo });
}

export function updateAuthUser(attrs: UpdateUserInput) {
  return supabase.auth.updateUser(attrs);
}

export function updatePassword(password: string) {
  return supabase.auth.updateUser({ password });
}

/** Assina mudanças de sessão e devolve a função de cancelamento. */
export function onAuthStateChange(
  callback: AuthStateChangeCallback,
): () => void {
  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange(
    callback as Parameters<typeof supabase.auth.onAuthStateChange>[0],
  );
  return () => subscription.unsubscribe();
}

export function getAuthSession() {
  return supabase.auth.getSession();
}

export function signOutAuth() {
  return supabase.auth.signOut();
}

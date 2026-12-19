import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { supabase } from "@/integrations/supabase/client";

/**
 * Retorno do login Google dentro do APK (Capacitor).
 *
 * Na web o Supabase redireciona a própria aba pra /aguardando. No APK
 * isso abre o navegador do aparelho e o retorno fica lá, nunca volta
 * pro app. No nativo o fluxo é: pedir a URL do Google sem redirecionar,
 * abrir no navegador do sistema (Custom Tab) e receber o retorno por
 * deep link neste endereço, que precisa estar liberado nas Redirect
 * URLs do Supabase (Authentication → URL Configuration).
 */
export const NATIVE_AUTH_REDIRECT_URL = "com.spacetruckapp.app://auth-callback";

const handledCallbackUrls = new Set<string>();

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

/** Entra com Google: web igual a sempre; APK abre o navegador do sistema. */
export async function signInWithGoogle(): Promise<{ error: unknown }> {
  if (!isNativeApp()) {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/aguardando` },
    });
    return { error };
  }

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: NATIVE_AUTH_REDIRECT_URL,
      skipBrowserRedirect: true,
    },
  });
  if (error) return { error };
  if (!data?.url) {
    return { error: new Error("O Google não devolveu o endereço de login.") };
  }
  await Browser.open({ url: data.url });
  return { error: null };
}

function isAuthCallbackUrl(url: URL): boolean {
  return url.protocol === "com.spacetruckapp.app:" && url.hostname === "auth-callback";
}

/**
 * Troca o retorno do deep link por sessão no app. Aceita o código PKCE
 * (?code=) e, por segurança, tokens no fragmento (#access_token=).
 * Endereço que não é o nosso callback é ignorado sem erro.
 */
export type NativeAuthResult = {
  handled: boolean;
  error: unknown;
  /** Tela de destino: recuperação de senha cai em /reset-password. */
  destination: string;
};

export async function handleNativeAuthCallback(
  rawUrl: string,
): Promise<NativeAuthResult> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { handled: false, error: null, destination: "/aguardando" };
  }
  if (!isAuthCallbackUrl(url)) return { handled: false, error: null, destination: "/aguardando" };
  const fragmentType = new URLSearchParams(url.hash.replace(/^#/, "")).get("type");
  const destination =
    url.searchParams.get("type") === "recovery" || fragmentType === "recovery"
      ? "/reset-password"
      : "/aguardando";
  if (handledCallbackUrls.has(rawUrl)) return { handled: true, error: null, destination };
  handledCallbackUrls.add(rawUrl);

  const fragment = new URLSearchParams(url.hash.replace(/^#/, ""));
  const providerError =
    url.searchParams.get("error_description") ??
    url.searchParams.get("error") ??
    fragment.get("error_description") ??
    fragment.get("error");
  if (providerError) {
    return { handled: true, error: new Error(providerError), destination };
  }

  const code = url.searchParams.get("code");
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    return { handled: true, error, destination };
  }

  const accessToken = fragment.get("access_token");
  const refreshToken = fragment.get("refresh_token");
  if (accessToken && refreshToken) {
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    return { handled: true, error, destination };
  }

  return {
    handled: true,
    error: new Error("O retorno do login veio sem código de acesso."),
    destination,
  };
}

/**
 * Escuta o deep link (app já aberto e abertura fria pelo link), fecha o
 * navegador do sistema e entrega o resultado pra quem chamou navegar.
 * Fora do APK não faz nada. Devolve a função de desligar o ouvinte.
 */
export async function listenNativeAuthCallback(
  onResult: (error: unknown, destination: string) => void,
): Promise<() => void> {
  if (!isNativeApp()) return () => undefined;

  const processUrl = async (rawUrl: string) => {
    const { handled, error, destination } = await handleNativeAuthCallback(rawUrl);
    if (!handled) return;
    try {
      await Browser.close();
    } catch {
      // No Android o deep link já traz o app pra frente; fechar é bônus.
    }
    onResult(error, destination);
  };

  const handle = await App.addListener("appUrlOpen", (event) => {
    void processUrl(event.url);
  });
  const launchUrl = await App.getLaunchUrl();
  if (launchUrl?.url) void processUrl(launchUrl.url);

  return () => {
    void handle.remove();
  };
}

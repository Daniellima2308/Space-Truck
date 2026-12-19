import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  handleNativeAuthCallback,
  listenNativeAuthCallback,
  NATIVE_AUTH_REDIRECT_URL,
  signInWithGoogle,
} from "@/features/auth/nativeOAuth";

const mocks = vi.hoisted(() => ({
  isNativePlatform: vi.fn(),
  addListener: vi.fn(),
  getLaunchUrl: vi.fn(),
  browserOpen: vi.fn(),
  browserClose: vi.fn(),
  signInWithOAuth: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  setSession: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: mocks.isNativePlatform },
}));
vi.mock("@capacitor/app", () => ({
  App: { addListener: mocks.addListener, getLaunchUrl: mocks.getLaunchUrl },
}));
vi.mock("@capacitor/browser", () => ({
  Browser: { open: mocks.browserOpen, close: mocks.browserClose },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      signInWithOAuth: mocks.signInWithOAuth,
      exchangeCodeForSession: mocks.exchangeCodeForSession,
      setSession: mocks.setSession,
    },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isNativePlatform.mockReturnValue(true);
  mocks.signInWithOAuth.mockResolvedValue({
    data: { url: "https://accounts.google.com/o/oauth2/auth?x=1" },
    error: null,
  });
  mocks.exchangeCodeForSession.mockResolvedValue({ error: null });
  mocks.setSession.mockResolvedValue({ error: null });
  mocks.browserOpen.mockResolvedValue(undefined);
  mocks.browserClose.mockResolvedValue(undefined);
  mocks.addListener.mockResolvedValue({ remove: vi.fn() });
  mocks.getLaunchUrl.mockResolvedValue(undefined);
});

describe("signInWithGoogle", () => {
  it("no APK pede a URL sem redirecionar e abre o navegador do sistema", async () => {
    const { error } = await signInWithGoogle();

    expect(error).toBeNull();
    expect(mocks.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: NATIVE_AUTH_REDIRECT_URL,
        skipBrowserRedirect: true,
      },
    });
    expect(mocks.browserOpen).toHaveBeenCalledWith({
      url: "https://accounts.google.com/o/oauth2/auth?x=1",
    });
  });

  it("na web mantém o redirecionamento de sempre pra /aguardando", async () => {
    mocks.isNativePlatform.mockReturnValue(false);

    const { error } = await signInWithGoogle();

    expect(error).toBeNull();
    expect(mocks.signInWithOAuth.mock.calls[0][0].options.redirectTo).toMatch(
      /\/aguardando$/,
    );
    expect(mocks.browserOpen).not.toHaveBeenCalled();
  });
});

describe("handleNativeAuthCallback", () => {
  it("troca o código PKCE do deep link por sessão uma vez só", async () => {
    const url = `${NATIVE_AUTH_REDIRECT_URL}?code=abc123`;

    await expect(handleNativeAuthCallback(url)).resolves.toEqual({
      handled: true,
      error: null,
      destination: "/aguardando",
    });
    await expect(handleNativeAuthCallback(url)).resolves.toEqual({
      handled: true,
      error: null,
      destination: "/aguardando",
    });
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("abc123");
  });

  it("aceita tokens no fragmento e ignora endereço estranho", async () => {
    await expect(
      handleNativeAuthCallback(
        `${NATIVE_AUTH_REDIRECT_URL}#access_token=a1&refresh_token=r1`,
      ),
    ).resolves.toEqual({ handled: true, error: null, destination: "/aguardando" });
    expect(mocks.setSession).toHaveBeenCalledWith({
      access_token: "a1",
      refresh_token: "r1",
    });

    await expect(
      handleNativeAuthCallback("https://exemplo.com/auth-callback?code=x"),
    ).resolves.toEqual({ handled: false, error: null, destination: "/aguardando" });
    expect(mocks.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("devolve o erro do provedor sem criar sessão", async () => {
    const { handled, error } = await handleNativeAuthCallback(
      `${NATIVE_AUTH_REDIRECT_URL}?error=access_denied&error_description=negado`,
    );

    expect(handled).toBe(true);
    expect(error).toBeInstanceOf(Error);
    expect(mocks.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(mocks.setSession).not.toHaveBeenCalled();
  });
});

describe("retorno de e-mail", () => {
  it("recuperação de senha cai em /reset-password", async () => {
    await expect(
      handleNativeAuthCallback(
        `${NATIVE_AUTH_REDIRECT_URL}#access_token=recovery-token&refresh_token=recovery-refresh&type=recovery`,
      ),
    ).resolves.toEqual({ handled: true, error: null, destination: "/reset-password" });
  });
});

describe("listenNativeAuthCallback", () => {
  it("ouve o deep link, fecha o navegador e avisa o resultado", async () => {
    const onResult = vi.fn();
    await listenNativeAuthCallback(onResult);

    const listener = mocks.addListener.mock.calls[0][1];
    listener({ url: `${NATIVE_AUTH_REDIRECT_URL}?code=xyz789` });

    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith(null, "/aguardando"));
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("xyz789");
    expect(mocks.browserClose).toHaveBeenCalled();
  });

  it("na web não registra ouvinte nenhum", async () => {
    mocks.isNativePlatform.mockReturnValue(false);

    await listenNativeAuthCallback(vi.fn());

    expect(mocks.addListener).not.toHaveBeenCalled();
  });
});

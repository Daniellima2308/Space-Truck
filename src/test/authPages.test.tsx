import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RegisterPage from "@/pages/RegisterPage";
import LoginPage from "@/pages/LoginPage";
import ForgotPasswordPage from "@/pages/ForgotPasswordPage";
import { authErrorMessage } from "@/features/auth/authErrors";
import {
  buildLegalAcceptance,
  flushPendingLegalAcceptance,
  LEGAL_TERMS_VERSION,
  readPendingLegalAcceptance,
  storePendingLegalAcceptance,
} from "@/features/auth/legalAcceptance";

const supabaseMock = vi.hoisted(() => ({
  signUp: vi.fn(),
  signInWithOAuth: vi.fn(),
  signInWithPassword: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
  onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
}));
const toastMock = vi.hoisted(() => vi.fn());
const navigateMock = vi.hoisted(() => vi.fn());

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: supabaseMock },
}));
vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({ user: null, session: null, loading: false, signOut: vi.fn() }),
}));
vi.mock("@/hooks/use-toast", () => ({ toast: toastMock }));
vi.mock("@/hooks/use-brand-asset", () => ({ useBrandAsset: () => "/logo.png" }));
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

const ok = { error: null };

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  supabaseMock.signUp.mockResolvedValue(ok);
  supabaseMock.signInWithOAuth.mockResolvedValue(ok);
  supabaseMock.signInWithPassword.mockResolvedValue(ok);
  supabaseMock.resetPasswordForEmail.mockResolvedValue(ok);
  supabaseMock.updateUser.mockResolvedValue(ok);
});

describe("authErrorMessage", () => {
  it("traduz códigos conhecidos e nunca vaza inglês cru", () => {
    expect(authErrorMessage({ code: "invalid_credentials", message: "Invalid login credentials" })).toMatch(/não conferem/);
    expect(authErrorMessage({ message: "User already registered" })).toMatch(/já tem conta/);
    expect(authErrorMessage({ status: 429, message: "whatever" })).toMatch(/Muitas tentativas/);
    expect(authErrorMessage({ message: "some internal supabase detail" })).not.toMatch(/supabase/);
  });
});

describe("legalAcceptance", () => {
  it("versiona o aceite e grava o pendente do Google só após confirmar", async () => {
    const when = new Date();
    const acceptance = buildLegalAcceptance(when);
    expect(acceptance).toEqual({ version: LEGAL_TERMS_VERSION, accepted_at: when.toISOString() });

    storePendingLegalAcceptance(acceptance);
    expect(readPendingLegalAcceptance()).toEqual(acceptance);

    const failing = vi.fn().mockResolvedValue({ error: new Error("offline") });
    await expect(flushPendingLegalAcceptance(failing)).resolves.toBe(false);
    expect(readPendingLegalAcceptance()).toEqual(acceptance);

    const working = vi.fn().mockResolvedValue(ok);
    await expect(flushPendingLegalAcceptance(working)).resolves.toBe(true);
    expect(working).toHaveBeenCalledWith({ data: { legal_acceptance: acceptance } });
    expect(readPendingLegalAcceptance()).toBeNull();
  });

  it("descarta aceite pendente velho pra não gravar na conta errada", () => {
    const old = buildLegalAcceptance(new Date(Date.now() - 31 * 60 * 1000));
    storePendingLegalAcceptance(old);
    expect(readPendingLegalAcceptance()).toBeNull();
  });
});

describe("RegisterPage", () => {
  function renderRegister() {
    return render(
      <MemoryRouter>
        <RegisterPage />
      </MemoryRouter>,
    );
  }

  it("avisa da fila, tem labels e bloqueia sem aceite legal", () => {
    renderRegister();
    expect(screen.getByRole("heading", { name: /Entra na fila/ })).toBeInTheDocument();
    expect(screen.getByText(/Sem pagar nada pra esperar/)).toBeInTheDocument();
    expect(screen.getByLabelText("Teu nome")).toBeInTheDocument();
    expect(screen.getByLabelText("E-mail")).toBeInTheDocument();
    expect(screen.getByLabelText("Senha")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Entrar na fila do acesso antecipado" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Entrar na fila do acesso antecipado com Google/ })).toBeDisabled();
  });

  it("cadastra com aceite versionado no metadata", async () => {
    renderRegister();
    fireEvent.change(screen.getByLabelText("Teu nome"), { target: { value: "Daniel" } });
    fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "daniel@exemplo.com" } });
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "segredo1" } });
    fireEvent.click(screen.getByLabelText(/Li e concordo/));
    fireEvent.click(screen.getByRole("button", { name: "Entrar na fila do acesso antecipado" }));

    await waitFor(() => expect(supabaseMock.signUp).toHaveBeenCalledTimes(1));
    const arg = supabaseMock.signUp.mock.calls[0][0];
    expect(arg.options.data.full_name).toBe("Daniel");
    expect(arg.options.data.legal_acceptance.version).toBe(LEGAL_TERMS_VERSION);
    expect(arg.options.data.legal_acceptance.accepted_at).toBeTruthy();
    expect(arg.options.data.legal_acceptance.version).toBe("1.2");
    expect(arg.options.data.legal_acceptance.marketing_consent).toBe(false);
    expect(arg.options.emailRedirectTo).toMatch(/\/aguardando$/);
  });

  it("Google no cadastro guarda aceite pendente e volta pra /aguardando", async () => {
    renderRegister();
    fireEvent.click(screen.getByLabelText(/Li e concordo/));
    fireEvent.click(screen.getByRole("button", { name: /Entrar na fila do acesso antecipado com Google/ }));

    await waitFor(() => expect(supabaseMock.signInWithOAuth).toHaveBeenCalledTimes(1));
    expect(supabaseMock.signInWithOAuth.mock.calls[0][0].options.redirectTo).toMatch(/\/aguardando$/);
    expect(readPendingLegalAcceptance()?.version).toBe(LEGAL_TERMS_VERSION);
  });

  it("mostra erro em pt-BR, sem inglês do Supabase", async () => {
    supabaseMock.signUp.mockResolvedValue({ error: { code: "user_already_exists", message: "User already registered" } });
    renderRegister();
    fireEvent.change(screen.getByLabelText("Teu nome"), { target: { value: "Daniel" } });
    fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "daniel@exemplo.com" } });
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "segredo1" } });
    fireEvent.click(screen.getByLabelText(/Li e concordo/));
    fireEvent.click(screen.getByRole("button", { name: "Entrar na fila do acesso antecipado" }));

    await waitFor(() => expect(toastMock).toHaveBeenCalled());
    expect(toastMock.mock.calls[0][0].description).toMatch(/já tem conta/);
  });
});

describe("LoginPage", () => {
  it("labels, mostrar senha e erro em pt-BR", async () => {
    supabaseMock.signInWithPassword.mockResolvedValue({
      error: { code: "invalid_credentials", message: "Invalid login credentials" },
    });
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "daniel@exemplo.com" } });
    const password = screen.getByLabelText("Senha");
    fireEvent.change(password, { target: { value: "segredo1" } });
    expect(password).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar senha" }));
    expect(password).toHaveAttribute("type", "text");

    fireEvent.click(screen.getByRole("button", { name: "Acessar minha conta" }));
    await waitFor(() => expect(toastMock).toHaveBeenCalled());
    expect(toastMock.mock.calls[0][0].description).toMatch(/não conferem/);
  });
});

describe("ForgotPasswordPage", () => {
  it("envia link e confirma sem revelar se a conta existe", async () => {
    render(
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText("E-mail da conta"), { target: { value: "daniel@exemplo.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar link de recuperação" }));
    await waitFor(() => expect(screen.getByText(/Se esse e-mail tiver conta/)).toBeInTheDocument());
    expect(supabaseMock.resetPasswordForEmail.mock.calls[0][1].redirectTo).toMatch(/\/reset-password$/);
  });
});

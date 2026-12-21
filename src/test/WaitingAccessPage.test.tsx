import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessProfile, AccessStatus } from "@/features/access/accessTypes";
import { getWaitingAccessCopy } from "@/features/access/waitingAccessCopy";
import WaitingAccessPage from "@/pages/WaitingAccessPage";

const mockedNavigate = vi.fn();
const mockedSignOut = vi.fn();

const authMock = vi.hoisted(() => ({
  user: { id: "user-123", email: "driver@spacetruck.test" } as { id: string; email: string } | null,
  signOut: vi.fn(),
}));

const accessProfileMock = vi.hoisted(() => ({
  data: null as AccessProfile | null,
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockedNavigate,
  };
});

vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({
    user: authMock.user,
    session: null,
    loading: false,
    signOut: authMock.signOut,
  }),
}));

vi.mock("@/features/access/useAccessProfile", () => ({
  useAccessProfile: () => accessProfileMock,
}));

const giftMock = vi.hoisted(() => ({
  data: null as null | {
    queuePosition: number;
    referralCode: string;
    confirmedReferrals: number;
    freeMonthEarned: boolean;
    signupOrigin: string | null;
    signupKeyword: string | null;
  },
}));

vi.mock("@/features/access/waitlistGift", async () => {
  const actual = await vi.importActual<typeof import("@/features/access/waitlistGift")>(
    "@/features/access/waitlistGift",
  );
  return {
    ...actual,
    flushPendingSignupMarks: vi.fn().mockResolvedValue(false),
    getMyWaitlistGift: vi.fn(async () => giftMock.data),
  };
});

const profileWithStatus = (accessStatus: AccessStatus): AccessProfile => ({
  userId: "user-123",
  role: accessStatus === "approved" ? "admin" : "user",
  accessStatus,
  accessStatusReason: accessStatus === "waitlisted" ? "signup_waitlist" : null,
  approvedAt: accessStatus === "approved" ? "2026-05-04T00:00:00Z" : null,
  approvedBy: accessStatus === "approved" ? "user-123" : null,
});

function renderWaitingAccessPage() {
  return render(
    <MemoryRouter>
      <WaitingAccessPage />
    </MemoryRouter>,
  );
}

describe("getWaitingAccessCopy", () => {
  it.each([
    ["approved", "Acesso liberado", "Seu acesso já está aprovado."],
    ["waitlisted", "Lugar guardado na fila", "Você está na fila do acesso antecipado."],
    ["suspended", "Acesso pausado", "Seu acesso está pausado no momento."],
    ["blocked", "Acesso não liberado", "Seu acesso não está liberado."],
    ["deactivated", "Conta inativa", "Essa conta não está ativa para uso do Space Truck."],
  ] as const)("returns status-aware copy for %s", (status, badge, heading) => {
    expect(getWaitingAccessCopy(status)).toEqual(expect.objectContaining({ badge, heading }));
  });

  it("returns preparation copy when there is no access status yet", () => {
    expect(getWaitingAccessCopy(undefined)).toEqual(
      expect.objectContaining({
        badge: "Perfil em preparação",
        heading: "Seu perfil ainda está sendo preparado.",
      }),
    );
  });
});

describe("WaitingAccessPage", () => {
  beforeEach(() => {
    authMock.user = { id: "user-123", email: "driver@spacetruck.test" };
    authMock.signOut = mockedSignOut;
    mockedNavigate.mockClear();
    mockedSignOut.mockClear();
    accessProfileMock.data = profileWithStatus("waitlisted");
    giftMock.data = null;
  });

  it("renders the waitlisted access state", () => {
    renderWaitingAccessPage();

    expect(screen.getByRole("heading", { name: "Você entrou na fila" })).toBeInTheDocument();
    expect(screen.getByText(/Número fixo, por ordem de chegada/i)).toBeInTheDocument();
    expect(screen.getByAltText(/Bino dando boas-vindas/i)).toBeInTheDocument();
  });

  it("mostra credencial numerada e mês grátis com 3 confirmados", async () => {
    giftMock.data = {
      queuePosition: 42,
      referralCode: "BINO-7K2QX9",
      confirmedReferrals: 3,
      freeMonthEarned: true,
      signupOrigin: "instagram",
      signupKeyword: "bino",
    };
    renderWaitingAccessPage();

    expect((await screen.findAllByText(/Nº 042/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/1 mês grátis no lançamento/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Mês grátis liberado/i)).toBeInTheDocument();
    // v6: link curto aparece na prévia da mensagem do WhatsApp e no campo de copiar.
    expect(screen.getAllByText(/\/i\/7K2QX9/)).toHaveLength(2);
    expect(screen.getByRole("heading", { name: /Você ganhou 1 mês grátis no plano command/i })).toBeInTheDocument();
    expect(screen.getByText(/Mensagem que vai no WhatsApp/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Enviar no WhatsApp/i })).toBeInTheDocument();
    expect(screen.queryByText(/sobe na fila|Parceiro fundador/i)).not.toBeInTheDocument();
  });

  it("compartilha e copia o link pessoal de indicação", async () => {
    giftMock.data = {
      queuePosition: 7,
      referralCode: "BINO-7K2QX9",
      confirmedReferrals: 1,
      freeMonthEarned: false,
      signupOrigin: "indicacao",
      signupKeyword: null,
    };
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderWaitingAccessPage();
    expect(await screen.findByRole("heading", { name: /Quer Ganhar 1 mês grátis no plano command\?/i })).toBeInTheDocument();
    expect(screen.getByText(/Compartilhe esse link com 3 amigos no privado/i)).toBeInTheDocument();
    expect(screen.getByText(/3 amigos com cadastro confirmado/i)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /^Copiar$/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("/i/7K2QX9")));
    expect(screen.getByText(/1 de 3 confirmados/i)).toBeInTheDocument();
  });

  it("sem número do banco mostra lugar guardado, sem inventar posição", async () => {
    renderWaitingAccessPage();
    expect(await screen.findByText(/Sua vaga está reservada/i)).toBeInTheDocument();
    expect(screen.queryByText(/Nº \d/i)).not.toBeInTheDocument();
  });

  it("renders a blocked access state without waitlist copy", () => {
    accessProfileMock.data = profileWithStatus("blocked");

    renderWaitingAccessPage();

    expect(screen.getByText("Acesso não liberado")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Seu acesso não está liberado." })).toBeInTheDocument();
    expect(screen.queryByText(/Você entrou na fila/i)).not.toBeInTheDocument();
  });

  it("renders the suspended access state", () => {
    accessProfileMock.data = profileWithStatus("suspended");

    renderWaitingAccessPage();

    expect(screen.getByText("Acesso pausado")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Seu acesso está pausado no momento." })).toBeInTheDocument();
  });

  it("renders the deactivated access state", () => {
    accessProfileMock.data = profileWithStatus("deactivated");

    renderWaitingAccessPage();

    expect(screen.getByText("Conta inativa")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Essa conta não está ativa para uso do Space Truck." })).toBeInTheDocument();
  });

  it("renders a missing-profile preparation state", () => {
    accessProfileMock.data = null;

    renderWaitingAccessPage();

    expect(screen.getByText("Perfil em preparação")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Seu perfil ainda está sendo preparado." })).toBeInTheDocument();
  });

  it("redirects approved users back to the internal app", async () => {
    accessProfileMock.data = profileWithStatus("approved");

    renderWaitingAccessPage();

    await waitFor(() => {
      expect(mockedNavigate).toHaveBeenCalledWith("/", { replace: true });
    });
  });

  it("signs out from the waiting page", () => {
    renderWaitingAccessPage();

    fireEvent.click(screen.getByRole("button", { name: /Sair/i }));

    expect(mockedSignOut).toHaveBeenCalledTimes(1);
  });
});

describe("WaitingAccessPage ações da credencial", () => {
  beforeEach(() => {
    authMock.user = { id: "user-123", email: "driver@spacetruck.test" };
    accessProfileMock.data = profileWithStatus("waitlisted");
    giftMock.data = { queuePosition: 9, referralCode: "BINO-7K2QX9", confirmedReferrals: 2, freeMonthEarned: false, signupOrigin: "indicacao", signupKeyword: null };
  });
  it("mostra 2 bolinhas confirmadas e baixa card", async () => {
    const ctx = { fillRect: vi.fn(), strokeRect: vi.fn(), fillText: vi.fn(), fillStyle: "", strokeStyle: "", lineWidth: 0, font: "" };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) => cb(new Blob(["png"], { type: "image/png" })));
    Object.defineProperty(URL, "createObjectURL", { value: vi.fn(() => "blob:card"), configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: vi.fn(), configurable: true });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    renderWaitingAccessPage();
    expect(await screen.findByLabelText(/2 de 3 cadastros confirmados/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Baixar card pro Status/i }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(ctx.fillText).toHaveBeenCalledWith("Nº 009", 96, 520);
  });
  it("copiar sem clipboard não quebra a tela", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) }, configurable: true });
    renderWaitingAccessPage();
    fireEvent.click(await screen.findByRole("button", { name: /^Copiar$/i }));
    expect(await screen.findByText(/0 de 3|2 de 3 confirmados/i)).toBeInTheDocument();
  });
});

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
    founderBadge: boolean;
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
    ["waitlisted", "Lugar guardado na fila", "Tu tá na fila do acesso antecipado."],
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

    expect(screen.getByText("Lugar guardado na fila")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Tu tá na fila do acesso antecipado." })).toBeInTheDocument();
    expect(screen.getByText(/Teu lugar tá guardado/i)).toBeInTheDocument();
    expect(screen.getByAltText(/Bino dando boas-vindas/i)).toBeInTheDocument();
  });

  it("mostra a tela do presente com número, selo e compartilhar", async () => {
    giftMock.data = {
      queuePosition: 42,
      referralCode: "BINO-7K2QX9",
      confirmedReferrals: 3,
      founderBadge: true,
      signupOrigin: "instagram",
      signupKeyword: "bino",
    };
    renderWaitingAccessPage();

    expect(await screen.findByText("Acesso antecipado garantido")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText(/benefício de acesso antecipado ficou registrado/i)).toBeInTheDocument();
    expect(screen.getByText("Parceiro fundador")).toBeInTheDocument();
    expect(screen.getByText("BINO-7K2QX9")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Compartilhar meu link/i })).toBeInTheDocument();
    expect(screen.getByText(/sobe na fila/i)).toBeInTheDocument();
  });

  it("compartilha e copia o link pessoal de indicação", async () => {
    giftMock.data = {
      queuePosition: 7,
      referralCode: "BINO-7K2QX9",
      confirmedReferrals: 1,
      founderBadge: false,
      signupOrigin: "indicacao",
      signupKeyword: null,
    };
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderWaitingAccessPage();
    fireEvent.click(await screen.findByRole("button", { name: /Copiar link/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("ref=BINO-7K2QX9")));
    expect(screen.getByText(/1 amigo confirmado/i)).toBeInTheDocument();
  });

  it("sem número do banco mostra lugar guardado, sem inventar posição", async () => {
    renderWaitingAccessPage();
    expect(await screen.findByText("Acesso antecipado garantido")).toBeInTheDocument();
    expect(screen.queryByText(/Teu número na fila/i)).not.toBeInTheDocument();
  });

  it("renders a blocked access state without waitlist copy", () => {
    accessProfileMock.data = profileWithStatus("blocked");

    renderWaitingAccessPage();

    expect(screen.getByText("Acesso não liberado")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Seu acesso não está liberado." })).toBeInTheDocument();
    expect(screen.queryByText("Lugar guardado na fila")).not.toBeInTheDocument();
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

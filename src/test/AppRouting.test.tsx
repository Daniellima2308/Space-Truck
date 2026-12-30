import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "@/App";

const authMock = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
  loading: false,
}));

vi.mock("@/context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({
    user: authMock.user,
    loading: authMock.loading,
    session: authMock.user ? { user: authMock.user } : null,
    signOut: vi.fn(),
  }),
}));

vi.mock("@/context/AppContext", () => ({
  AppProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("@/components/AccessGuard", () => ({
  AccessGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("@/components/AuthGuard", () => ({
  AuthGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("@/components/BottomNav", () => ({
  BottomNav: () => <div>Bottom navigation</div>,
}));

vi.mock("@/components/OnboardingTour", () => ({
  OnboardingTour: () => <div>Onboarding tour</div>,
}));

vi.mock("@/components/DevPreviewBadge", () => ({
  DevPreviewBadge: () => <div>Dev preview badge</div>,
}));

vi.mock("@/components/ui/toaster", () => ({
  Toaster: () => null,
}));

vi.mock("@/components/ui/tooltip", () => ({
  TooltipProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("@/pages/WaitingAccessPage", () => ({ default: () => <div>Waiting access page</div> }));
vi.mock("@/pages/Dashboard", () => ({ default: () => <div>Dashboard page</div> }));
vi.mock("@/pages/VehiclesPage", () => ({ default: () => <div>Vehicles page</div> }));
vi.mock("@/pages/NewTripPage", () => ({ default: () => <div>New trip page</div> }));
vi.mock("@/pages/TripDetailPage", () => ({ default: () => <div>Trip detail page</div> }));
vi.mock("@/pages/ActiveTripRedirectPage", () => ({ default: () => <div>Active trip redirect page</div> }));
vi.mock("@/pages/FreightAnalysisPage", () => ({ default: () => <div>Freight analysis page</div> }));
vi.mock("@/pages/HistoryPage", () => ({ default: () => <div>History page</div> }));
vi.mock("@/pages/ProfilePage", () => ({ default: () => <div>Profile page</div> }));
vi.mock("@/pages/MaintenancePage", () => ({ default: () => <div>Maintenance page</div> }));
vi.mock("@/pages/PersonalExpensesPage", () => ({ default: () => <div>Personal expenses page</div> }));
vi.mock("@/pages/space-px/SpacePXHomePage", () => ({ default: () => <div>Space PX home page</div> }));
vi.mock("@/pages/space-px/SpacePXNoticesPage", () => ({ default: () => <div>Space PX notices page</div> }));
vi.mock("@/pages/space-px/SpacePXCommunitiesPage", () => ({ default: () => <div>Space PX communities page</div> }));
vi.mock("@/pages/space-px/SpacePXMarketPage", () => ({ default: () => <div>Space PX market page</div> }));
vi.mock("@/pages/space-px/SpacePXProfilePage", () => ({ default: () => <div>Space PX profile page</div> }));
vi.mock("@/pages/PXInvitePage", () => ({ default: () => <div>PX invite page</div> }));
vi.mock("@/pages/LoginPage", () => ({ default: () => <div>Login page</div> }));
vi.mock("@/pages/RegisterPage", () => ({ default: () => <div>Register page</div> }));
vi.mock("@/pages/ForgotPasswordPage", () => ({ default: () => <div>Forgot password page</div> }));
vi.mock("@/pages/ResetPasswordPage", () => ({ default: () => <div>Reset password page</div> }));
vi.mock("@/pages/OperationPage", () => ({ default: () => <div>Operation page</div> }));
vi.mock("@/pages/ToolsPage", () => ({ default: () => <div>Tools page</div> }));
vi.mock("@/pages/MorePage", () => ({ default: () => <div>More page</div> }));
vi.mock("@/pages/HelpCenterPage", () => ({ default: () => <div>Help center page</div> }));
vi.mock("@/pages/HelpTopicDetailPage", () => ({ default: () => <div>Help topic detail page</div> }));
vi.mock("@/pages/SupportRequestPage", () => ({ default: () => <div>Support request page</div> }));
vi.mock("@/pages/SupportTicketsPage", () => ({ default: () => <div>Support tickets page</div> }));
vi.mock("@/pages/NotFound", () => ({ default: () => <div>Not found page</div> }));

function setRoute(path: string) {
  window.history.pushState({}, "", path);
}

describe("App route namespace wiring", () => {
  beforeEach(() => {
    authMock.user = null;
    authMock.loading = false;
    setRoute("/");
  });

  it("redirects anonymous root access to login (home publica e estatica)", async () => {
    render(<App />);

    await expect(screen.findByText("Login page", {}, { timeout: 5000 })).resolves.toBeInTheDocument();
    expect(window.location.pathname).toBe("/login");
  });

  it("shows root auth loading state before deciding between landing and app", () => {
    authMock.loading = true;

    render(<App />);

    expect(screen.getByRole("status", { name: "Preparando acesso" })).toBeInTheDocument();
    expect(screen.queryByText("Dashboard page")).not.toBeInTheDocument();
    expect(screen.queryByText("Login page")).not.toBeInTheDocument();
  });

  it("redirects authenticated root access to the app dashboard", async () => {
    authMock.user = { id: "user-123", email: "driver@spacetruck.test" };

    render(<App />);

    await expect(screen.findByText("Dashboard page", {}, { timeout: 5000 })).resolves.toBeInTheDocument();
    expect(window.location.pathname).toBe("/app");
  });

  // As 4 rotas de redirecionamento têm a mesma forma (rota de origem,
  // página de destino e caminho final): um único teste parametrizado
  // (Sonar S5976) em vez de 4 testes quase idênticos.
  it.each([
    ["/inicio", "Login page", "/login"],
    ["/trip/abc123", "Trip detail page", "/app/trip/abc123"],
    ["/px", "Space PX home page", "/app/px"],
    // O convite e links antigos usam o caminho legado /px/comunidades;
    // ele precisa resolver para a rota aninhada /app/px/comunidades.
    ["/px/comunidades", "Space PX communities page", "/app/px/comunidades"],
  ] as const)("redirects %s to %s", async (route, pageText, expectedPath) => {
    setRoute(route);

    render(<App />);

    await expect(screen.findByText(pageText, {}, { timeout: 5000 })).resolves.toBeInTheDocument();
    expect(window.location.pathname).toBe(expectedPath);
  });

  it("renders public auth routes outside the app namespace", async () => {
    setRoute("/login");

    render(<App />);

    await expect(screen.findByText("Login page", {}, { timeout: 5000 })).resolves.toBeInTheDocument();
    expect(screen.queryByText("Bottom navigation")).not.toBeInTheDocument();
  });

  it("renders the waiting access route behind auth guard wiring", async () => {
    setRoute("/aguardando");

    render(<App />);

    await expect(screen.findByText("Waiting access page", {}, { timeout: 5000 })).resolves.toBeInTheDocument();
  });

  it("renders internal app routes under /app", async () => {
    setRoute("/app/tools");

    render(<App />);

    await expect(screen.findByText("Tools page", {}, { timeout: 5000 })).resolves.toBeInTheDocument();
    expect(screen.getByText("Bottom navigation")).toBeInTheDocument();
  });

  it("redirects legacy internal routes to the app namespace preserving search and hash", async () => {
    setRoute("/history?period=month#summary");

    render(<App />);

    await expect(screen.findByText("History page", {}, { timeout: 5000 })).resolves.toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/history");
    expect(window.location.search).toBe("?period=month");
    expect(window.location.hash).toBe("#summary");
  });

  it("renders the Space PX home tab under /app/px with the internal tab bar", async () => {
    setRoute("/app/px");

    render(<App />);

    await expect(screen.findByText("Space PX home page", {}, { timeout: 5000 })).resolves.toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Navegação do Space PX" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Comunidades/i })).toBeInTheDocument();
    expect(screen.getByText("Bottom navigation")).toBeInTheDocument();
  });

  it("renders each Space PX tab route", async () => {
    const cases: Array<[string, string]> = [
      ["/app/px/avisos", "Space PX notices page"],
      ["/app/px/comunidades", "Space PX communities page"],
      ["/app/px/mercado", "Space PX market page"],
      ["/app/px/perfil", "Space PX profile page"],
    ];

    for (const [path, text] of cases) {
      setRoute(path);
      const { unmount } = render(<App />);
      await expect(screen.findByText(text, {}, { timeout: 5000 })).resolves.toBeInTheDocument();
      expect(screen.getByRole("navigation", { name: "Navegação do Space PX" })).toBeInTheDocument();
      unmount();
    }
  });

  it("renders the top-level not found page for unknown public routes", async () => {
    setRoute("/unknown-public-route");

    render(<App />);

    await expect(screen.findByText("Not found page", {}, { timeout: 5000 })).resolves.toBeInTheDocument();
  });
});

import { render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import App from "@/App";
import type { Trip } from "@/types";

vi.mock("@/context/AuthContext", () => ({
  AuthProvider: ({ children }: PropsWithChildren) => children,
}));
vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "motorista-1" }, loading: false }),
}));
vi.mock("@/features/access/useAccessProfile", () => ({
  useAccessProfile: () => ({ data: { role: "user", accessStatus: "approved" } }),
}));
vi.mock("@/components/OnboardingTour", () => ({ OnboardingTour: () => null }));
// Peças flutuantes do app inteiro não são o alvo deste teste e pesam
// na renderização sob o CI lento.
vi.mock("@/components/BinoChat", () => ({ BinoChat: () => null }));
vi.mock("@/components/BottomNav", () => ({ BottomNav: () => null }));
vi.mock("@/components/TollDiagnosticFloatingPanel", () => ({
  TollDiagnosticFloatingPanel: () => null,
}));
vi.mock("@/components/DevPreviewBadge", () => ({ DevPreviewBadge: () => null }));
// As outras telas não são o alvo: mock leve corta o grafo de imports
// do App inteiro, que estourava o tempo no CI lento.
vi.mock("@/pages/LandingPage", () => ({ default: () => null }));
vi.mock("@/pages/WaitingAccessPage", () => ({ default: () => null }));
vi.mock("@/pages/Dashboard", () => ({ default: () => null }));
vi.mock("@/pages/VehiclesPage", () => ({ default: () => null }));
vi.mock("@/pages/NewTripPage", () => ({ default: () => null }));
vi.mock("@/pages/ActiveTripRedirectPage", () => ({ default: () => null }));
vi.mock("@/pages/FreightAnalysisPage", () => ({ default: () => null }));
vi.mock("@/pages/HistoryPage", () => ({ default: () => null }));
vi.mock("@/pages/ProfilePage", () => ({ default: () => null }));
vi.mock("@/pages/MaintenancePage", () => ({ default: () => null }));
vi.mock("@/pages/PersonalExpensesPage", () => ({ default: () => null }));
vi.mock("@/pages/PXInvitePage", () => ({ default: () => null }));
vi.mock("@/pages/LoginPage", () => ({ default: () => null }));
vi.mock("@/pages/RegisterPage", () => ({ default: () => null }));
vi.mock("@/pages/ForgotPasswordPage", () => ({ default: () => null }));
vi.mock("@/pages/ResetPasswordPage", () => ({ default: () => null }));
vi.mock("@/pages/OperationPage", () => ({ default: () => null }));
vi.mock("@/pages/ToolsPage", () => ({ default: () => null }));
vi.mock("@/pages/MorePage", () => ({ default: () => null }));
vi.mock("@/pages/HelpCenterPage", () => ({ default: () => null }));
vi.mock("@/pages/HelpTopicDetailPage", () => ({ default: () => null }));
vi.mock("@/pages/SupportRequestPage", () => ({ default: () => null }));
vi.mock("@/pages/SupportTicketsPage", () => ({ default: () => null }));
vi.mock("@/pages/NotFound", () => ({ default: () => null }));
// O alvo é a rota/guarda de acesso abrir a tela da viagem pelo ID;
// a tela em si já tem testes próprios (TripDetailPage.km-basis).
vi.mock("@/pages/TripDetailPage", async () => {
  const { useParams } = await import("react-router-dom");
  function TripDetailPageMock() {
    const { id } = useParams();
    return <div>Viagem em andamento {id}</div>;
  }
  return { default: TripDetailPageMock };
});
vi.mock("@/pages/space-px/SpacePXLayout", () => ({ default: () => null }));
vi.mock("@/pages/space-px/SpacePXHomePage", () => ({ default: () => null }));
vi.mock("@/pages/space-px/SpacePXNoticesPage", () => ({ default: () => null }));
vi.mock("@/pages/space-px/SpacePXCommunitiesPage", () => ({ default: () => null }));
vi.mock("@/pages/space-px/SpacePXMarketPage", () => ({ default: () => null }));
vi.mock("@/pages/space-px/SpacePXProfilePage", () => ({ default: () => null }));
vi.mock("@/context/AppContext", () => ({
  AppProvider: ({ children }: PropsWithChildren) => children,
}));
vi.mock("@/context/app-context", () => {
  const trip: Trip = {
    id: "123",
    vehicleId: "veiculo-1",
    status: "open",
    estimatedDistance: 300,
    createdAt: "2026-11-17T12:00:00Z",
    freights: [],
    fuelings: [],
    expenses: [],
    personalExpenses: [],
  };
  return { useApp: () => ({ data: { trips: [trip], vehicles: [], maintenanceServices: [] } }) };
});

it("abre a viagem pelo ID no link direto de um motorista com acesso aprovado", { timeout: 40000 }, async () => {
  window.history.replaceState(null, "", "/app/trip/123");
  try {
    render(<App />);
    // Rota preguiçosa (lazy) pode passar de 1s no CI lento; o padrão do
    // findByText é 1s e fazia este teste falhar de forma intermitente.
    expect(
      await screen.findByText("Viagem em andamento 123", {}, { timeout: 25000 }),
    ).toBeVisible();
  } finally {
    window.history.replaceState(null, "", "/");
  }
});

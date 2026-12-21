import { lazy, Suspense, useEffect } from "react";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { AuthProvider } from "@/context/AuthContext";
import { AppProvider } from "@/context/AppContext";
import { AccessGuard } from "@/components/AccessGuard";
import { AuthGuard } from "@/components/AuthGuard";
import { BottomNav } from "@/components/BottomNav";
const BinoChat = lazy(() => import("@/components/BinoChat").then((m) => ({ default: m.BinoChat })));
const OnboardingTour = lazy(() => import("@/components/OnboardingTour").then((m) => ({ default: m.OnboardingTour })));
const DevPreviewBadge = lazy(() => import("@/components/DevPreviewBadge").then((m) => ({ default: m.DevPreviewBadge })));
const TollDiagnosticFloatingPanel = lazy(() => import("@/components/TollDiagnosticFloatingPanel").then((m) => ({ default: m.TollDiagnosticFloatingPanel })));
import { SUPPORT_REQUEST_ROUTE } from "@/features/help/supportRequestOptions";
import { appPath, legacyToAppPath, nestedRoutePath } from "@/lib/routes";
import { useAuth } from "@/context/auth-context";
import { SimulacaoPonteCard } from "@/components/SimulacaoPonteCard";
import { listenNativeAuthCallback } from "@/features/auth/nativeOAuth";
import { listenNativeBackButton } from "@/lib/nativeBridge";
import { confirmOtaAppReady } from "@/lib/otaUpdate";
import { authErrorMessage } from "@/features/auth/authErrors";
import { toast } from "@/hooks/use-toast";
const WaitingAccessPage = lazy(() => import("./pages/WaitingAccessPage"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const VehiclesPage = lazy(() => import("./pages/VehiclesPage"));
const NewTripPage = lazy(() => import("./pages/NewTripPage"));
const TripDetailPage = lazy(() => import("./pages/TripDetailPage"));
const ActiveTripRedirectPage = lazy(() => import("./pages/ActiveTripRedirectPage"));
const FreightAnalysisPage = lazy(() => import("./pages/FreightAnalysisPage"));
const HistoryPage = lazy(() => import("./pages/HistoryPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const MaintenancePage = lazy(() => import("./pages/MaintenancePage"));
const PersonalExpensesPage = lazy(() => import("./pages/PersonalExpensesPage"));
const PXInvitePage = lazy(() => import("./pages/PXInvitePage"));
const SpacePXLayout = lazy(() => import("./pages/space-px/SpacePXLayout"));
const SpacePXHomePage = lazy(() => import("./pages/space-px/SpacePXHomePage"));
const SpacePXNoticesPage = lazy(() => import("./pages/space-px/SpacePXNoticesPage"));
const SpacePXCommunitiesPage = lazy(() => import("./pages/space-px/SpacePXCommunitiesPage"));
const SpacePXMarketPage = lazy(() => import("./pages/space-px/SpacePXMarketPage"));
const SpacePXProfilePage = lazy(() => import("./pages/space-px/SpacePXProfilePage"));
const LoginPage = lazy(() => import("./pages/LoginPage"));
const RegisterPage = lazy(() => import("./pages/RegisterPage"));
const ForgotPasswordPage = lazy(() => import("./pages/ForgotPasswordPage"));
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage"));
const OperationPage = lazy(() => import("./pages/OperationPage"));
const ToolsPage = lazy(() => import("./pages/ToolsPage"));
const MorePage = lazy(() => import("./pages/MorePage"));
const AdminWaitlistBatchesPage = lazy(() => import("./pages/AdminWaitlistBatchesPage"));
const HelpCenterPage = lazy(() => import("./pages/HelpCenterPage"));
const HelpTopicDetailPage = lazy(() => import("./pages/HelpTopicDetailPage"));
const SupportRequestPage = lazy(() => import("./pages/SupportRequestPage"));
const SupportTicketsPage = lazy(() => import("./pages/SupportTicketsPage"));
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient();

/**
 * No APK, o retorno do login Google chega por deep link
 * (com.spacetruckapp.app://auth-callback): troca por sessão e cai na
 * mesma tela de espera da web. Na web não faz nada.
 */
function NativeAuthCallbackListener() {
  const navigate = useNavigate();

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    listenNativeAuthCallback((error, destination) => {
      if (error) {
        toast({
          title: "Erro ao entrar",
          description: authErrorMessage(error),
          variant: "destructive",
        });
        void navigate("/login", { replace: true });
      } else {
        void navigate(destination, {
          replace: true,
          state: destination === "/reset-password" ? { passwordRecovery: true } : undefined,
        });
      }
    })
      .then((stopListening) => {
        if (cancelled) stopListening();
        else stop = stopListening;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [navigate]);

  // OTA: só confirma que o pacote atual funciona depois que a
  // interface montou e pintou — confirmar antes desarmaria o
  // rollback de um pacote que abre em tela branca.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      requestAnimationFrame(() => void confirmOtaAppReady());
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    listenNativeBackButton()
      .then((stopListening) => {
        if (cancelled) stopListening();
        else stop = stopListening;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  return null;
}

function RouteFallback() {
  return (
    <div
      role="status"
      aria-label="Carregando"
      className="min-h-screen bg-background flex items-center justify-center"
    >
      <div
        aria-hidden="true"
        className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin"
      />
      <span className="sr-only">Carregando</span>
    </div>
  );
}

const LEGACY_INTERNAL_ROUTES = [
  "/vehicles",
  "/new-trip",
  "/trip/*",
  "/freight-analysis",
  "/history",
  "/perfil",
  "/operation",
  "/tools",
  "/more",
  "/help/*",
  SUPPORT_REQUEST_ROUTE,
  "/menu",
  "/maintenance",
  "/personal-expenses",
  "/px/*",
];

function RootRoute() {
  const { user, loading } = useAuth();

  if (loading) return <RouteFallback />;

  // A raiz "/" é a home pública estática (index.html), fora da SPA.
  // Se a SPA for aberta na raiz (dev, link antigo), logado vai pro app
  // e deslogado vai pro login, sem piscar landing de teste.
  return <Navigate to={user ? appPath() : "/login"} replace />;
}

function LegacyAppRedirect() {
  const location = useLocation();

  return (
    <Navigate
      to={`${legacyToAppPath(location.pathname)}${location.search}${location.hash}`}
      replace
    />
  );
}

function ProtectedApp() {
  return (
    <AccessGuard>
      <AppProvider>
        <SimulacaoPonteCard />
        <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route index element={<Dashboard />} />
          <Route path={nestedRoutePath("/vehicles")} element={<VehiclesPage />} />
          <Route path={nestedRoutePath("/new-trip")} element={<NewTripPage />} />
          <Route path={nestedRoutePath("/trip/ativa")} element={<ActiveTripRedirectPage />} />
          <Route path={nestedRoutePath("/trip/:id")} element={<TripDetailPage />} />
          <Route path={nestedRoutePath("/freight-analysis")} element={<FreightAnalysisPage />} />
          <Route path={nestedRoutePath("/history")} element={<HistoryPage />} />
          <Route path={nestedRoutePath("/perfil")} element={<ProfilePage />} />
          <Route path={nestedRoutePath("/operation")} element={<OperationPage />} />
          <Route path={nestedRoutePath("/tools")} element={<ToolsPage />} />
          <Route path={nestedRoutePath("/more")} element={<MorePage />} />
          <Route path={nestedRoutePath("/admin/lotes")} element={<AdminWaitlistBatchesPage />} />
          <Route path={nestedRoutePath("/help")} element={<HelpCenterPage />} />
          <Route path={nestedRoutePath("/help/topico/:topicId")} element={<HelpTopicDetailPage />} />
          <Route path={nestedRoutePath("/help/tickets")} element={<SupportTicketsPage />} />
          <Route path={nestedRoutePath(SUPPORT_REQUEST_ROUTE)} element={<SupportRequestPage />} />
          <Route path={nestedRoutePath("/menu")} element={<ProfilePage />} />
          <Route path={nestedRoutePath("/maintenance")} element={<MaintenancePage />} />
          <Route path={nestedRoutePath("/personal-expenses")} element={<PersonalExpensesPage />} />
          <Route path={nestedRoutePath("/px")} element={<SpacePXLayout />}>
            <Route index element={<SpacePXHomePage />} />
            <Route path="avisos" element={<SpacePXNoticesPage />} />
            <Route path="comunidades" element={<SpacePXCommunitiesPage />} />
            <Route path="mercado" element={<SpacePXMarketPage />} />
            <Route path="perfil" element={<SpacePXProfilePage />} />
          </Route>
          <Route path={nestedRoutePath("/px/convite/:channelId")} element={<PXInvitePage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
        <BottomNav />
        <Suspense fallback={null}>
          <OnboardingTour />
          <BinoChat />
          <TollDiagnosticFloatingPanel />
          <DevPreviewBadge />
        </Suspense>
      </AppProvider>
    </AccessGuard>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <AuthProvider>
        <Toaster />
        <BrowserRouter>
          <NativeAuthCallbackListener />
          <Suspense fallback={<RouteFallback />}>
          <Routes>
            {/* Public routes */}
            <Route path="/" element={<RootRoute />} />
            <Route path="/inicio" element={<Navigate to="/" replace />} />
            <Route path="/app.html" element={<Navigate to={appPath()} replace />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />

            {/* Authenticated beta access route */}
            <Route
              path="/aguardando"
              element={
                <AuthGuard>
                  <WaitingAccessPage />
                </AuthGuard>
              }
            />

            {/* Protected app routes */}
            <Route path={`${appPath()}/*`} element={<ProtectedApp />} />

            {/* Temporary legacy internal route redirects */}
            {LEGACY_INTERNAL_ROUTES.map((path) => (
              <Route key={path} path={path} element={<LegacyAppRedirect />} />
            ))}

            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;

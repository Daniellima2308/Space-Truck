import { ScreenLoading } from "@/components/ScreenLoading";
import { useAuth } from "@/context/auth-context";
import { Navigate } from "react-router-dom";
import { isDevPreviewActive } from "@/lib/devPreview";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();

  if (loading) return <ScreenLoading layout="account" label="Verificando acesso" />;

  // Dev preview bypass — only works when VITE_ENABLE_DEV_PREVIEW=true
  if (!user && isDevPreviewActive()) {
    return <>{children}</>;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

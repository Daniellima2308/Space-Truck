import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate, Link, Navigate } from "react-router-dom";
import { useAuth } from "@/context/auth-context";
import { toast } from "@/hooks/use-toast";
import { useBrandAsset } from "@/hooks/use-brand-asset";
import { isDevPreviewEnabled, activateDevPreview } from "@/lib/devPreview";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { PasswordField } from "@/components/auth/PasswordField";
import { authErrorMessage } from "@/features/auth/authErrors";

const LoginPage = () => {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const logoSrc = useBrandAsset("logoWithSlogan");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center" role="status" aria-label="Carregando">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (user) return <Navigate to="/" replace />;

  const handleGoogle = async () => {
    setSubmitting(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/aguardando` },
    });
    if (error) {
      toast({ title: "Erro ao entrar com Google", description: authErrorMessage(error), variant: "destructive" });
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    setSubmitting(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      toast({ title: "Erro ao entrar", description: authErrorMessage(error), variant: "destructive" });
      setSubmitting(false);
    } else {
      navigate("/");
    }
  };

  return (
    <main className="min-h-screen bg-background flex flex-col items-center justify-center px-6 py-10">
      <div className="w-full max-w-sm space-y-8">
        <div className="flex flex-col items-center pt-2">
          <a href="/" aria-label="Voltar pra página inicial do Space Truck">
            <img src={logoSrc} alt="Space Truck" className="h-28 w-auto drop-shadow-[0_4px_32px_rgba(0,0,0,0.4)]" />
          </a>
          <h1 className="mt-6 text-xl font-bold text-foreground">Bem-vindo de volta</h1>
        </div>

        <GoogleButton onClick={handleGoogle} disabled={submitting} />

        <div className="flex items-center gap-4" aria-hidden="true">
          <div className="flex-1 h-px bg-border/60" />
          <span className="text-xs text-muted-foreground uppercase tracking-widest font-medium">ou entre com e-mail</span>
          <div className="flex-1 h-px bg-border/60" />
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="mb-1.5 block text-sm font-semibold text-foreground">
              E-mail
            </label>
            <input
              id="login-email"
              type="email"
              inputMode="email"
              placeholder="teu@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input-field w-full text-base py-3.5 rounded-xl"
              autoComplete="email"
              required
            />
          </div>
          <PasswordField
            id="login-password"
            label="Senha"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
            placeholder="Tua senha"
          />
          <button
            type="submit"
            disabled={submitting}
            className="w-full gradient-profit text-primary-foreground rounded-xl py-3.5 text-base font-bold hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
          >
            {submitting ? "Entrando…" : "Acessar minha conta"}
          </button>
        </form>

        <div className="flex flex-col items-center gap-3 text-sm pb-4">
          <Link to="/register" className="text-primary-text hover:underline font-semibold">
            Ainda não tem conta? Entra na fila do acesso antecipado
          </Link>
          <Link to="/forgot-password" className="text-muted-foreground hover:text-foreground text-xs">
            Esqueci minha senha
          </Link>
        </div>

        {isDevPreviewEnabled() && (
          <div className="flex justify-center pb-6">
            <button
              type="button"
              onClick={() => {
                activateDevPreview();
                navigate("/");
              }}
              aria-label="Ativar modo preview de desenvolvimento"
              className="text-[11px] text-muted-foreground/60 hover:text-muted-foreground border border-border/40 hover:border-border rounded-lg px-3 py-1.5 transition-colors"
            >
              Entrar em modo preview
            </button>
          </div>
        )}
      </div>
    </main>
  );
};

export default LoginPage;

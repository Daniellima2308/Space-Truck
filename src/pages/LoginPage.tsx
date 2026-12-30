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
import { isNativeApp, openExternalUrl, publicUrl } from "@/lib/nativeBridge";
import { signInWithGoogle } from "@/features/auth/nativeOAuth";

function openPublicPage(event: React.MouseEvent<HTMLAnchorElement>) {
  if (!isNativeApp()) return;
  event.preventDefault();
  void openExternalUrl(event.currentTarget.href).catch(() => {
    toast({ title: "Não deu pra abrir a página", description: "Confere a conexão e tenta de novo." });
  });
}

const LoginPage = () => {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const logoSrc = useBrandAsset("wordmarkHorizontal");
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
    const { error } = await signInWithGoogle();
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
    <main className="min-h-screen bg-background px-5 py-6 text-foreground sm:py-10 lg:grid lg:place-items-center">
      <div className="mx-auto grid w-full max-w-sm gap-7 lg:max-w-5xl lg:grid-cols-2 lg:items-center lg:gap-20">
        <div className="space-y-5">
          <a href={publicUrl("/")} aria-label="Voltar pra página inicial do Space Truck"
            onClick={openPublicPage}
            className="mx-auto flex min-h-11 w-fit items-center gap-2 rounded-lg focus-visible:outline-ring lg:ml-0">
            <img src="/site/simbolo.webp" alt="" width="44" height="36" />
            <img src={logoSrc} alt="Space Truck" className="w-40" />
          </a>
          <a href={publicUrl("/#instrumento")} onClick={openPublicPage}
            className="group relative block overflow-hidden rounded-2xl border border-border bg-card p-4 focus-visible:outline-ring lg:min-h-96 lg:p-8">
            <div className="relative z-10 w-[68%] lg:w-[60%]">
              <p className="text-lg font-bold leading-tight tracking-tight lg:text-4xl">Quanto sobra do teu frete?</p>
              <p className="mt-3 hidden max-w-60 text-base leading-relaxed text-muted-foreground lg:block">
                Testa um trecho com diesel, pedágios e comissão. Vê a sobra antes de fechar a carga.
              </p>
              <span className="mt-3 inline-flex items-center gap-2 text-sm font-bold text-primary-text group-hover:underline lg:text-base">
                Simular sem cadastro <span aria-hidden="true">→</span>
              </span>
            </div>
            <img src="/site/bino-360.webp" alt="" width="360" decoding="async"
              className="pointer-events-none absolute bottom-0 right-0 max-h-[96%] w-[31%] max-w-28 object-contain object-bottom motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover:scale-[1.025] lg:-right-4 lg:w-[48%] lg:max-w-none" />
          </a>
        </div>
        <div className="space-y-5">
          <h1 className="text-xl font-bold lg:text-2xl">Entrar na minha conta</h1>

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

          <div className="flex flex-col items-center gap-1 pb-3 text-center text-sm">
            <Link to="/register" className="flex min-h-11 items-center font-semibold text-primary-text hover:underline">
              Ainda não tem conta? Entre na fila do acesso antecipado
            </Link>
            <Link to="/forgot-password" className="flex min-h-11 items-center text-muted-foreground hover:text-foreground">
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
      </div>
    </main>
  );
};

export default LoginPage;

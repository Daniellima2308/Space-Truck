import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Link } from "react-router-dom";
import { toast } from "@/hooks/use-toast";
import { useBrandAsset } from "@/hooks/use-brand-asset";
import { authErrorMessage } from "@/features/auth/authErrors";
import { isNativeApp, NATIVE_AUTH_REDIRECT_URL } from "@/features/auth/nativeOAuth";

const ForgotPasswordPage = () => {
  const logoSrc = useBrandAsset("logoWithSlogan");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    setSubmitting(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: isNativeApp() ? NATIVE_AUTH_REDIRECT_URL : `${window.location.origin}/reset-password`,
    });
    if (error) {
      toast({ title: "Não deu pra enviar", description: authErrorMessage(error), variant: "destructive" });
    } else {
      setSent(true);
    }
    setSubmitting(false);
  };

  return (
    <main className="min-h-screen bg-background flex flex-col items-center justify-center px-6 py-10">
      <div className="w-full max-w-sm space-y-8">
        <div className="flex flex-col items-center pt-2">
          <Link to="/" aria-label="Voltar pra página inicial do Space Truck">
            <img src={logoSrc} alt="Space Truck" className="h-20 w-auto drop-shadow-[0_4px_32px_rgba(0,0,0,0.4)]" />
          </Link>
          <h1 className="mt-6 text-xl font-bold text-foreground">Recuperar acesso</h1>
          <p className="mt-2 text-center text-sm text-muted-foreground">
            A gente manda um link pro teu e-mail pra tu criar uma senha nova.
          </p>
        </div>

        {sent ? (
          <div className="text-center space-y-5" role="status">
            <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center mx-auto">
              <svg className="w-7 h-7 text-primary-text" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>
            </div>
            <p className="text-muted-foreground text-sm">
              Se esse e-mail tiver conta, o link de recuperação chega em <strong className="text-foreground">{email}</strong>. Confere também o spam.
            </p>
            <Link to="/login" className="text-primary-text hover:underline font-semibold text-sm">Voltar ao login</Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="forgot-email" className="mb-1.5 block text-sm font-semibold text-foreground">
                E-mail da conta
              </label>
              <input
                id="forgot-email"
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
            <button
              type="submit"
              disabled={submitting}
              className="w-full gradient-profit text-primary-foreground rounded-xl py-3.5 text-base font-bold hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
            >
              {submitting ? "Enviando…" : "Enviar link de recuperação"}
            </button>
            <div className="text-center pt-2">
              <Link to="/login" className="text-sm text-muted-foreground hover:text-foreground">Voltar ao login</Link>
            </div>
          </form>
        )}
      </div>
    </main>
  );
};

export default ForgotPasswordPage;

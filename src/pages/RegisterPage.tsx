import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate, Link, Navigate } from "react-router-dom";
import { useAuth } from "@/context/auth-context";
import { toast } from "@/hooks/use-toast";
import { useBrandAsset } from "@/hooks/use-brand-asset";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { PasswordField } from "@/components/auth/PasswordField";
import { authErrorMessage } from "@/features/auth/authErrors";
import { isNativeApp, NATIVE_AUTH_REDIRECT_URL, signInWithGoogle } from "@/features/auth/nativeOAuth";
import { buildLegalAcceptance, storePendingLegalAcceptance } from "@/features/auth/legalAcceptance";
import { LEGAL_MICRO } from "@/lib/legalConfig";
import {
  readSignupMarksFromSearch,
  type SignupMarks,
  signupMarksMetadata,
  storePendingSignupMarks,
} from "@/features/access/waitlistGift";

const RegisterPage = () => {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const logoSrc = useBrandAsset("logoWithSlogan");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [novidades, setNovidades] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Marcas do link (indicação de amigo ou palavra do Instagram): o
  // cadastro é igual pra todo mundo, na fila; o benefício fica registrado.
  const [signupMarks] = useState<SignupMarks>(() =>
    typeof window === "undefined" ? {} : readSignupMarksFromSearch(window.location.search),
  );

const acceptanceOrigin = signupMarks.origin ?? (signupMarks.referralCode ? "indicacao" : undefined);

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center" role="status" aria-label="Carregando">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (user) return <Navigate to="/" replace />;

  const handleGoogle = async () => {
    if (!accepted) return;
    // OAuth não carrega metadata: o aceite fica no aparelho e é gravado
    // na conta no primeiro acesso (tela /aguardando).
    storePendingLegalAcceptance(buildLegalAcceptance(new Date(), { origin: acceptanceOrigin || undefined, marketingConsent: novidades }));
    storePendingSignupMarks(signupMarks);
    setSubmitting(true);
    const { error } = await signInWithGoogle();
    if (error) {
      toast({ title: "Erro ao entrar com Google", description: authErrorMessage(error), variant: "destructive" });
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password || !name || !accepted) return;
    setSubmitting(true);
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: name, legal_acceptance: buildLegalAcceptance(new Date(), { origin: acceptanceOrigin || undefined, marketingConsent: novidades }), ...signupMarksMetadata(signupMarks) },
        emailRedirectTo: isNativeApp() ? NATIVE_AUTH_REDIRECT_URL : `${window.location.origin}/aguardando`,
      },
    });
    if (error) {
      toast({ title: "Erro ao criar conta", description: authErrorMessage(error), variant: "destructive" });
    } else {
      toast({
        title: "Conta criada, lugar guardado na fila do acesso antecipado!",
        description: "Confirma teu e-mail pelo link que a gente mandou. Quando tua vez chegar, avisamos nesse mesmo e-mail.",
      });
      navigate("/login");
    }
    setSubmitting(false);
  };

  return (
    <main className="min-h-screen bg-background flex flex-col items-center justify-center px-6 py-10">
      <div className="w-full max-w-sm space-y-8">
        <div className="flex flex-col items-center pt-2">
          <a href="/" aria-label="Voltar pra página inicial do Space Truck">
            <img src={logoSrc} alt="Space Truck" className="h-24 w-auto drop-shadow-[0_4px_32px_rgba(0,0,0,0.4)]" />
          </a>
          <h1 className="mt-6 text-xl font-bold text-foreground">Entra na fila do acesso antecipado</h1>
          <p className="mt-2 text-center text-sm leading-relaxed text-muted-foreground">
            Tu entra na fila. A gente libera em lotes, por ordem de chegada: quem entrou primeiro, entra primeiro. Quando tua vez chegar, a gente te avisa no e-mail do cadastro. Sem pagar nada pra esperar, sem pedir cartão.
          </p>
        </div>

        <GoogleButton onClick={handleGoogle} disabled={submitting || !accepted} label="Entrar na fila do acesso antecipado com Google" />

        <div className="flex items-center gap-4" aria-hidden="true">
          <div className="flex-1 h-px bg-border/60" />
          <span className="text-xs text-muted-foreground uppercase tracking-widest font-medium">ou com e-mail</span>
          <div className="flex-1 h-px bg-border/60" />
        </div>

        <form onSubmit={handleRegister} className="space-y-4">
          <div>
            <label htmlFor="register-name" className="mb-1.5 block text-sm font-semibold text-foreground">
              Teu nome
            </label>
            <input
              id="register-name"
              type="text"
              placeholder="Nome completo"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="input-field w-full text-base py-3.5 rounded-xl"
              autoComplete="name"
              required
            />
          </div>
          <div>
            <label htmlFor="register-email" className="mb-1.5 block text-sm font-semibold text-foreground">
              E-mail
            </label>
            <input
              id="register-email"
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
            id="register-password"
            label="Senha"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            placeholder="Mínimo 6 caracteres"
            minLength={6}
          />

          <label htmlFor="register-legal" className="flex cursor-pointer items-start gap-3 rounded-xl border border-border/70 bg-secondary/40 p-3.5">
            <input
              id="register-legal"
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(var(--primary))]"
              required
            />
            <span className="text-sm leading-relaxed text-muted-foreground">
              Li e concordo com os{" "}
              <a href="https://spacetruckapp.com/termos" target="_blank" rel="noreferrer" className="font-semibold text-primary-text underline underline-offset-2">
                Termos de Uso
              </a>{" "}
              e a{" "}
              <a href="https://spacetruckapp.com/privacidade" target="_blank" rel="noreferrer" className="font-semibold text-primary-text underline underline-offset-2">
                Política de Privacidade
              </a>{" "}
              (v1.2). Entendo que a fila é gratuita, sem data fixa de liberação, e autorizo receber o aviso de abertura do meu lote no e-mail cadastrado (e WhatsApp, quando disponível).
            </span>
          </label>

          <label htmlFor="register-novidades" className="flex cursor-pointer items-start gap-3 rounded-xl border border-border/70 bg-secondary/40 p-3.5">
            <input
              id="register-novidades"
              type="checkbox"
              checked={novidades}
              onChange={(e) => setNovidades(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(var(--primary))]"
            />
            <span className="text-sm leading-relaxed text-muted-foreground">{LEGAL_MICRO.cadastroNovidades}</span>
          </label>

          <button
            type="submit"
            disabled={submitting || !accepted}
            className="w-full gradient-profit text-primary-foreground rounded-xl py-3.5 text-base font-bold hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
          >
            {submitting ? "Criando tua conta…" : "Entrar na fila do acesso antecipado"}
          </button>
          {!accepted && (
            <p className="text-center text-xs text-muted-foreground">
              Aceita os Termos e a Privacidade pra liberar o cadastro.
            </p>
          )}
        </form>

        <div className="text-center pb-4">
          <Link to="/login" className="text-sm text-muted-foreground hover:text-foreground">
            Já tem conta? <span className="text-primary-text font-semibold">Entrar</span>
          </Link>
        </div>
      </div>
    </main>
  );
};

export default RegisterPage;

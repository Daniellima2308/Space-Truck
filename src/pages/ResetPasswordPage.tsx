import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { toast } from "@/hooks/use-toast";
import { useBrandAsset } from "@/hooks/use-brand-asset";
import { PasswordField } from "@/components/auth/PasswordField";
import { authErrorMessage } from "@/features/auth/authErrors";

const ResetPasswordPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const logoSrc = useBrandAsset("logoWithSlogan");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [ready, setReady] = useState(
    Boolean((location.state as { passwordRecovery?: boolean } | null)?.passwordRecovery),
  );

  useEffect(() => {
    if (window.location.hash.includes("type=recovery")) {
      setReady(true);
      return;
    }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setReady(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || password.length < 6) return;
    setSubmitting(true);
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      toast({ title: "Não deu pra trocar a senha", description: authErrorMessage(error), variant: "destructive" });
      setSubmitting(false);
    } else {
      toast({ title: "Senha alterada!", description: "Pronto, já pode rodar com a senha nova." });
      navigate("/");
    }
  };

  if (!ready) {
    return (
      <main className="min-h-screen bg-background flex flex-col items-center justify-center px-6 text-center">
        <p className="text-muted-foreground" role="status">Aguardando verificação do link…</p>
        <p className="mt-3 max-w-sm text-sm text-muted-foreground">
          Se nada acontecer, o link pode ter expirado.{" "}
          <Link to="/forgot-password" className="font-semibold text-primary-text underline underline-offset-2">
            Pede um novo link
          </Link>
          .
        </p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background flex flex-col items-center justify-center px-6 py-10">
      <div className="w-full max-w-sm space-y-8">
        <div className="flex flex-col items-center pt-2">
          <img src={logoSrc} alt="Space Truck" className="h-20 w-auto drop-shadow-[0_4px_32px_rgba(0,0,0,0.4)]" />
          <h1 className="mt-6 text-xl font-bold text-foreground">Defina tua nova senha</h1>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <PasswordField
            id="reset-password"
            label="Nova senha"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            placeholder="Mínimo 6 caracteres"
            minLength={6}
          />
          <button
            type="submit"
            disabled={submitting}
            className="w-full gradient-profit text-primary-foreground rounded-xl py-3.5 text-base font-bold hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
          >
            {submitting ? "Salvando…" : "Salvar nova senha"}
          </button>
        </form>
      </div>
    </main>
  );
};

export default ResetPasswordPage;

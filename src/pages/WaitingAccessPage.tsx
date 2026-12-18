import { useEffect, useState } from "react";
import { useAuth } from "@/context/auth-context";
import { isApprovedAccessProfile } from "@/features/access/accessTypes";
import { BINO_LANDING_ASSETS } from "@/features/access/waitingAccessAssets";
import { getWaitingAccessCopy } from "@/features/access/waitingAccessCopy";
import { useAccessProfile } from "@/features/access/useAccessProfile";
import {
  flushPendingSignupMarks,
  getMyWaitlistGift,
  referralLink,
  REFERRAL_SHARE_TEXT,
  type WaitlistGift,
} from "@/features/access/waitlistGift";
import {
  FontAwesomeIcon,
  iconCheckCircle,
  iconClock3,
  iconCopy,
  iconLogOut,
  iconShare2,
  iconShield,
  iconSparkles,
  iconTruck,
  iconUsers,
} from "@/lib/icons";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { flushPendingLegalAcceptance } from "@/features/auth/legalAcceptance";
import { toast } from "@/hooks/use-toast";

const WaitingAccessPage = () => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const accessProfileQuery = useAccessProfile(user?.id);
  const accessStatus = accessProfileQuery.data?.accessStatus;
  const copy = getWaitingAccessCopy(accessStatus);
  const isWaitlisted = accessStatus === "waitlisted";
  const [gift, setGift] = useState<WaitlistGift | null>(null);

  // Cadastro pelo Google: grava na conta o aceite legal e as marcas de
  // origem/indicação dados na tela de cadastro (OAuth não carrega
  // metadata no redirect).
  useEffect(() => {
    if (!user) return;
    void flushPendingLegalAcceptance((attrs) => supabase.auth.updateUser(attrs));
  }, [user]);

  // Tela do presente: número na fila, selo e link pessoal. Sem número
  // inventado: se o banco ainda não responde, mostra só o lugar guardado.
  useEffect(() => {
    if (!user || !isWaitlisted) return;
    let cancelled = false;
    // Reivindica as marcas do Google antes de ler o presente, pra
    // mensagem de benefício registrado não ficar pra trás.
    void flushPendingSignupMarks()
      .then(() => getMyWaitlistGift())
      .then((data) => {
        if (!cancelled) setGift(data);
      });
    return () => {
      cancelled = true;
    };
  }, [user, isWaitlisted]);

  useEffect(() => {
    if (isApprovedAccessProfile(accessProfileQuery.data)) {
      navigate("/", { replace: true });
    }
  }, [accessProfileQuery.data, navigate]);

  const shareReferral = async () => {
    if (!gift) return;
    const url = referralLink(gift.referralCode);
    if (navigator.share) {
      try {
        await navigator.share({ title: "Space-Truck", text: REFERRAL_SHARE_TEXT, url });
        return;
      } catch {
        // Pessoa fechou a folha de compartilhar: nada a fazer.
        return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${REFERRAL_SHARE_TEXT} ${url}`);
      toast({ title: "Link copiado!", description: "Cola no WhatsApp e chama teu parceiro de estrada." });
    } catch {
      toast({ title: "Teu link pessoal", description: url });
    }
  };

  return (
    <main className="min-h-screen overflow-hidden bg-background text-foreground">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(circle_at_top_left,hsl(var(--primary)/0.18),transparent_34%),radial-gradient(circle_at_bottom_right,hsl(var(--profit)/0.12),transparent_30%)]" />

      <section className="mx-auto flex min-h-screen w-full max-w-6xl flex-col justify-center px-4 py-10 sm:px-6">
        <div className="mb-8 flex items-center justify-between gap-4">
          <Link to="/inicio" className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
              <FontAwesomeIcon icon={iconTruck} aria-hidden="true" className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-black uppercase tracking-[0.18em]">Space Truck</p>
              <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-muted-foreground">Fila do acesso antecipado</p>
            </div>
          </Link>

          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border/70 bg-secondary/50 px-4 py-2 text-xs font-bold text-muted-foreground transition-colors hover:text-foreground"
          >
            <FontAwesomeIcon icon={iconLogOut} aria-hidden="true" className="h-3.5 w-3.5" />
            Sair
          </button>
        </div>

        <div className="grid items-center gap-8 lg:grid-cols-[1.05fr_0.95fr]">
          <div className="rounded-[2rem] border border-primary/20 bg-secondary/35 p-6 shadow-2xl shadow-primary/5 backdrop-blur sm:p-8">
            <div className={`mb-6 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold uppercase tracking-[0.18em] ${copy.badgeTone}`}>
              <FontAwesomeIcon icon={copy.icon} aria-hidden="true" className={`h-3.5 w-3.5 ${copy.iconTone}`} />
              {copy.badge}
            </div>

            <h1 className="max-w-2xl text-4xl font-black leading-tight tracking-tight text-foreground sm:text-5xl">
              {copy.heading}
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              {copy.message}
            </p>

            {isWaitlisted && (
              <div className="mt-8 rounded-3xl border border-profit/30 bg-profit/10 p-5" aria-live="polite">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-2 rounded-full bg-profit px-3 py-1.5 text-xs font-black uppercase tracking-[0.14em] text-black">
                    <FontAwesomeIcon icon={iconSparkles} aria-hidden="true" className="h-3.5 w-3.5" />
                    Acesso antecipado garantido
                  </span>
                  {gift?.founderBadge && (
                    <span className="inline-flex items-center gap-2 rounded-full border border-profit/50 bg-background/80 px-3 py-1.5 text-xs font-black uppercase tracking-[0.14em] text-foreground">
                      <FontAwesomeIcon icon={iconUsers} aria-hidden="true" className="h-3.5 w-3.5" />
                      Parceiro fundador
                    </span>
                  )}
                </div>

                {gift ? (
                  <p className="mt-4 text-base leading-relaxed text-foreground">
                    Teu número na fila é{" "}
                    <strong className="text-3xl font-black tabular-nums tracking-tight">
                      {gift.queuePosition.toLocaleString("pt-BR")}
                    </strong>
                    .{" "}
                    {gift.signupOrigin === "instagram" || gift.signupKeyword
                      ? "Teu benefício de acesso antecipado ficou registrado na conta."
                      : "Teu lugar tá guardado na ordem de chegada."}
                  </p>
                ) : (
                  <p className="mt-4 text-base leading-relaxed text-foreground">
                    Teu lugar tá guardado na ordem de chegada.
                  </p>
                )}

                <ol className="mt-4 space-y-2 text-sm leading-relaxed text-muted-foreground">
                  <li><strong className="text-foreground">1.</strong> Tu já tá na fila, sem pagar nada pra esperar.</li>
                  <li><strong className="text-foreground">2.</strong> A gente libera em lotes, por ordem de chegada: quem entrou primeiro, entra primeiro.</li>
                  <li><strong className="text-foreground">3.</strong> Quando for tua vez, a gente te avisa no e-mail do cadastro com teu link pessoal de entrada.</li>
                </ol>

                {gift && (
                  <div className="mt-5 rounded-2xl border border-border/70 bg-background/70 p-4">
                    <p className="text-sm font-bold text-foreground">Chama um parceiro de estrada e sobe na fila</p>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                      Cada amigo que se cadastrar pelo teu link e confirmar o e-mail te adianta na fila.
                      Com 3 amigos confirmados, tu ganha o selo de parceiro fundador.
                      {gift.confirmedReferrals > 0 &&
                        ` Tu já tem ${gift.confirmedReferrals} ${gift.confirmedReferrals === 1 ? "amigo confirmado" : "amigos confirmados"}.`}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <code className="rounded-lg bg-secondary px-3 py-2 text-sm font-bold tracking-wide">
                        {gift.referralCode}
                      </code>
                      <button
                        type="button"
                        onClick={() => void shareReferral()}
                        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <FontAwesomeIcon icon={iconShare2} aria-hidden="true" className="h-4 w-4" />
                        Compartilhar meu link
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const link = referralLink(gift.referralCode);
                          if (!navigator.clipboard) {
                            toast({ title: "Teu link pessoal", description: link });
                            return;
                          }
                          void navigator.clipboard
                            .writeText(link)
                            .then(() => toast({ title: "Link copiado!" }))
                            .catch(() => toast({ title: "Teu link pessoal", description: link }));
                        }}
                        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border/70 px-4 py-2.5 text-sm font-bold text-foreground transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <FontAwesomeIcon icon={iconCopy} aria-hidden="true" className="h-4 w-4" />
                        Copiar link
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="mt-8 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-border/70 bg-background/70 p-4">
                <FontAwesomeIcon icon={iconCheckCircle} aria-hidden="true" className="mb-3 h-5 w-5 text-profit" />
                <p className="text-sm font-bold">Conta registrada</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Seu cadastro já está vinculado ao e-mail usado no login.</p>
              </div>
              <div className="rounded-2xl border border-border/70 bg-background/70 p-4">
                <FontAwesomeIcon icon={iconClock3} aria-hidden="true" className="mb-3 h-5 w-5 text-warning" />
                <p className="text-sm font-bold">Quando liberar</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">A gente libera em lotes, por ordem de chegada: quem entrou primeiro, entra primeiro, pra testar com segurança.</p>
              </div>
              <div className="rounded-2xl border border-border/70 bg-background/70 p-4">
                <FontAwesomeIcon icon={iconShield} aria-hidden="true" className="mb-3 h-5 w-5 text-primary-text" />
                <p className="text-sm font-bold">App protegido</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">A área interna fica fechada até sua conta ser aprovada.</p>
              </div>
            </div>

            <div className="mt-8 rounded-3xl border border-primary/20 bg-primary/10 p-5">
              <div className="flex items-start gap-3">
                <FontAwesomeIcon icon={iconSparkles} aria-hidden="true" className="mt-1 h-4 w-4 text-primary-text" />
                <div>
                  <p className="text-sm font-bold text-foreground">Enquanto isso, o Bino está preparando a boleia.</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    Quando chegar sua vez, o app vai liberar as ferramentas de viagem, frete, custos, manutenção e leitura do lucro real.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="mx-auto w-full max-w-md overflow-hidden rounded-[2rem] border border-border/70 bg-black/75 p-5 shadow-2xl shadow-primary/10">
            <img
              src={BINO_LANDING_ASSETS.welcome}
              alt="Bino dando boas-vindas à fila do acesso antecipado do Space Truck"
              className="mx-auto max-h-[560px] w-full object-contain object-bottom drop-shadow-2xl"
            />
          </div>
        </div>
      </section>
    </main>
  );
};

export default WaitingAccessPage;

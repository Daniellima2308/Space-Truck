import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/context/auth-context";
import { isApprovedAccessProfile } from "@/features/access/accessTypes";
import { BINO_LANDING_ASSETS } from "@/features/access/waitingAccessAssets";
import { getWaitingAccessCopy } from "@/features/access/waitingAccessCopy";
import { useAccessProfile } from "@/features/access/useAccessProfile";
import {
  flushPendingSignupMarks,
  getMyWaitlistGift,
  maskEmail,
  referralLink,
  referralShareText,
  REFERRAL_GOAL,
  type WaitlistGift,
} from "@/features/access/waitlistGift";
import { FontAwesomeIcon, iconCheck, iconCopy, iconLogOut, iconShare2 } from "@/lib/icons";
import { supabase } from "@/integrations/supabase/client";
import { flushPendingLegalAcceptance } from "@/features/auth/legalAcceptance";
import { toast } from "@/hooks/use-toast";

const formatNumber = (position: number) => `Nº ${String(position).padStart(3, "0")}`;

/** Card 1080×1350 da credencial pro Status/WhatsApp, desenhado no aparelho. */
async function downloadCredentialCard(gift: WaitlistGift) {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#121417";
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, 984, 1254);
  ctx.fillStyle = "#f2f4f7";
  ctx.font = "800 44px system-ui, sans-serif";
  ctx.fillText("SPACE TRUCK", 96, 160);
  ctx.fillStyle = "#9aa3ad";
  ctx.font = "700 34px system-ui, sans-serif";
  ctx.fillText("ACESSO ANTECIPADO", 96, 220);
  ctx.fillStyle = "#22c55e";
  ctx.font = "900 190px system-ui, sans-serif";
  ctx.fillText(formatNumber(gift.queuePosition), 96, 520);
  ctx.fillStyle = "#f2f4f7";
  ctx.font = "600 44px system-ui, sans-serif";
  ctx.fillText("Garanti meu lugar pra fechar", 96, 660);
  ctx.fillText("a conta da viagem sem chute.", 96, 725);
  ctx.fillStyle = "#9aa3ad";
  ctx.font = "700 38px system-ui, sans-serif";
  ctx.fillText("spacetruckapp.com", 96, 1210);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `space-truck-${gift.queuePosition}.png`;
  anchor.click();
  URL.revokeObjectURL(url);
}

const WaitingAccessPage = () => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const accessProfileQuery = useAccessProfile(user?.id);
  const accessStatus = accessProfileQuery.data?.accessStatus;
  const copy = getWaitingAccessCopy(accessStatus);
  const isWaitlisted = accessStatus === "waitlisted";
  const [gift, setGift] = useState<WaitlistGift | null>(null);
  const maskedEmail = maskEmail(user?.email);

  useEffect(() => {
    if (!user) return;
    void flushPendingLegalAcceptance((attrs) => supabase.auth.updateUser(attrs));
  }, [user]);

  useEffect(() => {
    if (!user || !isWaitlisted) return;
    let cancelled = false;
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

  const shortLink = gift ? referralLink(gift.referralCode) : "";
  const displayLink = shortLink.replace(/^https?:\/\//, "");
  const confirmed = Math.min(gift?.confirmedReferrals ?? 0, REFERRAL_GOAL);
  const freeMonthEarned = Boolean(gift?.freeMonthEarned) || confirmed >= REFERRAL_GOAL;

  const copyLink = async () => {
    if (!gift) return;
    try {
      await navigator.clipboard.writeText(shortLink);
      toast({ title: "Link copiado!" });
    } catch {
      toast({ title: "Teu link pessoal", description: shortLink });
    }
  };

  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto flex min-h-screen w-full max-w-xl flex-col px-5 py-8">
        <header className="flex items-center justify-between gap-4">
          <Link to="/inicio" className="text-sm font-black uppercase tracking-[0.18em]">
            Space Truck
          </Link>
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border px-4 text-xs font-bold text-muted-foreground hover:text-foreground"
          >
            <FontAwesomeIcon icon={iconLogOut} aria-hidden="true" className="h-3.5 w-3.5" />
            Sair
          </button>
        </header>

        {!isWaitlisted ? (
          <div className="my-auto">
            <p className={`inline-flex rounded-full border px-3 py-1.5 text-xs font-bold uppercase tracking-[0.16em] ${copy.badgeTone}`}>
              {copy.badge}
            </p>
            <h1 className="mt-5 text-4xl font-black leading-tight">{copy.heading}</h1>
            <p className="mt-4 text-base leading-relaxed text-muted-foreground">{copy.message}</p>
          </div>
        ) : (
          <>
            <p className="mt-10 text-xs font-bold uppercase tracking-[0.22em] text-profit">
              ● Lugar confirmado
            </p>
            <h1 className="mt-3 text-4xl font-black leading-tight">Tu tá na fila da abertura.</h1>
            <p className="mt-3 text-base leading-relaxed text-muted-foreground">
              A liberação é em lotes, por ordem de chegada. Teu número é fixo: ninguém passa na
              tua frente, nem indicando.
            </p>

            <article
              aria-live="polite"
              className="relative mt-8 overflow-hidden rounded-3xl border border-border bg-secondary/60 p-6"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
                    Teu número
                  </p>
                  <span className="mt-2 inline-flex rounded-full bg-profit/15 px-3 py-1 text-xs font-bold text-profit">
                    Ordem garantida
                  </span>
                </div>
                <img
                  src={BINO_LANDING_ASSETS.welcome}
                  alt="Bino dando boas-vindas à fila do acesso antecipado do Space Truck"
                  className="h-24 w-20 shrink-0 object-contain object-bottom"
                />
              </div>

              {gift ? (
                <p className="mt-2 text-6xl font-black tabular-nums tracking-tight text-profit sm:text-7xl">
                  {formatNumber(gift.queuePosition)}
                </p>
              ) : (
                <p className="mt-2 text-2xl font-black leading-snug">
                  Tua vaga tá reservada na ordem de chegada.
                </p>
              )}
              <p className="mt-3 text-sm text-muted-foreground">
                Lote de abertura · Grátis pra esperar
              </p>

              <div className="mt-6 border-t border-border pt-5">
                {freeMonthEarned ? (
                  <p className="flex items-center gap-2 text-sm font-bold text-profit">
                    <FontAwesomeIcon icon={iconCheck} aria-hidden="true" className="h-4 w-4" />
                    3 de 3 confirmados · 1 mês grátis liberado na tua conta
                  </p>
                ) : (
                  <>
                    <p className="text-sm font-bold">
                      3 parceiros confirmados = 1 mês grátis
                    </p>
                    <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
                      <span aria-hidden="true" className="tracking-[0.3em]">
                        {Array.from({ length: REFERRAL_GOAL }, (_, index) =>
                          index < confirmed ? "●" : "○",
                        ).join(" ")}
                      </span>
                      {confirmed} de {REFERRAL_GOAL} confirmados
                    </p>
                  </>
                )}
              </div>
            </article>

            {maskedEmail && (
              <p className="mt-6 text-sm leading-relaxed text-muted-foreground">
                Quando teu lote abrir, teu link pessoal chega em{" "}
                <strong className="text-foreground">{maskedEmail}</strong>. Se não ver na entrada,
                confere o spam.
              </p>
            )}

            {gift && (
              <div className="mt-8 border-t border-border pt-6">
                <h2 className="text-xl font-black">Chama 3 parceiros de estrada</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  Cada parceiro que entrar pelo teu link e confirmar o e-mail conta aqui. Com 3
                  confirmados, tu ganha 1 mês grátis.
                </p>

                <div className="mt-4 flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-xl border border-border bg-secondary/50 px-4 py-3 text-sm font-bold">
                    {displayLink}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copyLink()}
                    className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border px-4 text-sm font-bold hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <FontAwesomeIcon icon={iconCopy} aria-hidden="true" className="h-4 w-4" />
                    Copiar
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void downloadCredentialCard(gift)}
                  className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-border px-4 text-sm font-bold hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <FontAwesomeIcon icon={iconShare2} aria-hidden="true" className="h-4 w-4" />
                  Baixar card {formatNumber(gift.queuePosition)} pro Status
                </button>
                <div aria-hidden="true" className="my-4 border-t-2 border-dashed border-profit/50" />
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`${referralShareText(gift.queuePosition)} ${shortLink}`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 text-base font-black text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  Mandar no WhatsApp →
                </a>
              </div>
            )}

            <footer className="mt-auto pt-10 text-sm text-muted-foreground">
              <a className="font-bold text-foreground underline-offset-4 hover:underline" href="/ferramentas/custo-km">
                Simular um frete →
              </a>{" "}
              ·{" "}
              <a
                className="font-bold text-foreground underline-offset-4 hover:underline"
                href="https://instagram.com/spacetruck.app"
                target="_blank"
                rel="noreferrer"
              >
                @spacetruck.app
              </a>
            </footer>
          </>
        )}
      </section>
    </main>
  );
};

export default WaitingAccessPage;

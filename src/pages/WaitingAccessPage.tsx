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
import { LEGAL_MICRO } from "@/lib/legalConfig";
import { toast } from "@/hooks/use-toast";
import { useBrandAsset } from "@/hooks/use-brand-asset";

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
  const logoSrc = useBrandAsset("logoWithSlogan");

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
      toast({ title: "Seu link pessoal", description: shortLink });
    }
  };

  return (
    <main className="min-h-screen bg-[#121417] text-[#f2f4f7]">
      <section className="mx-auto flex min-h-screen w-full max-w-xl flex-col px-5 py-8">
        <header className="flex items-center justify-between gap-4">
          <Link to="/inicio" aria-label="Space Truck, página inicial" className="flex items-center gap-2">
            <img src={logoSrc} alt="" className="h-9 w-auto" />
            <span className="text-sm font-black uppercase tracking-[0.18em]">Space Truck</span>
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
            <p className="mt-8 inline-flex w-fit max-w-full items-center gap-2 self-start whitespace-nowrap rounded-full bg-profit/15 px-4 py-1.5 text-xs font-black uppercase tracking-[0.14em] text-profit"><FontAwesomeIcon icon={iconCheck} aria-hidden="true" className="h-3.5 w-3.5" /> Lugar confirmado</p>
            <h1 className="mt-6 text-4xl font-black leading-tight">Você entrou na fila</h1>

            <article aria-live="polite" className="relative mt-6 overflow-hidden rounded-3xl border border-border bg-secondary/60 p-6">
              <div className="flex items-start justify-between gap-4">
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">Seu número</p>
                <img src={BINO_LANDING_ASSETS.welcome} alt="Bino dando boas-vindas à fila do acesso antecipado do Space Truck" className="h-16 w-14 shrink-0 object-contain object-bottom" />
              </div>
              {gift ? (
                <p className="mt-1 text-7xl font-black tabular-nums tracking-tight text-profit">{formatNumber(gift.queuePosition)}</p>
              ) : (
                <p className="mt-2 text-2xl font-black leading-snug">Sua vaga está reservada.</p>
              )}
              <p className="mt-3 text-sm text-muted-foreground">Número fixo, por ordem de chegada. Grátis pra esperar.</p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{LEGAL_MICRO.posCadastro}</p>
              {maskedEmail && <p className="mt-1 text-sm text-muted-foreground">Aviso chega em <strong className="text-foreground">{maskedEmail}</strong> quando seu lote abrir.</p>}
            </article>

            {gift && (
              <div className="mt-7 border-t border-white/10 pt-6">
                <h2 className="text-[28px] font-black leading-[1.08]">{freeMonthEarned ? "Você ganhou 1 mês grátis no plano command" : "Quer Ganhar 1 mês grátis no plano command?"}</h2>
                <p className="mt-3 text-base font-semibold leading-snug text-muted-foreground">Compartilhe esse link com 3 amigos no privado. <strong className="text-foreground">3 amigos com cadastro confirmado</strong> = 1 mês grátis quando o app for lançado.</p>
                <div className="mt-4 flex items-center gap-3" aria-label={`${confirmed} de ${REFERRAL_GOAL} cadastros confirmados`}>
                  <span aria-hidden="true" className="flex gap-2">{Array.from({length:REFERRAL_GOAL},(_,i)=><span key={i} className={`h-2.5 w-2.5 rounded-full ${i<confirmed?"bg-profit":"border border-muted-foreground"}`} />)}</span>
                  <span className="text-sm font-bold">{freeMonthEarned ? "Mês grátis liberado na sua conta" : `${confirmed} de ${REFERRAL_GOAL} confirmados`}</span>
                </div>
                <figure className="mt-5 rounded-2xl rounded-bl-md bg-[#1f2c24] p-4 text-[15px] leading-relaxed">
                  <figcaption className="mb-2 text-xs font-black uppercase tracking-[0.14em] text-profit">Mensagem que vai no WhatsApp</figcaption>
                  <blockquote>{referralShareText()} <span className="font-bold text-profit">{displayLink}</span></blockquote>
                </figure>
                <a href={`https://wa.me/?text=${encodeURIComponent(`${referralShareText()} ${shortLink}`)}`} target="_blank" rel="noreferrer" className="mt-4 inline-flex min-h-14 w-full items-center justify-center rounded-xl bg-primary px-4 text-base font-black text-primary-foreground shadow-lg shadow-primary/20 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Enviar no WhatsApp →</a>
                <div className="mt-3 flex items-stretch gap-2">
                  <code className="flex min-h-11 min-w-0 flex-1 items-center truncate rounded-xl border border-border bg-secondary/50 px-4 text-sm font-bold">{displayLink}</code>
                  <button type="button" onClick={() => void copyLink()} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border px-4 text-sm font-bold hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><FontAwesomeIcon icon={iconCopy} aria-hidden="true" className="h-4 w-4" />Copiar</button>
                </div>
                <button type="button" onClick={() => void downloadCredentialCard(gift)} className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border px-4 text-sm font-bold text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><FontAwesomeIcon icon={iconShare2} aria-hidden="true" className="h-4 w-4" />Baixar card pro Status</button>
              </div>
            )}
            <div aria-hidden="true" className="mt-8 border-t-2 border-dashed border-profit/40" />
            <footer className="mt-auto pt-6 text-sm text-muted-foreground">
              <a className="font-bold text-foreground underline-offset-4 hover:underline" href="/ferramentas/custo-km">Simular um frete →</a> · <a className="font-bold text-foreground underline-offset-4 hover:underline" href="https://instagram.com/spacetruck.app" target="_blank" rel="noreferrer">@spacetruck.app</a>
            </footer>
          </>
        )}
      </section>
    </main>
  );
};

export default WaitingAccessPage;

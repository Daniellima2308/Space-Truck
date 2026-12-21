import { useCallback, useEffect, useState } from "react";
import { toast } from "@/hooks/use-toast";
import { copyText } from "@/lib/nativeBridge";
import { fetchMyPlan, type MyPlan } from "@/features/access/waitlistBatches";
import {
  createWhatsAppLinkCode,
  fetchWhatsAppLinkStatus,
  revokeWhatsAppLink,
  whatsappLinkUrl,
  WHATSAPP_ROBOT_LABEL,
  type WhatsAppLinkCode,
  type WhatsAppLinkStatus,
} from "@/features/whatsapp/whatsappLink";

/**
 * Vínculo do telefone com o robô WhatsApp (Daniel, 19/12/2026):
 * um número oficial, atendimento pra todo mundo e lançamentos do
 * Bino só no Command vinculado. O código vale 10 minutos, é de uso
 * único e o servidor guarda só o hash. Revogar corta o vínculo e
 * qualquer proposta pendente na hora.
 */
export function WhatsAppLinkCard() {
  const [plan, setPlan] = useState<MyPlan | null>(null);
  const [status, setStatus] = useState<WhatsAppLinkStatus | null>(null);
  const [code, setCode] = useState<WhatsAppLinkCode | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const refresh = useCallback(async () => {
    const [planResult, statusResult] = await Promise.all([
      fetchMyPlan(),
      fetchWhatsAppLinkStatus(),
    ]);
    setPlan(planResult);
    setStatus(statusResult);
  }, []);

  useEffect(() => {
    let alive = true;
    refresh().catch(() => {
      if (alive) setLoadError(true);
    });
    return () => {
      alive = false;
    };
  }, [refresh]);

  useEffect(() => {
    if (!code) return;
    const tick = () => {
      const left = Math.max(
        0,
        Math.ceil((new Date(code.expiresAt).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(left);
      if (left === 0) setCode(null);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [code]);

  if (loadError || !plan || !status) return null;

  const isCommand = plan.plan === "command";
  const minutes = Math.floor(secondsLeft / 60);
  const seconds = String(secondsLeft % 60).padStart(2, "0");

  async function generate() {
    setBusy(true);
    try {
      setCode(await createWhatsAppLinkCode());
      setConfirmRevoke(false);
    } catch {
      toast({
        title: "Não foi possível gerar o código",
        description: "Confira sua conexão e tente novamente.",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  }

  async function copyCode() {
    if (!code) return;
    try {
      await copyText(`VINCULAR ${code.code}`);
      toast({ title: "Comando copiado" });
    } catch {
      toast({
        title: "Não foi possível copiar",
        description: `Envie no WhatsApp: VINCULAR ${code.code}`,
        variant: "destructive",
      });
    }
  }

  async function checkLink() {
    setBusy(true);
    try {
      await refresh();
    } catch {
      toast({
        title: "Não foi possível conferir agora",
        description: "Tente novamente em instantes.",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    setBusy(true);
    try {
      await revokeWhatsAppLink();
      setCode(null);
      setConfirmRevoke(false);
      setStatus({ linked: false, phoneMasked: null, verifiedAt: null });
      await refresh().catch(() => undefined);
      toast({ title: "Telefone desvinculado" });
    } catch {
      toast({
        title: "Não foi possível desvincular agora",
        description: "Tente novamente em instantes.",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label="Bino no WhatsApp"
      className="bg-card border border-border rounded-2xl p-5"
    >
      <h2 className="font-black">Bino no WhatsApp</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        O número oficial é {WHATSAPP_ROBOT_LABEL}. Tire dúvidas e fale com o
        suporte por lá. No plano Command, você também lança viagens por texto,
        áudio ou foto do comprovante, e nada é salvo sem sua confirmação.
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        Os áudios e fotos enviados são lidos automaticamente para montar o
        lançamento. Por segurança, não envie CPF, placa, senhas ou dados
        bancários.
      </p>

      {!isCommand && (
        <p className="mt-4 rounded-xl border border-border px-4 py-3 text-sm font-semibold">
          Seu plano atual não libera lançamentos no WhatsApp. A geração de um novo código fica disponível quando o plano Command estiver ativo. Você pode desvincular o telefone a qualquer momento.
        </p>
      )}

      {status.linked && (
        <div className="mt-4 space-y-3">
          <p className="rounded-xl border border-border px-4 py-3 text-sm">
            Telefone vinculado:{" "}
            <strong>{status.phoneMasked ?? "confirmado"}</strong>
          </p>
          {confirmRevoke ? (
            <div className="flex gap-2">
              <button
                disabled={busy}
                onClick={revoke}
                className="flex-1 rounded-xl py-3 font-bold bg-destructive text-destructive-foreground disabled:opacity-50"
              >
                Desvincular mesmo
              </button>
              <button
                disabled={busy}
                onClick={() => setConfirmRevoke(false)}
                className="flex-1 rounded-xl py-3 font-bold border border-border disabled:opacity-50"
              >
                Voltar
              </button>
            </div>
          ) : (
            <button
              disabled={busy}
              onClick={() => setConfirmRevoke(true)}
              className="w-full rounded-xl py-3 font-bold border border-destructive/40 text-destructive disabled:opacity-50"
            >
              Desvincular telefone
            </button>
          )}
        </div>
      )}

      {isCommand && !status.linked && !code && (
        <button
          disabled={busy}
          onClick={generate}
          className="mt-4 w-full rounded-xl py-3 font-bold bg-primary text-primary-foreground disabled:opacity-50"
        >
          {busy ? "Gerando..." : "Gerar código de vínculo"}
        </button>
      )}

      {isCommand && !status.linked && code && (
        <div className="mt-4 space-y-3">
          <div className="rounded-xl border border-border px-4 py-3 text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Envie no WhatsApp
            </p>
            <p className="mt-1 font-mono text-2xl font-black tracking-widest">
              VINCULAR {code.code}
            </p>
            <p className="mt-1 text-xs text-muted-foreground" role="timer">
              O código vale por {minutes}:{seconds}. O código é de uso único.
            </p>
          </div>
          <a
            href={whatsappLinkUrl(code.code)}
            target="_blank"
            rel="noreferrer"
            className="block w-full rounded-xl py-3 text-center font-bold bg-primary text-primary-foreground"
          >
            Abrir WhatsApp com o código
          </a>
          <div className="flex gap-2">
            <button
              onClick={copyCode}
              className="flex-1 rounded-xl py-3 font-bold border border-border"
            >
              Copiar comando
            </button>
            <button
              disabled={busy}
              onClick={generate}
              className="flex-1 rounded-xl py-3 font-bold border border-border disabled:opacity-50"
            >
              Gerar outro
            </button>
          </div>
          <button
            disabled={busy}
            onClick={checkLink}
            className="w-full rounded-xl py-3 font-bold border border-border disabled:opacity-50"
          >
            Já enviei a mensagem. Quero conferir o vínculo.
          </button>
        </div>
      )}
    </section>
  );
}

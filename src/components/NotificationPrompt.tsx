import { useEffect, useRef, useState } from "react";
import { FontAwesomeIcon, iconBell } from "@/lib/icons";
import { notificationPermissionState, requestNotificationPermission } from "@/lib/nativeNotifications";

const DISMISSED = "notif-dismissed";
type Step = "hidden" | "offer" | "requesting" | "granted" | "declined" | "failed";

function dismissForSession() {
  try {
    sessionStorage.setItem(DISMISSED, "1");
  } catch {
    // A escolha ainda vale para o convite aberto se o navegador restringir armazenamento.
  }
}

export function NotificationPrompt() {
  const [step, setStep] = useState<Step>("hidden");
  const requesting = useRef(false);

  useEffect(() => {
    let active = true;
    try {
      if (sessionStorage.getItem(DISMISSED)) return;
    } catch {
      // Sem acesso à preferência, não insistir.
      return;
    }
    void notificationPermissionState()
      .then(state => {
        if (active && state === "prompt") setStep("offer");
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  const handleEnable = async () => {
    if (requesting.current) return;
    requesting.current = true;
    setStep("requesting");
    try {
      const granted = await requestNotificationPermission();
      if (!granted) dismissForSession();
      setStep(granted ? "granted" : "declined");
    } catch {
      setStep("failed");
    } finally {
      requesting.current = false;
    }
  };

  if (step === "hidden") return null;
  if (step === "granted" || step === "declined") {
    return (
      <p role="status" className="rounded-xl bg-secondary p-3 text-sm text-foreground">
        {step === "granted"
          ? "Notificações permitidas neste aparelho."
          : "Sem problema. Os avisos continuam aqui no painel."}
      </p>
    );
  }

  const busy = step === "requesting";
  return (
    <section aria-label="Preferência de notificações" className="rounded-xl border bg-card p-4 motion-safe:animate-in motion-safe:fade-in">
      <div className="flex items-center gap-2">
        <FontAwesomeIcon icon={iconBell} aria-hidden="true" className="h-4 w-4 text-primary-text" />
        <h2 className="text-base font-bold">Alertas de manutenção</h2>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        Quando tu atualizar a quilometragem, podemos avisar neste aparelho se uma manutenção estiver próxima ou vencida.
      </p>
      {step === "failed" && (
        <p role="status" className="mt-2 text-sm">Não deu pra ativar agora. Os avisos continuam no painel.</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => { dismissForSession(); setStep("hidden"); }}
          className="min-h-12 flex-1 rounded-xl border px-3 py-2 text-sm font-semibold text-foreground">
          Agora não
        </button>
        <button type="button" disabled={busy} onClick={handleEnable}
          className="min-h-12 flex-1 rounded-xl bg-foreground px-3 py-2 text-sm font-bold text-background disabled:opacity-70">
          {busy ? "Aguardando…" : "Ativar avisos"}
        </button>
      </div>
    </section>
  );
}

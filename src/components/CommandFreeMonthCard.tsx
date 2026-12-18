import { useEffect, useState } from "react";
import { toast } from "@/hooks/use-toast";
import {
  fetchMyPlan,
  redeemCommandFreeMonth,
  type MyPlan,
} from "@/features/access/waitlistBatches";

/**
 * Resgate do mês grátis do plano Command (Daniel, 18/12/2026):
 * 3 parceiros confirmados = 1 mês Command, uma vez, sem cobrar.
 * O cartão só aparece pra quem ganhou; resgatar cria a concessão de
 * plano no banco (user_plan_grants), auditável e idempotente.
 */
export function CommandFreeMonthCard() {
  const [plan, setPlan] = useState<MyPlan | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchMyPlan()
      .then((result) => {
        if (alive) setPlan(result);
      })
      .catch(() => {
        // Sem plano legível (ex.: migration ainda não aplicada), o
        // cartão simplesmente não aparece.
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!plan || !plan.freeMonthEarned) return null;

  const endsLabel = plan.planEndsAt
    ? new Date(plan.planEndsAt).toLocaleDateString("pt-BR")
    : null;

  if (plan.freeMonthRedeemedAt) {
    return (
      <section className="bg-card border border-border rounded-2xl p-5">
        <h2 className="font-black">Teu mês grátis do plano Command</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {plan.plan === "command" && endsLabel
            ? `Ativo até ${endsLabel}. Aproveita, parceiro.`
            : "Já resgatado. Valeu por trazer teus parceiros pra fila."}
        </p>
      </section>
    );
  }

  return (
    <section className="bg-card border border-border rounded-2xl p-5">
      <h2 className="font-black">Quer Ganhar 1 mês grátis no plano command?</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Tu já ganhou: 3 parceiros teus confirmaram o cadastro. Resgata quando
        quiser, sem cartão e sem cobrar nada. Vale 1 mês a partir do resgate.
      </p>
      <button
        disabled={busy || !plan.canRedeemFreeMonth}
        onClick={async () => {
          setBusy(true);
          try {
            const result = await redeemCommandFreeMonth();
            toast({
              title: "Mês Command ativado!",
              description: `Vale até ${new Date(result.endsAt).toLocaleDateString("pt-BR")}.`,
            });
            setPlan(await fetchMyPlan());
          } catch {
            toast({
              title: "Não deu pra resgatar agora",
              description: "Tenta de novo em instantes.",
              variant: "destructive",
            });
          } finally {
            setBusy(false);
          }
        }}
        className="mt-4 w-full rounded-xl py-3 font-bold bg-primary text-primary-foreground disabled:opacity-50"
      >
        Resgatar meu mês grátis
      </button>
    </section>
  );
}

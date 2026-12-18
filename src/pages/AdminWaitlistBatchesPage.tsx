import { useCallback, useEffect, useState } from "react";
import { toast } from "@/hooks/use-toast";
import {
  approveWaitlistBatch,
  cancelWaitlistBatch,
  createWaitlistBatch,
  fetchWaitlistOverview,
  notifyReleasedBatches,
  type WaitlistOverview,
} from "@/features/access/waitlistBatches";

/**
 * Painel de lotes da fila do acesso antecipado (Daniel, 17-18/12/2026):
 * o Bino organiza a fila por ordem de chegada e o Daniel só aprova o
 * lote num cartão. Sem o sim dele, ninguém entra. Aprovar libera o
 * acesso e deixa o aviso por e-mail pronto pra disparar.
 * Só admin aprovado enxerga (o banco barra o resto nas RPCs).
 */
export default function AdminWaitlistBatchesPage() {
  const [overview, setOverview] = useState<WaitlistOverview | null>(null);
  const [size, setSize] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setOverview(await fetchWaitlistOverview(50));
      setError(null);
    } catch {
      setError("Não consegui ler a fila. Se tu não é admin, esta tela não é pra ti.");
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    try {
      const message = await action();
      toast({ title: message });
      await reload();
    } catch (err) {
      toast({
        title: "Não deu",
        description: err instanceof Error ? err.message : "Tenta de novo.",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div className="min-h-screen bg-background px-4 pt-6 pb-44">
        <h1 className="text-2xl font-black tracking-tight">Lotes da fila</h1>
        <p className="mt-3 text-sm text-muted-foreground">{error}</p>
      </div>
    );
  }
  if (!overview) {
    return (
      <div className="min-h-screen bg-background px-4 pt-6 pb-44" role="status">
        <h1 className="text-2xl font-black tracking-tight">Lotes da fila</h1>
        <p className="mt-3 text-sm text-muted-foreground">Lendo a fila…</p>
      </div>
    );
  }

  const hasDraft = Boolean(overview.draftBatchId);
  const noticesWaiting = overview.pendingNotifications + overview.failedNotifications;

  return (
    <div className="min-h-screen bg-background px-4 pt-6 pb-44">
      <h1 className="text-2xl font-black tracking-tight">Lotes da fila</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Eu organizo por ordem de chegada. Tu só aprova o lote.
      </p>

      <div className="mt-5 grid grid-cols-3 gap-3 text-center">
        <div className="bg-card border border-border rounded-2xl p-4">
          <p className="text-2xl font-black tabular-nums">{overview.waitlistedTotal}</p>
          <p className="text-xs text-muted-foreground">na fila</p>
        </div>
        <div className="bg-card border border-border rounded-2xl p-4">
          <p className="text-2xl font-black tabular-nums">{overview.approvedTotal}</p>
          <p className="text-xs text-muted-foreground">já entraram</p>
        </div>
        <div className="bg-card border border-border rounded-2xl p-4">
          <p className="text-2xl font-black tabular-nums">
            {overview.lastReleasedBatchNumber ?? "—"}
          </p>
          <p className="text-xs text-muted-foreground">último lote</p>
        </div>
      </div>

      {hasDraft ? (
        <section className="mt-5 bg-card border border-border rounded-2xl p-5">
          <h2 className="font-black">
            Lote {overview.draftBatchNumber} pronto pra tua aprovação
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {overview.draftMemberCount}{" "}
            {overview.draftMemberCount === 1 ? "pessoa" : "pessoas"}, as primeiras da
            fila. Aprovar libera o acesso e gera o aviso por e-mail pra cada uma.
          </p>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                const result = await approveWaitlistBatch(overview.draftBatchId!);
                return `Lote ${result.batchNumber} liberado: ${result.releasedCount} entraram.`;
              })
            }
            className="mt-4 w-full rounded-xl py-3 font-bold bg-primary text-primary-foreground disabled:opacity-50"
          >
            Aprovar e liberar lote {overview.draftBatchNumber}
          </button>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                await cancelWaitlistBatch(overview.draftBatchId!);
                return "Rascunho cancelado. Ninguém saiu da fila.";
              })
            }
            className="mt-2 w-full rounded-xl py-3 font-bold border border-border disabled:opacity-50"
          >
            Cancelar rascunho
          </button>
        </section>
      ) : (
        <section className="mt-5 bg-card border border-border rounded-2xl p-5">
          <h2 className="font-black">Montar o próximo lote</h2>
          <label className="mt-3 block text-sm text-muted-foreground" htmlFor="batch-size">
            Quantas pessoas entram neste lote?
          </label>
          <input
            id="batch-size"
            type="number"
            inputMode="numeric"
            min={1}
            max={1000}
            value={size}
            onChange={(event) => setSize(Number(event.target.value))}
            className="input-field mt-1 w-full text-base py-3"
          />
          <button
            disabled={busy || overview.waitlistedTotal === 0 || size < 1}
            onClick={() =>
              run(async () => {
                const result = await createWaitlistBatch(size);
                return `Lote ${result.batchNumber} montado com ${result.memberCount}. Confere e aprova.`;
              })
            }
            className="mt-4 w-full rounded-xl py-3 font-bold bg-primary text-primary-foreground disabled:opacity-50"
          >
            Montar lote com os primeiros da fila
          </button>
          {overview.waitlistedTotal === 0 && (
            <p className="mt-2 text-sm text-muted-foreground">Fila vazia por enquanto.</p>
          )}
        </section>
      )}

      {noticesWaiting > 0 && (
        <section className="mt-5 bg-card border border-border rounded-2xl p-5">
          <h2 className="font-black">Avisos por e-mail</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {overview.pendingNotifications} pendentes, {overview.failedNotifications}{" "}
            falharam. Disparar tenta de novo quem ainda não recebeu.
          </p>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                const result = await notifyReleasedBatches();
                if (!result.configured) {
                  return "Provedor de e-mail ainda não configurado: nenhum aviso saiu.";
                }
                return `Avisos: ${result.sent} enviados, ${result.failed} falharam.`;
              })
            }
            className="mt-4 w-full rounded-xl py-3 font-bold border border-border disabled:opacity-50"
          >
            Disparar avisos agora
          </button>
        </section>
      )}

      <section className="mt-5">
        <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-2 px-1">
          Próximos da fila
        </h2>
        <ol className="bg-card border border-border rounded-2xl divide-y divide-border">
          {overview.preview.map((person) => (
            <li
              key={person.queuePosition}
              className="flex items-center gap-3 px-4 py-3 text-sm"
            >
              <span className="font-black tabular-nums w-10 shrink-0">
                Nº {person.queuePosition}
              </span>
              <span className="flex-1 min-w-0 truncate">{person.emailMasked ?? "—"}</span>
              {person.signupOrigin && (
                <span className="text-xs text-muted-foreground shrink-0">
                  {person.signupOrigin}
                  {person.signupKeyword ? ` · ${person.signupKeyword}` : ""}
                </span>
              )}
              {person.confirmedReferrals > 0 && (
                <span className="text-xs font-bold shrink-0">
                  {Math.min(person.confirmedReferrals, 3)}/3 parceiros
                </span>
              )}
            </li>
          ))}
          {overview.preview.length === 0 && (
            <li className="px-4 py-3 text-sm text-muted-foreground">Ninguém esperando.</li>
          )}
        </ol>
      </section>
    </div>
  );
}

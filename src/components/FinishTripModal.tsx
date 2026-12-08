import { useEffect, useMemo, useState, useRef } from "react";
import { OPERATION_UNCONFIRMED } from "@/lib/operationalFeedback";
import { createSupportRequestPath } from "@/features/help/supportRequestOptions";
import { FontAwesomeIcon, iconAlertTriangle, iconLoader2 } from "@/lib/icons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface PendingFreightSummary {
  id: string;
  origin: string;
  destination: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  minKm: number;
  activeFreight: { origin: string; destination: string } | null;
  pendingFreights?: PendingFreightSummary[];
  onConfirm: (params: {
    km: number;
    allowPendingPlanned: boolean;
  }) => Promise<void | boolean | "odometer_unconfirmed" | "already_finished" | { validationMessage: string }>;
  isSubmitting?: boolean;
}

export function FinishTripModal({
  open,
  onClose,
  minKm,
  activeFreight,
  pendingFreights = [],
  onConfirm,
  isSubmitting = false,
}: Props) {
  const [km, setKm] = useState("");
  const [error, setError] = useState("");
  const [submissionFailed, setSubmissionFailed] = useState(false);
  const [odometerUnconfirmed, setOdometerUnconfirmed] = useState(false);
  const [alreadyFinished, setAlreadyFinished] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const [plannedAcknowledged, setPlannedAcknowledged] = useState(false);

  const busy = isSubmitting || submitting;
  const closed = odometerUnconfirmed || alreadyFinished;
  const submitLabel = closed ? "Viagem encerrada" : "Finalizar viagem";
  const hasPendingPlanned = pendingFreights.length > 0;
  const nextPendingFreight = pendingFreights[0] ?? null;

  useEffect(() => {
    if (!open) {
      setKm("");
      setError("");
      setPlannedAcknowledged(false);
      setSubmissionFailed(false);
      setOdometerUnconfirmed(false);
      setAlreadyFinished(false);
    }
  }, [open]);

  const minKmLabel = useMemo(
    () => minKm.toLocaleString("pt-BR"),
    [minKm],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLock.current || busy || closed) return;
    setSubmissionFailed(false);
    const val = parseFloat(km);
    if (!val || val < minKm) {
      setError(`O KM de chegada precisa ser no mínimo ${minKmLabel}.`);
      return;
    }

    if (hasPendingPlanned && !plannedAcknowledged) {
      setError(
        "Confirme primeiro que os trechos não iniciados devem ficar fora do consolidado final.",
      );
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    try {
      const confirmed = await onConfirm({
        km: val,
        allowPendingPlanned: plannedAcknowledged,
      });
      if (confirmed === "odometer_unconfirmed") {
        setOdometerUnconfirmed(true);
        setSubmissionFailed(true);
        setError("A viagem foi encerrada, mas o KM não foi confirmado. Anote o valor informado, confira o odômetro na frota e não repita o encerramento.");
        return;
      }
      if (confirmed === "already_finished") {
        setAlreadyFinished(true);
        setError("Esta viagem já foi encerrada. Confira o histórico e o odômetro antes de continuar.");
        return;
      }
      if (confirmed && typeof confirmed === "object") {
        setError(confirmed.validationMessage);
        return;
      }
      if (confirmed === false) {
        setSubmissionFailed(true);
        setError(OPERATION_UNCONFIRMED);
        return;
      }
      setKm("");
      setError("");
      setPlannedAcknowledged(false);
    } catch {
      setSubmissionFailed(true);
      setError(OPERATION_UNCONFIRMED);
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{odometerUnconfirmed ? "Viagem encerrada, KM pendente" : alreadyFinished ? "Viagem já encerrada" : "Finalizar esta viagem?"}</DialogTitle>
          <DialogDescription>
            {odometerUnconfirmed ? "O encerramento foi gravado. Confira o odômetro antes de continuar." : alreadyFinished ? "Não é necessário repetir o encerramento." : "Confirme o KM do painel para encerrar a operação e consolidar o resultado final desta viagem."}
          </DialogDescription>
        </DialogHeader>

        {!closed && activeFreight && (
          <div className="rounded-lg border border-warning/30 bg-warning/10 p-3">
            <div className="flex items-start gap-2">
              <FontAwesomeIcon icon={iconAlertTriangle} className="mt-0.5 h-4 w-4 text-warning" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">O frete em andamento será encerrado junto</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {activeFreight.origin} → {activeFreight.destination} será marcado como concluído ao finalizar a viagem.
                </p>
              </div>
            </div>
          </div>
        )}

        {!closed && hasPendingPlanned && (
          <div className="rounded-lg border border-expense/30 bg-expense/10 p-3">
            <div className="flex items-start gap-2">
              <FontAwesomeIcon icon={iconAlertTriangle} className="mt-0.5 h-4 w-4 text-expense" />
              <div className="space-y-2">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">Existem trechos ainda não iniciados</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Ao finalizar agora, esses trechos ficam fora do consolidado final da viagem. Nada passa batido sem sua confirmação.
                  </p>
                </div>
                <div className="rounded-md border border-border/60 bg-background/70 px-2.5 py-2 text-xs text-foreground">
                  <p className="font-medium">
                    {pendingFreights.length === 1
                      ? "Trecho pendente"
                      : `${pendingFreights.length} trechos pendentes`}
                  </p>
                  {nextPendingFreight && (
                    <p className="mt-1 text-muted-foreground">
                      Próximo não iniciado: {nextPendingFreight.origin} → {nextPendingFreight.destination}
                    </p>
                  )}
                </div>
                <label className="flex items-start gap-2 rounded-md border border-border/60 bg-background/60 px-2.5 py-2 text-xs text-foreground">
                  <input
                    type="checkbox"
                    checked={plannedAcknowledged}
                    onChange={(e) => {
                      setPlannedAcknowledged(e.target.checked);
                      setError("");
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-border"
                    disabled={busy}
                  />
                  <span className="leading-relaxed text-muted-foreground">
                    Entendi que os trechos não iniciados não entram no fechamento final desta viagem.
                  </span>
                </label>
              </div>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <input
              type="number"
              placeholder={`KM do painel agora (mín: ${minKmLabel})`}
              value={km}
              onChange={(e) => {
                setKm(e.target.value);
                setError("");
              }}
              className="input-field w-full text-lg"
              autoFocus
              disabled={busy || odometerUnconfirmed}
            />
            <p className="text-[11px] text-muted-foreground">
              Use o maior KM real já confirmado na operação. Esse valor vira a base do fechamento final da viagem.
            </p>
            {error && <p role="alert" className="text-xs text-expense">{error}</p>}
            {submissionFailed && (
              <a className="text-xs underline" href={createSupportRequestPath("problema")}>
                Relatar problema ao suporte
              </a>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy || odometerUnconfirmed}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60 gradient-profit"
            >
              {busy ? (
                <>
                  <FontAwesomeIcon icon={iconLoader2} className="h-4 w-4 animate-spin" /> Finalizando...
                </>
              ) : (
                submitLabel
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="min-h-[44px] rounded-lg bg-secondary px-4 py-2.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60"
            >
              {closed ? "Fechar" : "Cancelar"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

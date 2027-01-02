// Rodapé do cartão de lote do Bino: totais, erro e ações
// (extraído de BinoChat.tsx na quebra por responsabilidade).
import {
  BINO_CARD_GHOST_BUTTON,
  BINO_CARD_PRIMARY_BUTTON,
  BINO_CARD_UNDO_BUTTON,
} from "./binoCardShared";
import { formatCurrency } from "@/lib/calculations";
import {
  FontAwesomeIcon,
  iconAlertTriangle,
  iconCheck,
  iconCircleCheck,
  iconLoader2,
  iconX,
} from "@/lib/icons";

export function BinoBatchCardFooter({
  expensesTotal,
  freightsTotal,
  netTotal,
  totalsValid,
  editable,
  status,
  proposalError,
  itemCount,
  hasInvalid,
  uncertain,
  undoing,
  hasSavedRecords,
  onConfirm,
  onCancel,
  onUndo,
}: {
  expensesTotal: number | null;
  freightsTotal: number | null;
  netTotal: number | null;
  totalsValid: boolean;
  editable: boolean;
  status: string;
  proposalError?: string;
  itemCount: number;
  hasInvalid: boolean;
  uncertain: boolean;
  undoing: boolean;
  hasSavedRecords: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onUndo: () => void;
}) {
  return (
    <>
  <dl className="border-t border-border/60 pt-2">
    <div className="flex items-baseline justify-between gap-4 py-1">
      <dt className="text-xs font-semibold text-muted-foreground">
        Despesas e abastecimento
      </dt>
      <dd
        data-testid="bino-batch-total-expenses"
        className="text-sm font-bold tabular-nums text-foreground"
      >
        {expensesTotal === null ? "—" : `− ${formatCurrency(expensesTotal)}`}
      </dd>
    </div>
    <div className="flex items-baseline justify-between gap-4 py-1">
      <dt className="text-xs font-semibold text-muted-foreground">Fretes</dt>
      <dd
        data-testid="bino-batch-total-freights"
        className="text-sm font-bold tabular-nums text-foreground"
      >
        {freightsTotal === null ? "—" : `+ ${formatCurrency(freightsTotal)}`}
      </dd>
    </div>
    <div className="flex items-baseline justify-between gap-4 border-t border-border/60 py-1.5">
      <dt className="text-sm font-black text-foreground">Líquido do lote</dt>
      <dd
        data-testid="bino-batch-total-net"
        className={`text-lg font-black tabular-nums ${
          netTotal !== null && netTotal > 0
            ? "text-primary-text"
            : "text-foreground"
        }`}
      >
        {netTotal === null
          ? "—"
          : netTotal > 0
            ? `+ ${formatCurrency(netTotal)}`
            : netTotal < 0
              ? `− ${formatCurrency(Math.abs(netTotal))}`
              : formatCurrency(0)}
      </dd>
    </div>
  </dl>
  {!totalsValid && editable && (
    <p className="text-xs font-bold text-muted-foreground">
      Confere os valores para eu somar o lote.
    </p>
  )}

  {(status === "erro" || status === "salvo" || status === "recusado") &&
    proposalError && (
      <p
        role="alert"
        data-testid="bino-batch-error"
        className="mt-3 flex items-start gap-2 text-sm font-semibold leading-snug text-foreground"
      >
        <FontAwesomeIcon
          icon={iconAlertTriangle}
          className="mt-0.5 h-4 w-4 shrink-0 text-amber-500"
          aria-hidden="true"
        />
        <span>{proposalError}</span>
      </p>
    )}
  {(status === "pendente" || status === "salvando" || status === "erro") && (
    <div className="mt-3 flex gap-2">
      <button
        type="button"
        data-testid="bino-batch-confirm"
        aria-label={
          status === "erro"
            ? `Tentar de novo lançar ${itemCount} itens em lote`
            : `Confirmar lançamento de ${itemCount} itens em lote`
        }
        disabled={status === "salvando" || hasInvalid}
        onClick={onConfirm}
        className={BINO_CARD_PRIMARY_BUTTON}
      >
        {status === "salvando" ? (
          <>
            <FontAwesomeIcon
              icon={iconLoader2}
              className="h-4 w-4 animate-spin"
              aria-hidden="true"
            />
            Lançando…
          </>
        ) : status === "erro" ? (
          "Tentar de novo"
        ) : (
          <>
            <FontAwesomeIcon icon={iconCheck} className="h-4 w-4" aria-hidden="true" />
            Confirmar lote
          </>
        )}
      </button>
      {!uncertain && (
        <button
          type="button"
          data-testid="bino-batch-cancel"
          aria-label="Cancelar lote de lançamentos"
          disabled={status === "salvando"}
          onClick={onCancel}
          className={BINO_CARD_GHOST_BUTTON}
        >
          Cancelar
        </button>
      )}
    </div>
  )}

  {status === "salvo" && (
    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
      <p
        role="status"
        className="mr-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-bold text-primary-text"
      >
        <FontAwesomeIcon icon={iconCircleCheck} className="h-4 w-4 shrink-0" aria-hidden="true" />
        Lançados na viagem
      </p>
      <button
        type="button"
        data-testid="bino-batch-undo"
        aria-label="Desfazer lote de lançamentos"
        disabled={undoing || !hasSavedRecords}
        onClick={onUndo}
        className={BINO_CARD_UNDO_BUTTON}
      >
        {undoing ? (
          <>
            <FontAwesomeIcon
              icon={iconLoader2}
              className="h-3.5 w-3.5 animate-spin"
              aria-hidden="true"
            />
            Desfazendo…
          </>
        ) : (
          "Desfazer"
        )}
      </button>
    </div>
  )}

  {status === "cancelado" && (
    <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
      <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
      Cancelado
    </p>
  )}
  {status === "desfeito" && (
    <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
      <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
      Desfeito
    </p>
  )}
  {status === "recusado" && (
    <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
      <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
      Não lançado
    </p>
  )}
    </>
  );
}

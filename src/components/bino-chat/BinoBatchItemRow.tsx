// Linha editável de um item do lote do Bino (extraída de BinoChat.tsx).
import {
  BINO_BATCH_KIND_LABEL,
  BINO_PROPOSAL_COPY,
  formatProposalDate,
} from "./binoCardShared";
import {
  BinoBatchItemDraft,
  BinoBatchProposal,
} from "@/lib/binoChat";
import {
  formatCurrency,
  formatNumber,
} from "@/lib/calculations";
import { FontAwesomeIcon } from "@/lib/icons";

export function BinoBatchItemRow({
  item,
  draft,
  parsedValue,
  kmValid,
  invalid,
  number,
  editable,
  inputsDisabled,
  onPatchDraft,
}: {
  item: BinoBatchProposal["items"][number];
  draft: BinoBatchItemDraft;
  parsedValue: number | undefined;
  kmValid: boolean;
  invalid: boolean;
  number: number;
  editable: boolean;
  inputsDisabled: boolean;
  onPatchDraft: (patch: Partial<BinoBatchItemDraft>) => void;
}) {
  const copy = BINO_PROPOSAL_COPY[item.kind];
  const detailParts: string[] = [];
  if (item.kind === "despesa" && item.categoryLabel) {
    detailParts.push(item.categoryLabel);
  }
  if (item.kind === "abastecimento") {
    if (item.station) detailParts.push(item.station);
    if (item.liters !== undefined) {
      const displayedValue = editable ? parsedValue : item.value;
      detailParts.push(
        displayedValue !== undefined
          ? `${formatNumber(item.liters)} L · ${formatCurrency(displayedValue / item.liters)}/L`
          : `${formatNumber(item.liters)} L`,
      );
    }
    if (!editable && item.fullTank !== undefined) {
      detailParts.push(item.fullTank ? "Tanque cheio" : "Parcial");
    }
    if (!editable && item.kmCurrent !== undefined) {
      detailParts.push(`Km ${item.kmCurrent.toLocaleString("pt-BR")}`);
    }
  }
  if (item.kind === "frete" && (item.origin || item.destination)) {
    detailParts.push(
      [item.origin, item.destination].filter(Boolean).join(" → "),
    );
  }
  if (item.description) detailParts.push(item.description);
  detailParts.push(formatProposalDate(item.date));
  return (
    <li
      data-testid={`bino-batch-item-${number}`}
      className="border-t border-border/60 py-3 first:border-t-0"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-black tabular-nums text-primary-text"
        >
          {number}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-black text-foreground">
            <FontAwesomeIcon
              icon={copy.icon}
              className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            {BINO_BATCH_KIND_LABEL[item.kind]}
          </p>
          <p className="mt-0.5 break-words text-xs font-semibold text-muted-foreground">
            {detailParts.join(" · ")}
          </p>
          {editable ? (
            <div className="mt-2">
              <label className="flex items-center gap-2 text-sm font-bold text-foreground">
                <span aria-hidden="true">{copy.sign} R$</span>
                <span className="sr-only">
                  Valor do item {number} ({BINO_BATCH_KIND_LABEL[item.kind]}) em reais
                </span>
                <input
                  data-testid={`bino-batch-value-${number}`}
                  inputMode="decimal"
                  value={draft.valueText}
                  disabled={inputsDisabled}
                  aria-invalid={parsedValue === undefined}
                  onChange={(event) =>
                    onPatchDraft( { valueText: event.target.value })
                  }
                  placeholder="Ex.: 85,00"
                  className="min-h-11 w-32 min-w-0 rounded-xl border border-border bg-background px-3 text-base font-bold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
                />
              </label>
              {parsedValue === undefined && (
                <p className="mt-1 text-xs font-bold text-foreground">
                  Confere esse valor pra eu lançar.
                </p>
              )}
              {item.kind === "abastecimento" && (
                <div className="mt-2">
                  <p className="text-sm font-bold text-foreground">
                    Foi tanque cheio?
                  </p>
                  <div
                    className="mt-1.5 grid grid-cols-2 gap-2"
                    role="group"
                    aria-label={`Item ${number}: foi tanque cheio ou parcial?`}
                  >
                    {(
                      [
                        { value: true, label: "Tanque cheio" },
                        { value: false, label: "Parcial" },
                      ] as const
                    ).map((option) => {
                      const selected = draft.fullTank === option.value;
                      return (
                        <button
                          key={option.label}
                          type="button"
                          data-testid={
                            option.value
                              ? `bino-batch-tank-full-${number}`
                              : `bino-batch-tank-partial-${number}`
                          }
                          aria-pressed={selected}
                          aria-label={`Item ${number}: ${option.label.toLowerCase()}`}
                          disabled={inputsDisabled}
                          onClick={() =>
                            onPatchDraft( { fullTank: option.value })
                          }
                          className={`flex min-h-11 items-center justify-center rounded-full border px-3 text-sm font-bold transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-50 ${
                            selected
                              ? "border-primary bg-primary/15 text-foreground"
                              : "border-border text-muted-foreground hover:bg-foreground/[0.06]"
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                  {draft.fullTank === undefined && (
                    <p className="mt-1 text-xs font-bold text-foreground">
                      Escolhe tanque cheio ou parcial. Isso decide se a média fecha.
                    </p>
                  )}
                  <label className="mt-2 block text-sm font-bold text-foreground">
                    Km do painel
                    <input
                      data-testid={`bino-batch-km-${number}`}
                      inputMode="numeric"
                      value={draft.kmText}
                      disabled={inputsDisabled}
                      aria-invalid={!kmValid}
                      aria-label={`Km do painel do item ${number}`}
                      onChange={(event) =>
                        onPatchDraft( {
                          kmText: event.target.value
                            .replace(/\D/g, "")
                            .slice(0, 7),
                        })
                      }
                      placeholder="Ex.: 123456"
                      className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-bold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
                    />
                  </label>
                  {!kmValid && (
                    <p className="mt-1 text-xs font-bold text-foreground">
                      Informa o km do painel pra eu lançar.
                    </p>
                  )}
                </div>
              )}
              {invalid && <span className="sr-only">Item {number} precisa de correção antes de confirmar.</span>}
            </div>
          ) : null}
        </div>
        {!editable && (
          <p
            data-testid={`bino-batch-value-label-${number}`}
            className={`shrink-0 text-base font-black tabular-nums ${
              item.kind === "frete" ? "text-primary-text" : "text-foreground"
            }`}
          >
            {copy.sign} {formatCurrency(item.value)}
          </p>
        )}
      </div>
    </li>
  );
}

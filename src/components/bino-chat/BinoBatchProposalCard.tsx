// Cartão de lote do Bino (extraído de BinoChat.tsx).
import { BinoBatchCardFooter } from "./BinoBatchCardFooter";
import { BinoBatchItemRow } from "./BinoBatchItemRow";
import {
  BINO_CARD_GHOST_BUTTON,
  BINO_CARD_PRIMARY_BUTTON,
  BINO_CARD_UNDO_BUTTON,
  batchDraftsFrom,
  formatBatchValueText,
} from "./binoCardShared";
import {
  BinoBatchItemDraft,
  BinoBatchProposal,
  BinoChatMessage,
  calculateBinoBatchTotals,
  editBinoBatchItem,
  parseBinoBatchValueText,
} from "@/lib/binoChat";
import { formatCurrency } from "@/lib/calculations";
import {
  FontAwesomeIcon,
  iconAlertTriangle,
  iconCheck,
  iconCircleCheck,
  iconLoader2,
  iconReceipt,
  iconX,
} from "@/lib/icons";
import {
  useEffect,
  useState,
} from "react";

/**
 * Cartão de confirmação do lote que eu montei a partir da
 * conversa: 2 a 5 lançamentos da mesma viagem, numerados, com
 * total de saídas, total de fretes e líquido bem claros. Antes de
 * confirmar dá para corrigir o valor de cada item (e, no
 * abastecimento, tanque cheio/parcial e km do painel) sem mexer
 * nos demais — o que confirma é exatamente o estado exibido, com
 * a `version` uma acima quando algo mudou. Mesmo ciclo do cartão
 * único: nada entra sem o toque em "Confirmar", resultado
 * desconhecido não oferece Cancelar, e depois de lançado vira
 * recibo quieto com "Desfazer" do lote inteiro. Serve o chat
 * cheio e a miniatura.
 */
export function BinoBatchProposalCard({
  message,
  undoing = false,
  onConfirm,
  onCancel,
  onUndo,
  onDraftsChange,
}: {
  message: BinoChatMessage;
  /** Desfazer em andamento (o estado "salvo" continua na tela). */
  undoing?: boolean;
  onConfirm: (batchProposal: BinoBatchProposal) => void;
  onCancel: () => void;
  onUndo: () => void;
  onDraftsChange?: (drafts: BinoBatchItemDraft[]) => void;
}) {
  const batch = message.batchProposal;
  const usableDrafts = batch &&
      (message.batchDraftsKey === undefined ||
        message.batchDraftsKey === batch.idempotencyKey) &&
      message.batchDrafts?.length === batch.items.length
    ? message.batchDrafts
    : undefined;
  const [drafts, setDrafts] = useState<BinoBatchItemDraft[]>(() =>
    usableDrafts ?? (batch ? batchDraftsFrom(batch) : [])
  );
  useEffect(() => {
    if (batch) {
      setDrafts(usableDrafts ?? batchDraftsFrom(batch));
    }
    // Só troca de lote reseta a edição; confirmar o lote editado
    // (version nova, mesma chave) não apaga o que está na tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch?.idempotencyKey]);
  if (!batch) return null;
  const status = message.proposalStatus ?? "pendente";
  const faded =
    status === "cancelado" || status === "desfeito" || status === "recusado";
  // Confirmação enviada sem resposta: pode ter lançado tudo. Sem
  // Cancelar e sem editar (o lote que chegou pode ser este); só
  // tentar de novo com o mesmo lote, que a idempotência protege.
  const uncertain = status === "erro" && message.proposalUncertain === true;
  const editable =
    (status === "pendente" || status === "erro" || status === "salvando") &&
    !uncertain;
  const inputsDisabled = status === "salvando" || uncertain;

  const itemStates = batch.items.map((item, index) => {
    const draft = drafts[index] ?? {
      valueText: formatBatchValueText(item.value),
      fullTank: item.fullTank,
      kmText: item.kmCurrent ? String(item.kmCurrent) : "",
    };
    const parsedValue = parseBinoBatchValueText(draft.valueText);
    const kmValue = Number(draft.kmText.replace(/\D/g, ""));
    const kmValid = kmValue > 0 && kmValue <= 9_999_999;
    const invalid =
      editable &&
      (parsedValue === undefined ||
        (item.kind === "abastecimento" &&
          (draft.fullTank === undefined || !kmValid)));
    return { item, draft, parsedValue, kmValue, kmValid, invalid };
  });
  const hasInvalid = itemStates.some((state) => state.invalid);

  // Totais do estado exibido: editando, somam os valores
  // digitados; valor torto no meio da edição mostra "—" em vez
  // de um total errado com cara de certo.
  const totalsValid = itemStates.every(
    (state) => !editable || state.parsedValue !== undefined,
  );
  const { expensesTotal, freightsTotal, netTotal } =
    calculateBinoBatchTotals(
      itemStates.map((state) => ({
        kind: state.item.kind,
        value: editable ? state.parsedValue : state.item.value,
      })),
    );
  const patchDraft = (index: number, patch: Partial<BinoBatchItemDraft>) => {
    const next = drafts.map((draft, i) =>
      i === index ? { ...draft, ...patch } : draft,
    );
    setDrafts(next);
    onDraftsChange?.(next);
  };

  const confirmEditedBatch = () => {
    if (hasInvalid) return;
    let edited = batch;
    let changed = false;
    for (const state of itemStates) {
      const { item, draft, parsedValue, kmValue } = state;
      if (parsedValue === undefined) return;
      const patch: {
        value?: number;
        fullTank?: boolean;
        kmCurrent?: number;
      } = {};
      if (Math.round(parsedValue * 100) !== Math.round(item.value * 100)) {
        patch.value = parsedValue;
      }
      if (item.kind === "abastecimento") {
        if (draft.fullTank !== item.fullTank) patch.fullTank = draft.fullTank;
        if (kmValue !== item.kmCurrent) patch.kmCurrent = kmValue;
      }
      if (Object.keys(patch).length === 0) continue;
      const next = editBinoBatchItem(edited, item.idempotencyKey, patch);
      if (!next) return;
      edited = next;
      changed = true;
    }
    // A version sobe uma vez só, mesmo editando vários itens: o
    // lote confirmado é o exibido, nem um centavo a mais.
    onConfirm(changed ? { ...edited, version: batch.version + 1 } : batch);
  };

  return (
    <div
      data-testid="bino-batch-card"
      role="group"
      aria-label={`Lançar ${batch.items.length} itens em lote na viagem ${batch.tripLabel}`}
      className={`mt-2 w-full min-w-0 rounded-[20px] border border-border bg-card p-4 shadow-sm transition-opacity duration-200 ${faded ? "opacity-60" : ""}`}
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary-text"
        >
          <FontAwesomeIcon icon={iconReceipt} className="h-[18px] w-[18px]" />
        </span>
        <p className="min-w-0 flex-1 text-sm font-black leading-tight text-foreground">
          Lançar em lote ({batch.items.length} itens)
          <span className="block truncate text-xs font-semibold text-muted-foreground">
            {status === "salvo"
              ? "Já entraram na viagem"
              : status === "cancelado" || status === "recusado"
                ? "Não lancei nada"
                : status === "desfeito"
                  ? "Tirei da viagem"
                  : uncertain
                    ? "Não sei se lançou"
                    : "Confere antes de eu lançar"}
          </span>
        </p>
      </div>

      <p
        data-testid="bino-batch-trip"
        className="mt-3 break-words text-sm font-bold text-foreground"
      >
        <span className="text-xs font-semibold text-muted-foreground">
          Viagem{" "}
        </span>
        {batch.tripLabel}
      </p>

      <ol className="mt-1">
        {itemStates.map(({ item, draft, parsedValue, kmValid, invalid }, index) => (
          <BinoBatchItemRow
            key={item.idempotencyKey}
            item={item}
            draft={draft}
            parsedValue={parsedValue}
            kmValid={kmValid}
            invalid={invalid}
            number={index + 1}
            editable={editable}
            inputsDisabled={inputsDisabled}
            onPatchDraft={(patch) => patchDraft(index, patch)}
          />
        ))}
      </ol>

      <BinoBatchCardFooter
        expensesTotal={expensesTotal}
        freightsTotal={freightsTotal}
        netTotal={netTotal}
        totalsValid={totalsValid}
        editable={editable}
        status={status}
        proposalError={message.proposalError}
        itemCount={batch.items.length}
        hasInvalid={hasInvalid}
        uncertain={uncertain}
        undoing={undoing}
        hasSavedRecords={Boolean(message.savedRecords?.length)}
        onConfirm={confirmEditedBatch}
        onCancel={onCancel}
        onUndo={onUndo}
      />
    </div>
  );
}

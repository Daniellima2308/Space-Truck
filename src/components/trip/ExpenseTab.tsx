import { useEffect, useRef, useState } from "react";
import { projectExpenseChanges, type PendingExpenseChange } from "@/lib/pendingExpenseChanges";
import { Trip, Expense, ExpenseCategory, EXPENSE_CATEGORY_LABELS } from "@/types";
import { formatCurrency, formatDate } from "@/lib/calculations";
import { ReceiptUpload } from "@/components/ReceiptUpload";
import { DeleteConfirmDialog } from "@/components/trip/DeleteConfirmDialog";
import { FontAwesomeIcon, iconLoader2, iconPencil, iconPlus, iconTrash2 } from "@/lib/icons";

interface ExpenseTabProps {
  trip: Trip;
  pendingChanges?: readonly PendingExpenseChange[];
  isOpen: boolean;
  showForm: boolean;
  setShowForm: (v: boolean) => void;
  addExpense: (tripId: string, e: Omit<Expense, "id" | "tripId">) => Promise<void>;
  updateExpense: (tripId: string, expenseId: string, e: Omit<Expense, "id" | "tripId">) => Promise<void>;
  deleteExpense: (tripId: string, expenseId: string) => Promise<void>;
}

function ExpenseForm({
  initial,
  onSubmit,
  onCancel,
  isEdit,
  isSubmitting,
}: {
  initial?: Partial<Expense>;
  onSubmit: (data: Omit<Expense, "id" | "tripId">) => Promise<void>;
  onCancel: () => void;
  isEdit: boolean;
  isSubmitting: boolean;
}) {
  const valueInputRef = useRef<HTMLInputElement | null>(null);
  // Sem pré-marcação: "Pedágio" escolhido sozinho contaminava lançamento
  // de alimentação. A descrição sugere a categoria; o motorista confirma.
  const [cat, setCat] = useState<ExpenseCategory | "">(initial?.category ?? "");
  const [catTouched, setCatTouched] = useState(!!initial?.category);
  const [desc, setDesc] = useState(initial?.description ?? "");
  const [value, setValue] = useState(initial?.value != null ? formatCurrency(initial.value) : "");
  const [date, setDate] = useState(initial?.date ?? new Date().toISOString().slice(0, 10));
  const [receiptUrl, setReceiptUrl] = useState<string | undefined>(initial?.receiptUrl);
  const [receiptBusy, setReceiptBusy] = useState(false);

  useEffect(() => {
    setCat(initial?.category ?? "");
    setCatTouched(!!initial?.category);
    setDesc(initial?.description ?? "");
    setValue(initial?.value != null ? formatCurrency(initial.value) : "");
    setDate(initial?.date ?? new Date().toISOString().slice(0, 10));
    setReceiptUrl(initial?.receiptUrl);
  }, [initial]);

  const moveValueCaretToEnd = () => {
    const input = valueInputRef.current;
    if (!input) return;
    const cursorPosition = input.value.length;
    input.setSelectionRange(cursorPosition, cursorPosition);
  };

  const parseCurrencyInputValue = (input: string): number => {
    if (!input.trim()) return 0;
    const sanitized = input.replace(/[^\d,.-]/g, "");
    const normalized = sanitized.includes(",")
      ? sanitized.replace(/\./g, "").replace(",", ".")
      : sanitized.replace(/\.(?=.*\.)/g, "");
    return Number(normalized);
  };

  const formatCurrencyInputValue = (input: string): string => {
    const digitsOnly = input.replace(/\D/g, "");
    if (!digitsOnly) return "";
    return formatCurrency(Number(digitsOnly) / 100);
  };

  const submitLabel = isEdit ? "Atualizar despesa" : "Salvar despesa";
  const pendingLabel = isEdit ? "Atualizando..." : "Salvando...";

  const suggestCategory = (text: string): ExpenseCategory | "" => {
    const normalized = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (/pedagio|praca/.test(normalized)) return "pedagio";
    if (/comida|almoco|janta|lanche|restaurante|marmita|cafe/.test(normalized)) return "alimentacao";
    if (/hotel|pernoite|pousada/.test(normalized)) return "hospedagem";
    if (/estacionamento/.test(normalized)) return "estacionamento";
    if (/multa/.test(normalized)) return "multa";
    if (/oficina|pneu|oleo|manutencao|borracharia/.test(normalized)) return "manutencao";
    return "";
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!value || !cat || isSubmitting || receiptBusy) return;
    const expenseValue = parseCurrencyInputValue(value);
    if (!(expenseValue > 0)) return;
    const finalDesc = desc.trim() || EXPENSE_CATEGORY_LABELS[cat];
    await onSubmit({
      category: cat,
      description: finalDesc,
      value: expenseValue,
      date,
      receiptUrl,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="gradient-card rounded-xl p-4 space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <select aria-label="Categoria da despesa" value={cat} onChange={(e) => { setCat(e.target.value as ExpenseCategory); setCatTouched(true); }} className="input-field col-span-2" disabled={isSubmitting}>
          <option value="" disabled>Escolhe a categoria</option>
          {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input placeholder="Descrição (opcional)" value={desc} onChange={(e) => { setDesc(e.target.value); if (!catTouched) setCat(suggestCategory(e.target.value)); }} className="input-field col-span-2" disabled={isSubmitting} />
        <input
          ref={valueInputRef}
          placeholder="Valor (R$)"
          type="text"
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(formatCurrencyInputValue(e.target.value))}
          onFocus={() => {
            if (!value.trim()) setValue(formatCurrency(0));
            requestAnimationFrame(moveValueCaretToEnd);
          }}
          onBlur={() => {
            if (parseCurrencyInputValue(value) <= 0) setValue("");
          }}
          className="input-field"
          disabled={isSubmitting}
        />
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input-field" disabled={isSubmitting} />
      </div>
      <ReceiptUpload value={receiptUrl} onChange={setReceiptUrl} onBusyChange={setReceiptBusy} disabled={isSubmitting} />
      <div className="flex gap-2">
        <button type="submit" disabled={isSubmitting || receiptBusy || !cat} className="flex-1 gradient-profit text-primary-foreground rounded-lg py-2.5 text-sm font-bold min-h-[44px] disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2">{isSubmitting && <FontAwesomeIcon icon={iconLoader2} className="w-4 h-4 animate-spin" />}{isSubmitting ? pendingLabel : submitLabel}</button>
        <button type="button" onClick={onCancel} disabled={isSubmitting} className="px-4 py-2.5 bg-secondary rounded-lg text-sm font-medium min-h-[44px] disabled:opacity-60 disabled:cursor-not-allowed">Cancelar</button>
      </div>
    </form>
  );
}

export function ExpenseTab({ trip, isOpen, showForm, setShowForm, addExpense, updateExpense, deleteExpense, pendingChanges = [] }: Readonly<ExpenseTabProps>) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);
  const [expenseToDelete, setExpenseToDelete] = useState<Expense | null>(null);
  const [isDeletingExpense, setIsDeletingExpense] = useState(false);
  const busyExpenses = useRef(new Set<string>());
  const addingExpense = useRef(false);
  const { visible, deleted, pendingIds, addedIds } = projectExpenseChanges(trip.expenses, pendingChanges, trip.id);
  const hasPending = deleted.length > 0 || visible.some(expense => pendingIds.has(expense.id));

  const handleAdd = async (data: Omit<Expense, "id" | "tripId">) => {
    if (addingExpense.current) return;
    addingExpense.current = true;
    try {
      setSubmittingKey("new");
      await addExpense(trip.id, data);
      setShowForm(false);
    } catch {
      // A mutação já exibiu o erro; manter formulário e comprovante para recuperação.
    } finally {
      addingExpense.current = false;
      setSubmittingKey(null);
    }
  };

  const handleUpdate = async (expenseId: string, data: Omit<Expense, "id" | "tripId">) => {
    if (pendingIds.has(expenseId) || busyExpenses.current.has(expenseId)) return;
    busyExpenses.current.add(expenseId);
    try {
      setSubmittingKey(expenseId);
      await updateExpense(trip.id, expenseId, data);
      setExpandedId(null);
    } catch {
      // A mutação já exibiu o erro; manter formulário e comprovante para recuperação.
    } finally {
      busyExpenses.current.delete(expenseId);
      setSubmittingKey(null);
    }
  };

  const handleDelete = async () => {
    if (!expenseToDelete || isDeletingExpense) return;
    const expenseId = expenseToDelete.id;
    if (pendingIds.has(expenseId)) {
      setExpenseToDelete(null);
      return;
    }
    if (busyExpenses.current.has(expenseId)) return;
    busyExpenses.current.add(expenseId);
    try {
      setIsDeletingExpense(true);
      await deleteExpense(trip.id, expenseId);
      setExpenseToDelete(null);
    } catch {
      // A fila não confirmou a gravação; manter a confirmação aberta.
    } finally {
      busyExpenses.current.delete(expenseId);
      setIsDeletingExpense(false);
    }
  };

  return (
    <>
    <div className="space-y-2">
      {hasPending && (
        <output className="block text-xs text-muted-foreground rounded-lg border border-border p-3">Alterações salvas no celular. Aguardando confirmação da sincronização. Os totais da viagem serão atualizados após a confirmação.</output>
      )}
      {deleted.map(expense => (
        <p key={expense.id} className="text-xs text-muted-foreground px-3 py-2 rounded-lg border border-dashed border-border">Exclusão pendente: {expense.description}</p>
      ))}
      {visible.length === 0 && deleted.length === 0 && (
        <div className="gradient-card rounded-xl border border-dashed border-border/70 p-4">
          <p className="text-sm font-semibold text-foreground">Ainda não há despesa lançada.</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Pedágio, diária e outros custos entram aqui. Se ainda não teve gasto, tudo certo — lance só quando acontecer.
          </p>
        </div>
      )}

      {visible.map((e: Expense) => (
        <div key={e.id} className="space-y-0">
          <div className={`gradient-card rounded-lg p-3 flex items-center justify-between ${expandedId === e.id ? "rounded-b-none" : ""}`}>
            <div>
              <p className="text-sm font-medium">{e.description}</p>
              {pendingIds.has(e.id) && <p className="text-xs text-muted-foreground">{addedIds.has(e.id) ? "Inclusão pendente de sincronização" : "Edição pendente de sincronização"}</p>}
              <p className="text-xs text-muted-foreground">{EXPENSE_CATEGORY_LABELS[e.category as ExpenseCategory]} • {formatDate(e.date)}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold font-mono text-expense">{formatCurrency(e.value)}</span>
              {isOpen && (
                <>
                  <button onClick={() => setExpandedId(expandedId === e.id ? null : e.id)} disabled={pendingIds.has(e.id) || submittingKey === e.id || isDeletingExpense} className="p-1 disabled:opacity-50" aria-label="Editar despesa"><FontAwesomeIcon icon={iconPencil} className="w-3.5 h-3.5 text-muted-foreground hover:text-foreground" /></button>
                  <button onClick={() => setExpenseToDelete(e)} disabled={pendingIds.has(e.id) || submittingKey === e.id || isDeletingExpense} className="p-1 disabled:opacity-50" aria-label="Excluir despesa"><FontAwesomeIcon icon={iconTrash2} className="w-3.5 h-3.5 text-expense" /></button>
                </>
              )}
            </div>
          </div>
          {expandedId === e.id && !pendingIds.has(e.id) && (
            <div className="border border-t-0 border-border rounded-b-lg overflow-hidden">
              <ExpenseForm
                initial={e}
                isEdit
                isSubmitting={submittingKey === e.id}
                onSubmit={(data) => handleUpdate(e.id, data)}
                onCancel={() => setExpandedId(null)}
              />
            </div>
          )}
        </div>
      ))}
      {isOpen && (showForm ? (
        <ExpenseForm isEdit={false} isSubmitting={submittingKey === "new"} onSubmit={handleAdd} onCancel={() => setShowForm(false)} />
      ) : (
        <button onClick={() => setShowForm(true)}
          className="w-full border border-dashed border-border rounded-lg p-3 flex items-center justify-center gap-2 text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors text-sm font-medium min-h-[44px]">
          <FontAwesomeIcon icon={iconPlus} className="w-4 h-4" /> Adicionar despesa
        </button>
      ))}
    </div>
    <DeleteConfirmDialog
      open={!!expenseToDelete}
      onOpenChange={(open) => {
        if (!open && !isDeletingExpense) setExpenseToDelete(null);
      }}
      onConfirm={handleDelete}
      title="Excluir despesa?"
      description="Essa ação remove esta despesa dos lançamentos."
      isLoading={isDeletingExpense}
    />
    </>
  );
}

import { EXPENSE_CATEGORY_LABELS, type Expense, type ExpenseCategory } from "@/types";
import type { OfflineAction } from "./offlineQueue";

export type PendingExpenseChange = {
  actionId: string;
  expenseId: string;
  type: "updateExpense" | "deleteExpense";
  values?: Pick<Expense, "category" | "description" | "value" | "date">;
};

export function isExpenseChange(type: string): type is PendingExpenseChange["type"] {
  return type === "updateExpense" || type === "deleteExpense";
}

export class PendingExpenseChangeError extends Error {
  constructor() {
    super("Esta despesa já tem uma alteração aguardando sincronização.");
    this.name = "PendingExpenseChangeError";
  }
}

// The view never carries receipt contents or writes to the confirmed cache.
export function pendingExpenseChanges(queue: readonly OfflineAction[]): PendingExpenseChange[] {
  return queue.flatMap(action => {
    const { type, payload } = action;
    if (!isExpenseChange(type) || typeof payload?.id !== "string") return [];
    const change: PendingExpenseChange = { actionId: action.id, expenseId: payload.id, type };
    if (type === "updateExpense" && typeof payload.category === "string" &&
        Object.hasOwn(EXPENSE_CATEGORY_LABELS, payload.category) &&
        typeof payload.description === "string" && typeof payload.value === "number" &&
        Number.isFinite(payload.value) && typeof payload.date === "string") {
      change.values = {
        category: payload.category as ExpenseCategory, description: payload.description,
        value: payload.value, date: payload.date,
      };
    }
    return [change];
  });
}

export function mergePendingExpenseChanges(
  previous: readonly PendingExpenseChange[], current: readonly PendingExpenseChange[],
): PendingExpenseChange[] {
  const byAction = new Map(previous.map(change => [change.actionId, change]));
  for (const change of current) byAction.set(change.actionId, change);
  return [...byAction.values()];
}

export function projectExpenseChanges(expenses: readonly Expense[], changes: readonly PendingExpenseChange[]) {
  const pendingIds = new Set<string>();
  const deletedIds = new Set<string>();
  const edits = new Map<string, PendingExpenseChange["values"]>();
  for (const change of changes) {
    pendingIds.add(change.expenseId);
    if (change.type === "deleteExpense") deletedIds.add(change.expenseId);
    else if (change.values) edits.set(change.expenseId, change.values);
  }
  const visible: Expense[] = [];
  const deleted: Expense[] = [];
  for (const expense of expenses) {
    if (deletedIds.has(expense.id)) {
      deleted.push(expense);
    } else {
      const edit = edits.get(expense.id);
      visible.push(edit ? { ...expense, ...edit } : expense);
    }
  }
  return { visible, deleted, pendingIds };
}

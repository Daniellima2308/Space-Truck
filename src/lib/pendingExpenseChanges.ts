import { EXPENSE_CATEGORY_LABELS, type Expense, type ExpenseCategory, type Fueling } from "@/types";
import type { OfflineAction } from "./offlineQueue";

export type PendingExpenseChange = {
  actionId: string;
  expenseId: string;
  type: "addExpense" | "updateExpense" | "deleteExpense";
  tripId?: string;
  values?: Pick<Expense, "category" | "description" | "value" | "date">;
};

export function isExpenseChange(type: string): type is "updateExpense" | "deleteExpense" {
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
    if (!(isExpenseChange(type) || type === "addExpense") || typeof payload?.id !== "string" || !payload.id) return [];
    const change: PendingExpenseChange = { actionId: action.id, expenseId: payload.id, type };
    if (type === "addExpense") {
      if (typeof payload.trip_id !== "string" || !payload.trip_id) return [];
      change.tripId = payload.trip_id;
    }
    if (type !== "deleteExpense" && typeof payload.category === "string" &&
        Object.hasOwn(EXPENSE_CATEGORY_LABELS, payload.category) &&
        typeof payload.description === "string" && typeof payload.value === "number" &&
        Number.isFinite(payload.value) && typeof payload.date === "string") {
      change.values = {
        category: payload.category as ExpenseCategory, description: payload.description,
        value: payload.value, date: payload.date,
      };
    }
    return type === "addExpense" && !change.values ? [] : [change];
  });
}

export function mergePendingExpenseChanges<T extends { actionId: string }>(
  previous: readonly T[], current: readonly T[],
): T[] {
  const byAction = new Map(previous.map(change => [change.actionId, change]));
  for (const change of current) byAction.set(change.actionId, change);
  return [...byAction.values()];
}

export function projectExpenseChanges(expenses: readonly Expense[], changes: readonly PendingExpenseChange[], tripId?: string) {
  const pendingIds = new Set<string>();
  const deletedIds = new Set<string>();
  const edits = new Map<string, PendingExpenseChange["values"]>();
  const additions = new Map<string, Expense>();
  for (const change of changes) {
    if (change.type === "addExpense") {
      if (change.tripId !== tripId || !change.tripId || !change.values) continue;
      additions.set(change.expenseId, {id:change.expenseId, tripId:change.tripId, ...change.values});
    } else if (change.type === "deleteExpense") {
      deletedIds.add(change.expenseId);
    } else if (change.values) {
      edits.set(change.expenseId, change.values);
    }
    pendingIds.add(change.expenseId);
  }
  const visible: Expense[] = [];
  const deleted: Expense[] = [];
  const records = new Map(expenses.map(expense => [expense.id, expense]));
  for (const [id, expense] of additions) if (!records.has(id)) records.set(id, expense);
  for (const expense of records.values()) {
    if (deletedIds.has(expense.id)) {
      deleted.push(expense);
    } else {
      const edit = edits.get(expense.id);
      visible.push(edit ? { ...expense, ...edit } : expense);
    }
  }
  return { visible, deleted, pendingIds, addedIds: new Set(additions.keys()) };
}

// Only display raw, user-entered fueling data while pending. Calculations such as
// consumption, allocation and odometer remain based on the confirmed snapshot.
export interface PendingFuelingCreation {
  actionId: string;
  type: "addFueling";
  fueling: Fueling;
}

export type PendingTripChange = PendingExpenseChange | PendingFuelingCreation;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function pendingFuelingCreations(queue: readonly OfflineAction[]): PendingFuelingCreation[] {
  return queue.flatMap(({id: actionId, type, payload}) => {
    if (type !== "addFueling" || typeof payload?.id !== "string" || !payload.id ||
        typeof payload.trip_id !== "string" || !payload.trip_id ||
        typeof payload.station !== "string" || typeof payload.date !== "string" ||
        !isFiniteNumber(payload.total_value) || !isFiniteNumber(payload.liters) ||
        !isFiniteNumber(payload.km_current) || !isFiniteNumber(payload.price_per_liter)) return [];
    return [{
      actionId, type: "addFueling" as const,
      fueling: {
        id: payload.id, tripId: payload.trip_id, stationName: payload.station,
        totalValue: payload.total_value, liters: payload.liters, kmCurrent: payload.km_current,
        pricePerLiter: payload.price_per_liter, fullTank: payload.full_tank ?? true,
        average: 0, date: payload.date,
      },
    }];
  });
}

export function pendingTripChanges(queue: readonly OfflineAction[]): PendingTripChange[] {
  return [...pendingExpenseChanges(queue), ...pendingFuelingCreations(queue)];
}

export function projectFuelingCreations(
  fuelings: readonly Fueling[], creations: readonly PendingFuelingCreation[], tripId: string,
) {
  const records = new Map(fuelings.map(fueling => [fueling.id, fueling]));
  const pendingIds = new Set<string>();
  for (const {fueling} of creations) {
    if (fueling.tripId !== tripId) continue;
    pendingIds.add(fueling.id);
    if (!records.has(fueling.id)) records.set(fueling.id, fueling);
  }
  return { visible: [...records.values()], pendingIds };
}

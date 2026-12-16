import { EXPENSE_CATEGORY_LABELS, RECEIVABLE_PLAN_TYPES, type BalanceAdjustment, type BalanceReleaseMode, type DeliveryProofStatus, type Expense, type ExpenseCategory, type Freight, type FreightStatus, type Fueling, type ReceivableMode, type ReceivablePlanType } from "@/types";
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

export type PendingTripChange = PendingExpenseChange | PendingFuelingCreation | PendingFreightCreation;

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
        pricePerLiter: payload.price_per_liter, fullTank: payload.full_tank ?? false,
        average: 0, date: payload.date,
      },
    }];
  });
}

export function pendingTripChanges(queue: readonly OfflineAction[]): PendingTripChange[] {
  return [...pendingExpenseChanges(queue), ...pendingFuelingCreations(queue), ...pendingFreightCreations(queue)];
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

// Only display raw, user-entered freight data while pending. Route estimate,
// totals and odometer remain based on the confirmed snapshot — same rule as
// fuelings. The replay itself is idempotent (ensureReplayInsert): the same
// queued inclusion never creates a second row. Visibility is what prevents
// the driver from creating the same freight twice (B4).
export interface PendingFreightCreation {
  actionId: string;
  type: "addFreight";
  freight: Freight;
}

const FREIGHT_STATUSES = new Set(["planned", "in_progress", "completed"]);
const RECEIVABLE_MODES = new Set(["off", "basic", "complete"]);
const DELIVERY_PROOF_STATUSES = new Set(["not_required", "pending_send", "sent", "confirmed"]);
const BALANCE_RELEASE_MODES = new Set(["none", "proof_photo", "physical_proof", "agreed_deadline", "direct_delivery"]);

function asFreightStatus(value: unknown): FreightStatus | null {
  return typeof value === "string" && FREIGHT_STATUSES.has(value) ? (value as FreightStatus) : null;
}

function asReceivableMode(value: unknown): ReceivableMode {
  return typeof value === "string" && RECEIVABLE_MODES.has(value) ? (value as ReceivableMode) : "off";
}

function asReceivablePlanType(value: unknown): ReceivablePlanType {
  return typeof value === "string" && (RECEIVABLE_PLAN_TYPES as readonly string[]).includes(value)
    ? (value as ReceivablePlanType)
    : "undefined";
}

function asDeliveryProofStatus(value: unknown): DeliveryProofStatus {
  return typeof value === "string" && DELIVERY_PROOF_STATUSES.has(value)
    ? (value as DeliveryProofStatus)
    : "not_required";
}

function asBalanceReleaseMode(value: unknown): BalanceReleaseMode {
  return typeof value === "string" && BALANCE_RELEASE_MODES.has(value)
    ? (value as BalanceReleaseMode)
    : "none";
}

function asBalanceAdjustments(value: unknown): BalanceAdjustment[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const adjustments = value.filter(
    (item): item is BalanceAdjustment =>
      !!item && typeof item === "object" &&
      ((item as { type?: unknown }).type === "discount" || (item as { type?: unknown }).type === "increase") &&
      isFiniteNumber((item as { amount?: unknown }).amount),
  );
  return adjustments.length > 0 ? adjustments : undefined;
}

export function pendingFreightCreations(queue: readonly OfflineAction[]): PendingFreightCreation[] {
  return queue.flatMap(({ id: actionId, type, payload, createdAt }) => {
    const status = asFreightStatus(payload?.status);
    if (type !== "addFreight" || typeof payload?.id !== "string" || !payload.id ||
        typeof payload.trip_id !== "string" || !payload.trip_id ||
        typeof payload.origin !== "string" || typeof payload.destination !== "string" ||
        !isFiniteNumber(payload.km_initial) || !isFiniteNumber(payload.gross_value) ||
        !isFiniteNumber(payload.commission_percent) || !isFiniteNumber(payload.commission_value) ||
        !status) return [];
    return [{
      actionId, type: "addFreight" as const,
      freight: {
        id: payload.id, tripId: payload.trip_id, origin: payload.origin, destination: payload.destination,
        kmInitial: payload.km_initial, grossValue: payload.gross_value,
        commissionPercent: payload.commission_percent, commissionValue: payload.commission_value,
        status, estimatedDistance: isFiniteNumber(payload.estimated_distance) ? payload.estimated_distance : 0,
        paymentDueDate: typeof payload.payment_due_date === "string" && payload.payment_due_date !== "" ? payload.payment_due_date : undefined,
        receivableMode: asReceivableMode(payload.receivable_mode),
        receivablePlanType: asReceivablePlanType(payload.receivable_plan_type),
        amountReceived: isFiniteNumber(payload.amount_received) ? payload.amount_received : 0,
        advanceAmount: isFiniteNumber(payload.advance_amount) ? payload.advance_amount : undefined,
        payerName: typeof payload.payer_name === "string" && payload.payer_name.trim() !== "" ? payload.payer_name.trim() : undefined,
        deliveryProofStatus: asDeliveryProofStatus(payload.delivery_proof_status),
        balanceReleaseMode: asBalanceReleaseMode(payload.balance_release_mode),
        balanceAdjustments: asBalanceAdjustments(payload.balance_adjustments),
        createdAt,
      },
    }];
  });
}

export function projectFreightCreations(
  freights: readonly Freight[], creations: readonly PendingFreightCreation[], tripId: string,
) {
  const records = new Map(freights.map(freight => [freight.id, freight]));
  const pendingIds = new Set<string>();
  for (const { freight } of creations) {
    if (freight.tripId !== tripId) continue;
    pendingIds.add(freight.id);
    if (!records.has(freight.id)) records.set(freight.id, freight);
  }
  return { visible: [...records.values()], pendingIds };
}

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  actions: [] as Array<{ id: string; type: string; payload: Record<string, unknown> }>,
  inserted: [] as Array<Record<string, unknown>>,
  persistReceipt: vi.fn(),
  persistFuelingAdd: vi.fn(),
  persistFuelingUpdate: vi.fn(),
  removeFromQueue: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/lib/offlineQueue", () => ({
  getOfflineQueue: () => state.actions,
  removeFromQueue: state.removeFromQueue,
  ensureOfflineRecordId: vi.fn(async (action: { payload: Record<string, unknown> }) => String(action.payload.id)),
  ensureOfflinePromotionTarget: vi.fn(),
}));

vi.mock("@/lib/offlineStorageStatus", () => ({
  hasUnreadableOfflineQueue: vi.fn(() => false),
}));

vi.mock("@/lib/offlineRecalculations", () => ({
  getOfflineRecalculations: vi.fn(() => []),
  removeOfflineRecalculation: vi.fn(),
  saveOfflineRecalculation: vi.fn(),
}));

vi.mock("@/lib/receiptStorage", () => ({
  persistReceipt: state.persistReceipt,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: vi.fn(() => ({ insert: state.insert, update: state.update })),
  },
}));

vi.mock("@/context/mutations/helpers", () => ({
  buildRouteFailureDetails: vi.fn(),
  ensureReplayInsert: vi.fn(async (request: PromiseLike<{ error: { message?: string } | null }>) => {
    const result = await request;
    if (result.error) throw new Error(result.error.message || "Falha no insert sintético.");
    return result;
  }),
  persistFuelingAdd: state.persistFuelingAdd,
  persistFuelingDelete: vi.fn(),
  persistFuelingUpdate: state.persistFuelingUpdate,
  recalculateVehicleKm: vi.fn(),
  recalculateAfterConfirmedWrite: vi.fn(),
  reprocessVehicleFuelings: vi.fn(),
  refreshFreightEstimatedDistance: vi.fn(),
  resolveFreightEstimatedDistance: vi.fn(),
  updateTripEstimatedDistanceBySum: vi.fn(),
}));

import { syncOfflineQueue } from "@/context/mutations/offlineSync";

const receipt = "data:image/jpeg;base64,/9j/2Q==";

function queuedExpense() {
  return {
    id: "queue-expense",
    type: "addExpense",
    payload: {
      id: "expense-1",
      trip_id: "trip-1",
      category: "pedagio",
      description: "Pedágio",
      value: 50,
      date: "2026-12-08",
      receipt_url: receipt,
    },
  };
}

function queuedFueling(type: "addFueling" | "updateFueling") {
  return {
    id: "queue-fueling",
    type,
    payload: {
      id: "fueling-1",
      trip_id: "trip-1",
      station: "Posto A",
      total_value: 300,
      liters: 50,
      km_current: 600,
      full_tank: true,
      date: "2026-12-08",
      receipt_url: receipt,
    },
  };
}

describe("replay offline de comprovantes", () => {
  beforeEach(() => {
    state.actions = [queuedExpense()];
    state.inserted = [];
    const chain = { eq: () => chain, select: () => Promise.resolve({ error: null, data: [{ id: "expense-1" }] }) };
    state.update.mockReset().mockReturnValue(chain);
    state.persistReceipt.mockReset().mockResolvedValue("user-1/receipt.jpg");
    state.persistFuelingAdd.mockReset().mockResolvedValue(undefined);
    state.persistFuelingUpdate.mockReset().mockResolvedValue(undefined);
    state.removeFromQueue.mockReset().mockResolvedValue(undefined);
    state.insert.mockReset().mockImplementation(async (payload: Record<string, unknown>) => {
      state.inserted.push(payload);
      return { error: null };
    });
  });

  it("converte o comprovante antes de confirmar a gravação da despesa", async () => {
    const result = await syncOfflineQueue("user-1", () => false);

    expect(state.persistReceipt).toHaveBeenCalledWith(receipt, "user-1", expect.any(Function));
    expect(state.inserted).toHaveLength(1);
    expect(state.inserted[0]).toMatchObject({
      id: "expense-1",
      user_id: "user-1",
      receipt_url: "user-1/receipt.jpg",
    });
    expect(state.removeFromQueue).toHaveBeenCalledWith("queue-expense", "user-1");
    expect(result?.errors).toBe(0);
  });

  it("converte o comprovante de abastecimento antes do replay", async () => {
    state.actions = [queuedFueling("addFueling")];

    const result = await syncOfflineQueue("user-1", () => false);

    expect(state.persistReceipt).toHaveBeenCalledWith(receipt, "user-1", expect.any(Function));
    expect(state.persistFuelingAdd).toHaveBeenCalledWith(expect.objectContaining({
      userId: "user-1",
      tripId: "trip-1",
      fuelingId: "fueling-1",
      fueling: expect.objectContaining({ receiptUrl: "user-1/receipt.jpg" }),
      offlineReplay: true,
    }));
    expect(state.removeFromQueue).toHaveBeenCalledWith("queue-fueling", "user-1");
    expect(result?.errors).toBe(0);
  });

  it("converte o comprovante de abastecimento atualizado antes do replay", async () => {
    state.actions = [queuedFueling("updateFueling")];

    const result = await syncOfflineQueue("user-1", () => false);

    expect(state.persistReceipt).toHaveBeenCalledWith(receipt, "user-1", expect.any(Function));
    expect(state.persistFuelingUpdate).toHaveBeenCalledWith(expect.objectContaining({
      userId: "user-1",
      tripId: "trip-1",
      fuelingId: "fueling-1",
      fueling: expect.objectContaining({ receiptUrl: "user-1/receipt.jpg" }),
      offlineReplay: true,
    }));
    expect(state.removeFromQueue).toHaveBeenCalledWith("queue-fueling", "user-1");
    expect(result?.errors).toBe(0);
  });

  it("converte comprovante na edição de despesa sem alterar a fila original", async () => {
    state.actions = [{ ...queuedExpense(), type: "updateExpense" }];
    const result = await syncOfflineQueue("user-1", () => false);
    expect(state.update).toHaveBeenCalledWith(expect.objectContaining({ receipt_url: "user-1/receipt.jpg" }));
    expect(state.actions[0].payload.receipt_url).toBe(receipt);
    expect(state.removeFromQueue).toHaveBeenCalledWith("queue-expense", "user-1");
    expect(result?.errors).toBe(0);
  });

  it("interrompe replay se a conta muda durante a persistência do comprovante", async () => {
    let cancelled = false;
    state.persistReceipt.mockImplementationOnce(async () => {
      cancelled = true;
      return "user-1/receipt.jpg";
    });
    await syncOfflineQueue("user-1", () => cancelled);
    expect(state.insert).not.toHaveBeenCalled();
    expect(state.removeFromQueue).not.toHaveBeenCalled();
  });

  it("preserva a operação na fila quando o upload do comprovante falha", async () => {
    state.persistReceipt.mockRejectedValueOnce(new Error("Storage indisponível"));

    const result = await syncOfflineQueue("user-1", () => false);

    expect(state.insert).not.toHaveBeenCalled();
    expect(state.persistFuelingAdd).not.toHaveBeenCalled();
    expect(state.removeFromQueue).not.toHaveBeenCalled();
    expect(result?.errors).toBe(1);
  });
});

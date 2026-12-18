import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.hoisted(() => vi.fn());

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: rpcMock },
}));

import {
  clearCompleteFreightOperationId,
  completeFreightViaRpc,
  getCompleteFreightOperationId,
  isRpcUnavailable,
  isUuid,
} from "@/lib/freightCompletionRpc";

const operationId = "123e4567-e89b-42d3-a456-426614174000";
const tripId = "123e4567-e89b-42d3-a456-426614174001";
const freightId = "123e4567-e89b-42d3-a456-426614174002";
const nextId = "123e4567-e89b-42d3-a456-426614174003";

describe("freightCompletionRpc (fatia 1 da #245)", () => {
  beforeEach(() => rpcMock.mockReset());

  it("chama a RPC transacional e devolve o trecho promovido", async () => {
    rpcMock.mockResolvedValue({
      data: { status: "applied", promoted_freight_id: nextId },
      error: null,
    });

    const result = await completeFreightViaRpc({
      operationId,
      tripId,
      freightId,
      promoteNext: true,
      promotionTargetId: nextId,
    });

    expect(rpcMock).toHaveBeenCalledWith("complete_and_promote_freight", {
      p_operation_id: operationId,
      p_trip_id: tripId,
      p_freight_id: freightId,
      p_promote_next: true,
      p_promotion_target_id: nextId,
    });
    expect(result.promotedFreightId).toBe(nextId);
  });

  it("replay com a mesma chave devolve o recibo sem promover outro", async () => {
    rpcMock.mockResolvedValue({
      data: { status: "applied", promoted_freight_id: null },
      error: null,
    });

    const first = await completeFreightViaRpc({
      operationId,
      tripId,
      freightId,
      promoteNext: false,
    });
    const replay = await completeFreightViaRpc({
      operationId,
      tripId,
      freightId,
      promoteNext: false,
    });

    expect(first.promotedFreightId).toBeNull();
    expect(replay).toEqual(first);
    expect(rpcMock).toHaveBeenCalledTimes(2);
    expect(rpcMock.mock.calls[0][1]).toEqual(rpcMock.mock.calls[1][1]);
  });

  it("conflito do servidor sobe como erro, sem sucesso falso", async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "active_freight_conflict" },
    });

    await expect(
      completeFreightViaRpc({
        operationId,
        tripId,
        freightId,
        promoteNext: true,
      }),
    ).rejects.toMatchObject({ message: "active_freight_conflict" });
  });

  it("resposta sem confirmação aplicada é erro", async () => {
    rpcMock.mockResolvedValue({ data: { status: "conflict" }, error: null });

    await expect(
      completeFreightViaRpc({
        operationId,
        tripId,
        freightId,
        promoteNext: true,
      }),
    ).rejects.toThrow("não foi confirmada");
  });

  it("só trata como indisponível a RPC ainda não aplicada", () => {
    expect(isRpcUnavailable({ code: "PGRST202", message: "not found" })).toBe(true);
    expect(isRpcUnavailable({ code: "42883", message: "undefined function" })).toBe(true);
    expect(
      isRpcUnavailable({ code: "P0001", message: "active_freight_conflict" }),
    ).toBe(false);
    expect(isRpcUnavailable(null)).toBe(false);
  });

  it("chave online é estável até confirmar e limpa depois", () => {
    localStorage.clear();
    const first = getCompleteFreightOperationId("user-1", tripId, freightId, true);
    const retry = getCompleteFreightOperationId("user-1", tripId, freightId, true);
    expect(isUuid(first)).toBe(true);
    expect(retry).toBe(first);

    clearCompleteFreightOperationId("user-1", tripId, freightId, true);
    const next = getCompleteFreightOperationId("user-1", tripId, freightId, true);
    expect(next).not.toBe(first);
  });

  it("valida UUID antes de chamar a RPC", () => {
    expect(isUuid(operationId)).toBe(true);
    expect(isUuid("trip-1")).toBe(false);
    expect(isUuid(null)).toBe(false);
  });
});

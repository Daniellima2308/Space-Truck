import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.hoisted(() => vi.fn());
const invokeMock = vi.hoisted(() => vi.fn());
const getSessionMock = vi.hoisted(() => vi.fn());

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: rpcMock,
    functions: { invoke: invokeMock },
    auth: { getSession: getSessionMock },
  },
}));

import {
  approveWaitlistBatch,
  cancelWaitlistBatch,
  createWaitlistBatch,
  fetchMyPlan,
  fetchWaitlistOverview,
  notifyReleasedBatches,
  redeemCommandFreeMonth,
} from "@/features/access/waitlistBatches";

describe("waitlistBatches", () => {
  beforeEach(() => {
    rpcMock.mockReset();
    invokeMock.mockReset();
    getSessionMock.mockReset();
    getSessionMock.mockResolvedValue({
      data: { session: { user: { id: "user-1" } } },
    });
  });

  it("lê a visão do admin com prévia mascarada da fila", async () => {
    rpcMock.mockResolvedValue({
      data: [
        {
          waitlisted_total: 42,
          approved_total: 10,
          draft_batch_id: null,
          draft_batch_number: null,
          draft_member_count: 0,
          last_released_batch_number: 1,
          last_released_at: "2026-12-18T12:00:00Z",
          pending_notifications: 2,
          failed_notifications: 1,
          preview: [
            {
              queue_position: 1,
              email_masked: "da***@exemplo.com",
              signup_origin: "instagram",
              signup_keyword: "bino",
              confirmed_referrals: 3,
            },
          ],
        },
      ],
      error: null,
    });

    const overview = await fetchWaitlistOverview(50);

    expect(rpcMock).toHaveBeenCalledWith("admin_waitlist_overview", {
      p_preview_size: 50,
    });
    expect(overview.waitlistedTotal).toBe(42);
    expect(overview.preview[0]).toEqual({
      queuePosition: 1,
      emailMasked: "da***@exemplo.com",
      signupOrigin: "instagram",
      signupKeyword: "bino",
      confirmedReferrals: 3,
    });
  });

  it("monta e aprova lote pelas RPCs do admin", async () => {
    rpcMock
      .mockResolvedValueOnce({
        data: [{ batch_id: "b1", batch_number: 2, member_count: 20 }],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [{ batch_id: "b1", batch_number: 2, released_count: 20 }],
        error: null,
      });

    await expect(createWaitlistBatch(20)).resolves.toEqual({
      batchId: "b1",
      batchNumber: 2,
      memberCount: 20,
    });
    await expect(approveWaitlistBatch("b1")).resolves.toEqual({
      batchId: "b1",
      batchNumber: 2,
      releasedCount: 20,
    });
    expect(rpcMock).toHaveBeenNthCalledWith(1, "admin_create_waitlist_batch", {
      p_size: 20,
    });
    expect(rpcMock).toHaveBeenNthCalledWith(2, "admin_approve_waitlist_batch", {
      p_batch_id: "b1",
    });
  });

  it("dispara avisos pela Edge Function e devolve o resultado honesto", async () => {
    invokeMock.mockResolvedValue({
      data: { sent: 0, failed: 3, pending: 0, configured: false, reason: "email_provider_not_configured" },
      error: null,
    });

    const result = await notifyReleasedBatches();

    expect(invokeMock).toHaveBeenCalledWith("notify-waitlist-batch", { body: {} });
    expect(result.configured).toBe(false);
    expect(result.sent).toBe(0);
  });

  it("lê plano e resgata o mês Command uma vez", async () => {
    rpcMock
      .mockResolvedValueOnce({
        data: [
          {
            plan: "base",
            plan_ends_at: null,
            free_month_earned: true,
            free_month_redeemed_at: null,
            can_redeem_free_month: true,
          },
        ],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [
          {
            plan: "command",
            starts_at: "2026-12-18T12:00:00Z",
            ends_at: "2027-01-18T12:00:00Z",
            already_redeemed: false,
          },
        ],
        error: null,
      });

    await expect(fetchMyPlan()).resolves.toMatchObject({
      plan: "base",
      freeMonthEarned: true,
      canRedeemFreeMonth: true,
    });
    await expect(redeemCommandFreeMonth()).resolves.toEqual({
      plan: "command",
      startsAt: "2026-12-18T12:00:00Z",
      endsAt: "2027-01-18T12:00:00Z",
      alreadyRedeemed: false,
    });
  });

  it("cancela rascunho pela RPC do admin", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    await cancelWaitlistBatch("b2");
    expect(rpcMock).toHaveBeenCalledWith("admin_cancel_waitlist_batch", {
      p_batch_id: "b2",
    });
  });

  it("propaga erro do banco sem fingir sucesso", async () => {
    rpcMock.mockResolvedValue({ data: null, error: new Error("Admin only") });
    await expect(fetchWaitlistOverview()).rejects.toThrow("Admin only");
  });
});

describe("fetchMyPlan dedupe por usuário", () => {
  beforeEach(() => {
    rpcMock.mockReset();
    getSessionMock.mockReset();
    getSessionMock.mockResolvedValue({
      data: { session: { user: { id: "user-1" } } },
    });
  });
  it("chamadas simultâneas do mesmo usuário compartilham uma RPC", async () => {
    rpcMock.mockResolvedValue({
      data: [{ plan: "command", plan_ends_at: null, free_month_earned: false, free_month_redeemed_at: null, can_redeem_free_month: false }],
      error: null,
    });
    const [a, b] = await Promise.all([fetchMyPlan(), fetchMyPlan()]);
    expect(a.plan).toBe("command");
    expect(b).toBe(a);
    expect(rpcMock).toHaveBeenCalledTimes(1);
  });

  it("usuário diferente não recebe o plano em voo do anterior", async () => {
    rpcMock
      .mockResolvedValueOnce({ data: [{ plan: "command", plan_ends_at: null, free_month_earned: false, free_month_redeemed_at: null, can_redeem_free_month: false }], error: null })
      .mockResolvedValueOnce({ data: [{ plan: "base", plan_ends_at: null, free_month_earned: false, free_month_redeemed_at: null, can_redeem_free_month: false }], error: null });
    const first = fetchMyPlan();
    getSessionMock.mockResolvedValue({ data: { session: { user: { id: "user-2" } } } });
    const second = fetchMyPlan();
    await expect(first).resolves.toMatchObject({ plan: "command" });
    await expect(second).resolves.toMatchObject({ plan: "base" });
    expect(rpcMock).toHaveBeenCalledTimes(2);
  });
});

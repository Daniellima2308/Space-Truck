import { supabase } from "@/integrations/supabase/client";

/**
 * Lotes da fila do acesso antecipado + resgate do mês Command
 * (Daniel, 17-18/12/2026): o Bino organiza a fila, o Daniel só
 * aprova o lote num cartão; aprovar libera o acesso e gera o aviso
 * por e-mail. Indicação 3 parceiros confirmados = 1 mês grátis no
 * plano Command, resgatável uma vez quando a pessoa entra, sem
 * cobrar nada. Toda regra mora no banco (RPCs); aqui é só leitura
 * tipada e chamada.
 */

// Cast estreito até regenerar os tipos do
// Supabase a partir do schema vivo (as RPCs de lote/resgate são novas).
type WaitlistRpcClient = {
  rpc(
    fn: string,
    args?: Record<string, unknown>,
  ): Promise<{ data: unknown; error: Error | null }>;
};
const rpcClient = supabase as unknown as WaitlistRpcClient;

export type WaitlistPreviewPerson = {
  queuePosition: number;
  emailMasked: string | null;
  signupOrigin: string | null;
  signupKeyword: string | null;
  confirmedReferrals: number;
};

export type WaitlistOverview = {
  waitlistedTotal: number;
  approvedTotal: number;
  draftBatchId: string | null;
  draftBatchNumber: number | null;
  draftMemberCount: number;
  lastReleasedBatchNumber: number | null;
  lastReleasedAt: string | null;
  pendingNotifications: number;
  failedNotifications: number;
  preview: WaitlistPreviewPerson[];
};

type OverviewRow = {
  waitlisted_total: number;
  approved_total: number;
  draft_batch_id: string | null;
  draft_batch_number: number | null;
  draft_member_count: number;
  last_released_batch_number: number | null;
  last_released_at: string | null;
  pending_notifications: number;
  failed_notifications: number;
  preview: Array<{
    queue_position: number;
    email_masked: string | null;
    signup_origin: string | null;
    signup_keyword: string | null;
    confirmed_referrals: number;
  }> | null;
};

export async function fetchWaitlistOverview(previewSize = 20): Promise<WaitlistOverview> {
  const { data, error } = await rpcClient.rpc("admin_waitlist_overview", {
    p_preview_size: previewSize,
  });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as OverviewRow;
  return {
    waitlistedTotal: Number(row.waitlisted_total ?? 0),
    approvedTotal: Number(row.approved_total ?? 0),
    draftBatchId: row.draft_batch_id,
    draftBatchNumber: row.draft_batch_number,
    draftMemberCount: Number(row.draft_member_count ?? 0),
    lastReleasedBatchNumber: row.last_released_batch_number,
    lastReleasedAt: row.last_released_at,
    pendingNotifications: Number(row.pending_notifications ?? 0),
    failedNotifications: Number(row.failed_notifications ?? 0),
    preview: (row.preview ?? []).map((person) => ({
      queuePosition: Number(person.queue_position),
      emailMasked: person.email_masked,
      signupOrigin: person.signup_origin,
      signupKeyword: person.signup_keyword,
      confirmedReferrals: Number(person.confirmed_referrals ?? 0),
    })),
  };
}

export async function createWaitlistBatch(size: number) {
  const { data, error } = await rpcClient.rpc("admin_create_waitlist_batch", {
    p_size: size,
  });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as {
    batch_id: string; batch_number: number; member_count: number;
  };
  return {
    batchId: row.batch_id,
    batchNumber: Number(row.batch_number),
    memberCount: Number(row.member_count),
  };
}

export async function approveWaitlistBatch(batchId: string) {
  const { data, error } = await rpcClient.rpc("admin_approve_waitlist_batch", {
    p_batch_id: batchId,
  });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as {
    batch_id: string; batch_number: number; member_count: number;
  };
  return {
    batchId: row.batch_id,
    batchNumber: Number(row.batch_number),
    releasedCount: Number(row.released_count),
  };
}

export async function cancelWaitlistBatch(batchId: string) {
  const { error } = await rpcClient.rpc("admin_cancel_waitlist_batch", {
    p_batch_id: batchId,
  });
  if (error) throw error;
}

export type BatchNotifyResult = {
  sent: number;
  failed: number;
  pending: number;
  configured: boolean;
  reason?: string;
};

/** Dispara os avisos por e-mail pendentes (Edge Function, só admin). */
export async function notifyReleasedBatches(): Promise<BatchNotifyResult> {
  const { data, error } = await supabase.functions.invoke("notify-waitlist-batch", {
    body: {},
  });
  if (error) throw error;
  return data as BatchNotifyResult;
}

export type MyPlan = {
  plan: "base" | "orbit" | "command";
  planEndsAt: string | null;
  freeMonthEarned: boolean;
  freeMonthRedeemedAt: string | null;
  canRedeemFreeMonth: boolean;
};

const myPlanInFlight = new Map<string, Promise<MyPlan>>();

export async function fetchMyPlan(): Promise<MyPlan> {
  const session = await supabase.auth?.getSession?.().catch(() => null);
  const userId = session?.data?.session?.user?.id;
  if (!userId) return loadMyPlan();
  let pending = myPlanInFlight.get(userId);
  if (!pending) {
    pending = loadMyPlan().finally(() => {
      if (myPlanInFlight.get(userId) === pending) {
        myPlanInFlight.delete(userId);
      }
    });
    myPlanInFlight.set(userId, pending);
  }
  return pending;
}

async function loadMyPlan(): Promise<MyPlan> {
  const { data, error } = await rpcClient.rpc("get_my_plan");
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as {
    plan: MyPlan["plan"]; plan_ends_at: string | null;
    free_month_earned: boolean; free_month_redeemed_at: string | null;
    can_redeem_free_month: boolean;
  };
  return {
    plan: row.plan,
    planEndsAt: row.plan_ends_at,
    freeMonthEarned: Boolean(row.free_month_earned),
    freeMonthRedeemedAt: row.free_month_redeemed_at,
    canRedeemFreeMonth: Boolean(row.can_redeem_free_month),
  };
}

export async function redeemCommandFreeMonth() {
  const { data, error } = await rpcClient.rpc("redeem_command_free_month");
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as {
    plan: string; starts_at: string; ends_at: string; already_redeemed: boolean;
  };
  return {
    plan: row.plan,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    alreadyRedeemed: Boolean(row.already_redeemed),
  };
}

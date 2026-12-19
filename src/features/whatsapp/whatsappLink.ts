import { supabase } from "@/integrations/supabase/client";

/** Número oficial dedicado do robô (Daniel, 19/12/2026). */
export const WHATSAPP_ROBOT_NUMBER = "5551980391396";
export const WHATSAPP_ROBOT_LABEL = "+55 51 98039-1396";

type RpcClient = {
  rpc(
    fn: string,
    args?: Record<string, unknown>,
  ): Promise<{ data: unknown; error: Error | null }>;
};
const rpcClient = supabase as unknown as RpcClient;

export type WhatsAppLinkStatus = {
  linked: boolean;
  phoneMasked: string | null;
  verifiedAt: string | null;
};

export type WhatsAppLinkCode = { code: string; expiresAt: string };

function firstRow(data: unknown): Record<string, unknown> {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") throw new Error("resposta vazia");
  return row as Record<string, unknown>;
}

export async function fetchWhatsAppLinkStatus(): Promise<WhatsAppLinkStatus> {
  const { data, error } = await rpcClient.rpc("get_my_whatsapp_link");
  if (error) throw error;
  const row = firstRow(data);
  return {
    linked: Boolean(row.linked),
    phoneMasked: typeof row.phone_masked === "string" ? row.phone_masked : null,
    verifiedAt: typeof row.verified_at === "string" ? row.verified_at : null,
  };
}

export async function createWhatsAppLinkCode(): Promise<WhatsAppLinkCode> {
  const { data, error } = await rpcClient.rpc("create_whatsapp_link_code");
  if (error) throw error;
  const row = firstRow(data);
  if (typeof row.code !== "string" || !/^\d{6}$/.test(row.code)) {
    throw new Error("código inválido");
  }
  return { code: row.code, expiresAt: String(row.expires_at ?? "") };
}

export async function revokeWhatsAppLink(): Promise<void> {
  const { error } = await rpcClient.rpc("revoke_whatsapp_link");
  if (error) throw error;
}

export function whatsappLinkUrl(code: string): string {
  return `https://wa.me/${WHATSAPP_ROBOT_NUMBER}?text=${encodeURIComponent(`VINCULAR ${code}`)}`;
}

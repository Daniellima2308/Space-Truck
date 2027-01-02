import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("migration da conversa canônica", () => {
  const sql = readFileSync(
    "supabase/migrations/20261222173000_bino_conversa_canonica.sql",
    "utf8",
  );

  it("cria as seis tabelas com RLS e leitura somente do dono", () => {
    for (const table of [
      "bino_conversations",
      "bino_messages",
      "bino_pending_actions",
      "bino_attachments",
      "bino_usage_events",
      "bino_usage_daily",
    ]) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
      expect(sql).toContain(
        `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`,
      );
      expect(sql).toContain(`ON public.${table} FOR SELECT TO authenticated`);
    }
    expect(
      sql.match(/USING \(\(select auth\.uid\(\)\) = user_id\)/g),
    ).toHaveLength(6);
    expect(sql).toContain("REVOKE ALL ON public.bino_conversations");
    expect(sql).not.toMatch(/GRANT (INSERT|UPDATE|DELETE)[^;]*authenticated/);
  });

  it("áudio bruto não é armazenado e anexo é só imagem de comprovante", () => {
    expect(sql).toContain("CHECK (kind IN ('receipt_image'))");
    expect(sql).not.toContain("'audio_file'");
    expect(sql).toContain("storage_path LIKE user_id::text || '/%'");
  });

  it("proposta tem idempotência, validade e uma pendente por conversa", () => {
    expect(sql).toContain("UNIQUE (user_id, idempotency_key)");
    expect(sql).toContain("bino_pending_actions_one_pending_idx");
    expect(sql).toContain("WHERE status = 'pending'");
  });

  it("funções de uso e expiração são somente do serviço", () => {
    for (const fn of [
      "bino_consume_ai_turn",
      "bino_record_usage",
      "bino_expire_stale",
      "bino_append_message",
      "bino_resolve_pending_action",
    ]) {
      expect(sql).toContain(`CREATE OR REPLACE FUNCTION public.${fn}`);
    }
    expect(
      sql.match(/GRANT EXECUTE ON FUNCTION public\.bino_[^;]*TO service_role/g),
    ).toHaveLength(5);
    expect(sql).not.toMatch(/GRANT EXECUTE[^;]*TO (anon|authenticated)/);
    expect(sql).toContain("whatsapp_free_messages");
    expect(sql).toContain("whatsapp_template_messages");
    expect(sql).toContain("bino_conversations_one_active_idx");
    expect(sql).toContain("ON CONFLICT ON CONSTRAINT bino_usage_daily_pkey");
    expect(sql).toContain("bino_usage_events_event_key_idx");
    expect(sql).toContain("allowed_mime_types");
    expect(sql).toContain("a.status = 'expired'");
    expect(sql).toContain("p_status <> 'expired' AND a.expires_at > now()");
    expect(sql).toContain("a.user_id = p_user_id");
  });
});

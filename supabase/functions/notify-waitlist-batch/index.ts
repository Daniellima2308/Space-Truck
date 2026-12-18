import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

/**
 * Aviso de lote da fila do acesso antecipado (Daniel, 18/12/2026).
 *
 * Quem chama: o painel de lotes, logado como admin. A função lê os
 * membros de lotes já liberados com aviso pendente/falho e envia o
 * e-mail "chegou tua vez" pelo provedor configurado (Resend).
 *
 * Honestidade operacional: sem RESEND_API_KEY + WAITLIST_EMAIL_FROM
 * nos secrets da função, nada é enviado e nada é marcado como
 * enviado — os avisos ficam nomeados como falhos por falta de
 * provedor, prontos pra reenviar quando o provedor existir.
 * WhatsApp: não existe canal de envio real no repo hoje (RodoZap não
 * está integrado); quando existir, entra aqui como segundo canal.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function batchEmailText(batchNumber: number): { subject: string; text: string } {
  return {
    subject: "Chegou tua vez no Space Truck 🚛",
    text: [
      "Fala, parceiro! Aqui é o Bino.",
      "",
      `Teu lote (${batchNumber}) da fila do acesso antecipado foi liberado: tua conta já pode entrar no Space Truck.`,
      "",
      "Entra aqui: https://spacetruckapp.com/login",
      "",
      "Se tu ganhou o mês grátis do plano Command indicando parceiros, ele te espera dentro do app pra resgatar, sem cobrar nada.",
      "",
      "Bora rodar. Qualquer dúvida, responde este e-mail ou chama no @spacetruck.app.",
    ].join("\n"),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !serviceKey || !anonKey) {
    return json({ error: "Function not configured" }, 500);
  }

  // Só admin aprovado dispara aviso.
  const authHeader = req.headers.get("Authorization") ?? "";
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) {
    return json({ error: "Unauthorized" }, 401);
  }
  const admin = createClient(supabaseUrl, serviceKey);
  const { data: profile } = await admin
    .from("profiles")
    .select("role, access_status")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profile?.role !== "admin" || profile?.access_status !== "approved") {
    return json({ error: "Admin only" }, 403);
  }

  const { data: candidates, error: membersError } = await admin
    .from("waitlist_batch_members")
    .select("user_id, notification_attempts, waitlist_batches!inner(batch_number, status)")
    .in("notification_status", ["pending", "failed", "sending"])
    .eq("waitlist_batches.status", "released")
    .limit(200);
  if (membersError) {
    return json({ error: membersError.message }, 500);
  }
  if (!candidates || candidates.length === 0) {
    return json({ sent: 0, failed: 0, pending: 0, configured: true });
  }

  // Reserva atômica por aviso: dois disparos simultâneos não enviam o
  // mesmo e-mail. Quem não consegue reservar, pula. Reserva velha
  // (execução morreu no meio) volta a ser disputável após 15 minutos.
  const staleBefore = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const members = [];
  for (const candidate of candidates) {
    const { data: claimed } = await admin
      .from("waitlist_batch_members")
      .update({
        notification_status: "sending",
        notification_claimed_at: new Date().toISOString(),
      })
      .eq("user_id", candidate.user_id)
      .or(
        `notification_status.in.(pending,failed),and(notification_status.eq.sending,notification_claimed_at.lt.${staleBefore})`,
      )
      .select("user_id");
    if (claimed && claimed.length > 0) {
      members.push(candidate);
    }
  }
  if (members.length === 0) {
    return json({ sent: 0, failed: 0, pending: 0, configured: true });
  }

  const resendKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("WAITLIST_EMAIL_FROM");
  if (!resendKey || !from) {
    // Sem provedor: nomeia a falha, não finge envio.
    for (const member of members) {
      await admin
        .from("waitlist_batch_members")
        .update({
          notification_status: "failed",
          notification_attempts: (member.notification_attempts ?? 0) + 1,
          notification_error: "email_provider_not_configured",
        })
        .eq("user_id", member.user_id);
    }
    return json({
      sent: 0,
      failed: members.length,
      pending: 0,
      configured: false,
      reason: "email_provider_not_configured",
    });
  }

  let sent = 0;
  let failed = 0;
  for (const member of members) {
    const batch = member.waitlist_batches as unknown as { batch_number: number };
    // Quem foi bloqueado/suspenso entre rascunho e aprovação não foi
    // liberado: não recebe e-mail dizendo que já pode entrar.
    const { data: memberProfile } = await admin
      .from("profiles")
      .select("access_status")
      .eq("user_id", member.user_id)
      .maybeSingle();
    if (memberProfile?.access_status !== "approved") {
      failed += 1;
      await admin
        .from("waitlist_batch_members")
        .update({
          notification_status: "failed",
          notification_attempts: (member.notification_attempts ?? 0) + 1,
          notification_error: "access_not_approved",
        })
        .eq("user_id", member.user_id);
      continue;
    }
    const { data: authUser } = await admin.auth.admin.getUserById(member.user_id);
    const email = authUser?.user?.email;
    let errorMessage: string | null = null;
    if (!email) {
      errorMessage = "user_without_email";
    } else {
      const { subject, text } = batchEmailText(batch.batch_number);
      try {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ from, to: [email], subject, text }),
        });
        if (!response.ok) {
          errorMessage = `resend_http_${response.status}`;
        }
      } catch {
        errorMessage = "resend_network_error";
      }
    }
    if (errorMessage) {
      failed += 1;
      await admin
        .from("waitlist_batch_members")
        .update({
          notification_status: "failed",
          notification_attempts: (member.notification_attempts ?? 0) + 1,
          notification_error: errorMessage,
        })
        .eq("user_id", member.user_id);
    } else {
      sent += 1;
      await admin
        .from("waitlist_batch_members")
        .update({
          notification_status: "sent",
          notification_attempts: (member.notification_attempts ?? 0) + 1,
          notified_at: new Date().toISOString(),
          notification_error: null,
        })
        .eq("user_id", member.user_id);
    }
  }

  return json({ sent, failed, pending: 0, configured: true });
});

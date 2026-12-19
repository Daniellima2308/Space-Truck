import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  DAILY_LIMIT_SUPPORT_PER_USER,
  enforceEdgeFunctionRateLimit,
  type RateLimitAuthClient,
} from "../_shared/rateLimit.ts";

/**
 * Atendimento do app (Daniel, 19/12/2026).
 *
 * Antes: gravava a dúvida/sugestão na tabela e devolvia um mailto
 * para o endereço morto do Copiloto, que a tela ignorava. Ninguém
 * era avisado: mensagem gravada e esquecida, com promessa de
 * resposta na tela.
 *
 * Agora: grava (conferindo o erro da gravação) e avisa Daniel por
 * e-mail pelo Resend, com a MESMA chave e o MESMO remetente do
 * aviso de lote (RESEND_API_KEY + WAITLIST_EMAIL_FROM, secrets já
 * existentes). O destino do aviso é o secret SUPPORT_NOTIFY_EMAIL
 * (Gmail do Daniel); sem ele, cai no endereço oficial publicado
 * contato@spacetruckapp.com. O reply_to é o e-mail do usuário,
 * pra responder direto da caixa de entrada.
 *
 * Honestidade operacional: se o provedor não estiver configurado
 * ou recusar, a mensagem continua gravada e a resposta nomeia
 * notified:false com o motivo, sem fingir aviso enviado.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function makeRateLimitClient(
  url: string,
  key: string,
  authHeader: string | null,
): RateLimitAuthClient {
  const client = createClient(url, key, {
    global: { headers: authHeader ? { Authorization: authHeader } : {} },
  });
  return {
    getUserId: async () => {
      const { data: { user } } = await client.auth.getUser();
      return user?.id ?? null;
    },
    rpc: async (fn, args) => {
      const { data, error } = await client.rpc(fn, args);
      return { data, error };
    },
  };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function supportEmailText(
  subjectType: string,
  userEmail: string | undefined,
  message: string,
): { subject: string; text: string } {
  return {
    subject: `[Space Truck - ${subjectType}] nova mensagem no atendimento`,
    text: [
      `Tipo: ${subjectType}`,
      `De: ${userEmail ?? "usuário sem e-mail"}`,
      "",
      "Mensagem:",
      message,
      "",
      "Responde este e-mail pra falar direto com o usuário.",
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

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return json({ error: "Missing auth" }, 401);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return json({ error: "Unauthorized" }, 401);
    }

    const { subject_type, message } = await req.json();
    const subjectType = typeof subject_type === "string" ? subject_type.trim() : "";
    const trimmed = typeof message === "string" ? message.trim() : "";
    if (!subjectType || !trimmed) {
      return json({ error: "Missing fields" }, 400);
    }
    if (subjectType.length > 60 || trimmed.length > 5000) {
      return json({ error: "Message too long" }, 400);
    }

    // Cada chamada vira e-mail: teto diário por usuário protege a caixa
    // do Daniel e a cota Resend compartilhada com o aviso de lote.
    const rateLimitResponse = await enforceEdgeFunctionRateLimit({
      request: req,
      functionName: "send-contact-email",
      supabaseUrl: Deno.env.get("SUPABASE_URL"),
      supabaseAnonKey: Deno.env.get("SUPABASE_ANON_KEY"),
      createClient: makeRateLimitClient,
      dailyLimit: DAILY_LIMIT_SUPPORT_PER_USER,
      buildExceededResponse: (message) =>
        json({ error: message, reasonCode: "rate_limit_exceeded" }, 429),
    });
    if (rateLimitResponse) return rateLimitResponse;

    // Grava primeiro e confere o erro: sem gravar, nada de sucesso.
    const { error: insertError } = subjectType === "Sugestão"
      ? await supabase.from("suggestions").insert({
        user_id: user.id,
        suggestion: `[${subjectType}] ${trimmed}`,
      })
      : await supabase.from("support_messages").insert({
        user_id: user.id,
        message: `[${subjectType}] ${trimmed}`,
      });
    if (insertError) {
      return json({ error: "Could not store message" }, 500);
    }

    // Avisa Daniel pelo Resend, mesma chave/remetente do aviso de lote.
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("WAITLIST_EMAIL_FROM")?.trim();
    const to = Deno.env.get("SUPPORT_NOTIFY_EMAIL")?.trim() ||
      "contato@spacetruckapp.com";
    if (!resendKey || !from) {
      return json({
        success: true,
        notified: false,
        reason: "email_provider_not_configured",
      });
    }

    const { subject, text } = supportEmailText(subjectType, user.email, trimmed);
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [to],
          reply_to: user.email,
          subject,
          text,
        }),
      });
      if (!response.ok) {
        return json({
          success: true,
          notified: false,
          reason: `resend_http_${response.status}`,
        });
      }
    } catch {
      return json({
        success: true,
        notified: false,
        reason: "resend_network_error",
      });
    }

    return json({ success: true, notified: true });
  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
});

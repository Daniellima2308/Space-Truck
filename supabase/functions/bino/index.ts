// Adaptador fino do aplicativo para o núcleo canônico do Bino
// (Passo 5.1). Aqui só mora transporte HTTP do app: CORS, método,
// leitura do JWT, parse do JSON e renderização da resposta. Toda a
// conversa, proposta, confirmação, telemetria e teto diário vivem
// em ../_shared/bino/core.ts, compartilhados com o WhatsApp.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import {
  decodeJwtSub,
  handleConfirmBatch as confirmBatchCore,
  handleConfirmLaunch as confirmLaunchCore,
  handleConfirmSkill as confirmSkillCore,
  handleUndoBatch as undoBatchCore,
  handleUndoLaunch as undoLaunchCore,
  handleUndoSkill as undoSkillCore,
  processBinoTurn,
  verifyBinoAppIdentity,
} from "../_shared/bino/core.ts";

// Compatibilidade dos testes e de importadores atuais: os símbolos
// públicos continuam saindo da função bino, mas a implementação é
// do núcleo compartilhado.
export * from "../_shared/bino/core.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export async function handleRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse(
      {
        ok: false,
        reason: "Método não permitido. O Bino só aceita POST.",
        reasonCode: "method_not_allowed",
      },
      405,
    );
  }

  // Auth: o gateway já verifica o JWT; aqui exigimos o header, lemos
  // o `sub` e conferimos a sessão antes de entregar a identidade
  // validada ao núcleo. O corpo nunca fornece user_id.
  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";
  if (!token) {
    return jsonResponse(
      {
        ok: false,
        reason: "Entra na sua conta pra falar comigo.",
        reasonCode: "nao_autenticado",
      },
      401,
    );
  }

  const userId = decodeJwtSub(token);
  if (!userId || !(await verifyBinoAppIdentity(token, userId))) {
    return jsonResponse(
      {
        ok: false,
        reason: "Sessão inválida. Entre de novo para usar o Bino.",
        reasonCode: "token_invalido",
      },
      401,
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse(
      {
        ok: false,
        reason: "Não consegui ler o que foi enviado para o Bino.",
        reasonCode: "invalid_json_body",
      },
      400,
    );
  }

  const result = await processBinoTurn({
    channel: "app",
    identity: { userId, source: "app_jwt", accessToken: token },
    eventKey: crypto.randomUUID(),
    body,
  });
  return jsonResponse(result.payload, result.status);
}

// Wrappers HTTP dos handlers legados usados pelos testes de
// contrato. O núcleo devolve resultado neutro; o adaptador do app
// renderiza Response com o mesmo payload e status de antes.

export async function handleConfirmLaunch(
  token: string,
  userId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const result = await confirmLaunchCore(token, userId, body, "app");
  return jsonResponse(result.payload, result.status);
}

export async function handleUndoLaunch(
  token: string,
  userId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const result = await undoLaunchCore(token, userId, body, "app");
  return jsonResponse(result.payload, result.status);
}

export async function handleConfirmBatch(
  token: string,
  userId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const result = await confirmBatchCore(token, userId, body, "app");
  return jsonResponse(result.payload, result.status);
}

export async function handleUndoBatch(
  token: string,
  userId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const result = await undoBatchCore(token, userId, body, "app");
  return jsonResponse(result.payload, result.status);
}

export async function handleConfirmSkill(
  token: string,
  userId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const result = await confirmSkillCore(token, userId, body, "app");
  return jsonResponse(result.payload, result.status);
}

export async function handleUndoSkill(
  token: string,
  userId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const result = await undoSkillCore(token, userId, body, "app");
  return jsonResponse(result.payload, result.status);
}

if (import.meta.main) {
  serve(handleRequest);
}

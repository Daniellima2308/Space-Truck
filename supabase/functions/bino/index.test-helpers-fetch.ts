// Helpers compartilhados dos testes do Bino (extraídos de index.test.ts
// na quebra por responsabilidade, quality/max-lines=350). Sem rede real:
// fetch e ambiente são simulados dentro de cada teste.
import {
  freightStatusForInsert,
  handleConfirmLaunch,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

// ---------------------------------------------------------------------------
// JWT (decodificação do `sub`)
// ---------------------------------------------------------------------------

export function base64url(value: string): string {
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ---------------------------------------------------------------------------
// Fallback Gemini → Groq (chamadas simuladas, sem rede e sem chave real)
// ---------------------------------------------------------------------------
// O fetch é trocado por uma simulação dentro de cada teste e restaurado no
// fim — nenhuma chamada sai do computador.

export interface CapturedCall {
  url: string;
  method: string;
  body: Record<string, unknown>;
  /** Corpo binário (upload de comprovante): tamanho, sem decodificar. */
  rawBodyBytes?: number;
}

export type FetchHandler = (call: CapturedCall) => Response | Error;

export const FALLBACK_ENV_KEYS = [
  "BINO_DAILY_LIMIT_CHAT",
  "BINO_WEB_SEARCH_ENABLED",
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "OPENROUTER_API_KEY",
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_ACCOUNT_ID",
  "BINO_PROVIDER_ORDER",
  "BINO_GEMINI_MODEL",
  "BINO_GROQ_MODEL",
  "BINO_OPENROUTER_MODEL",
  "BINO_OPENROUTER_MODEL_FALLBACK",
  "BINO_CLOUDFLARE_MODEL",
  "BINO_FABER_TTS_URL",
  "BINO_FABER_TTS_TOKEN",
  "BINO_QWEN_TTS_URL",
  "BINO_QWEN_TTS_TOKEN",
  "BINO_VOICE_COMMAND_USER_IDS",
  "BINO_VOICE_ORBIT_USER_IDS",
  "BINO_VOICE_FORCE_PLAN",
  "BINO_VOICE_FREE_DAILY_LIMIT",
  "BINO_VOICE_COMMAND_DAILY_LIMIT",
];

export function setFallbackEnv(values: Record<string, string>): () => void {
  const previous = new Map<string, string | undefined>();
  for (const key of FALLBACK_ENV_KEYS) {
    previous.set(key, Deno.env.get(key));
    Deno.env.delete(key);
  }
  for (const [key, value] of Object.entries(values)) {
    Deno.env.set(key, value);
  }
  return () => {
    for (const [key, value] of previous) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  };
}

export function stubFetch(handlers: Record<string, FetchHandler>): {
  calls: CapturedCall[];
  restore: () => void;
} {
  const originalFetch = globalThis.fetch;
  const calls: CapturedCall[] = [];
  globalThis.fetch = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    const url = typeof input === "string"
      ? input
      : input instanceof Request
        ? input.url
        : input.toString();
    const rawBody = init?.body;
    const body = typeof rawBody === "string" && rawBody
      ? JSON.parse(rawBody) as Record<string, unknown>
      : {};
    const call: CapturedCall = {
      url,
      method: init?.method ?? "GET",
      body,
      ...(rawBody instanceof Uint8Array
        ? { rawBodyBytes: rawBody.length }
        : {}),
    };
    calls.push(call);
    const key = Object.keys(handlers).find((part) => url.includes(part));
    if (!key) throw new Error(`fetch não esperado no teste: ${url}`);
    const result = handlers[key](call);
    if (result instanceof Error) throw result;
    return result;
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = originalFetch; } };
}

export function geminiOk(text: string): Response {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text }] } }],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

export function groqOk(text: string): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content: text } }] }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

// O OpenRouter devolve o mesmo formato de chat completions do Groq.
export function openRouterOk(text: string): Response {
  return groqOk(text);
}

// O Cloudflare Workers AI, no endpoint OpenAI-compatível, devolve o mesmo
// formato de chat completions do Groq/OpenRouter.
export function cloudflareOk(text: string): Response {
  return groqOk(text);
}

export function httpError(status: number): Response {
  return new Response(JSON.stringify({ error: { message: "erro" } }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const FALLBACK_KEYS = {
  GEMINI_API_KEY: "teste-gemini",
  GROQ_API_KEY: "teste-groq",
};

// ---------------------------------------------------------------------------
// Fallback Gemini → OpenRouter (reserva 1 desde 11/12/2026: o cadastro do
// Groq está bloqueado para o Daniel, então o OpenRouter virou a primeira
// reserva; o Groq fica como reserva 2, só com chave)
// ---------------------------------------------------------------------------

export const OPENROUTER_KEYS = {
  GEMINI_API_KEY: "teste-gemini",
  OPENROUTER_API_KEY: "teste-openrouter",
};

// ---------------------------------------------------------------------------
// Fallback Gemini → Groq → OpenRouter → Cloudflare (reserva 3 desde
// 11/12/2026, a pedido do Daniel: o Cloudflare Workers AI é grátis sem
// cartão, 10.000 Neurons por dia, e usa o mesmo gpt-oss-20b do Groq)
// ---------------------------------------------------------------------------

export const CLOUDFLARE_KEYS = {
  GEMINI_API_KEY: "teste-gemini",
  GROQ_API_KEY: "teste-groq",
  OPENROUTER_API_KEY: "teste-openrouter",
  CLOUDFLARE_API_TOKEN: "teste-cloudflare-token",
  CLOUDFLARE_ACCOUNT_ID: "conta-teste-cloudflare",
};

// ---------------------------------------------------------------------------
// Dados do usuário + lançamento com confirmação (parser, resumo, validação)
// ---------------------------------------------------------------------------

export const PROPOSAL_CTX = {
  tripId: "11111111-1111-4111-8111-111111111111",
  tripLabel: "Viagem aberta desde 14/12",
  today: "2026-12-15",
  idempotencyKey: "22222222-2222-4222-8222-222222222222",
};

// ---------------------------------------------------------------------------
// Revisores PR #312: handlers com PostgREST simulado (sem rede)
// ---------------------------------------------------------------------------

export function setSupabaseEnv(): () => void {
  const previous = new Map<string, string | undefined>();
  for (const key of ["SUPABASE_URL", "SUPABASE_ANON_KEY"]) {
    previous.set(key, Deno.env.get(key));
  }
  Deno.env.set("SUPABASE_URL", "https://exemplo.supabase.co");
  Deno.env.set("SUPABASE_ANON_KEY", "chave-de-teste");
  return () => {
    for (const [key, value] of previous) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  };
}

export function jsonOk(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

export async function confirmFreightWithExisting(
  existing: Array<{ status: string }>,
): Promise<Record<string, unknown>> {
  const restoreEnv = setSupabaseEnv();
  const { calls, restore } = stubFetch({
    "bino_action_log": () => jsonOk([]),
    // Checagem de confirmação repetida: ainda não existe registro.
    "freights?select=id": () => jsonOk([]),
    "trips?": () =>
      jsonOk([{ id: PROPOSAL_CTX.tripId, vehicle_id: null, status: "open" }]),
    // Gravação transacional: o status do trecho é calculado no
    // RPC sob o lock da viagem; aqui o stub devolve o outcome e
    // o teste confere a linha enviada (status placeholder).
    "rpc/bino_confirm_launch": () => jsonOk({ outcome: "inserted" }),
  });
  try {
    const response = await handleConfirmLaunch("token-de-teste", "usuario-1", {
      proposal: {
        kind: "frete",
        idempotencyKey: PROPOSAL_CTX.idempotencyKey,
        tripId: PROPOSAL_CTX.tripId,
        tripLabel: "Osório → São Paulo",
        value: 5000,
        origin: "Osório",
        destination: "São Paulo",
        date: "2026-12-15",
      },
    });
    assertEquals(response.status, 200);
    const rpc = calls.find((call) =>
      call.url.endsWith("/rest/v1/rpc/bino_confirm_launch")
    );
    assert(rpc !== undefined);
    assertEquals(rpc.body.p_table, "freights");
    const row = rpc.body.p_row as Record<string, unknown>;
    // A regra de status continua espelhada no helper testado
    // acima; quem grava é o RPC, com a mesma regra sob o lock.
    assertEquals(
      freightStatusForInsert(existing),
      existing.some((f) =>
        f.status === "in_progress" || f.status === "planned"
      )
        ? "planned"
        : "in_progress",
    );
    return row;
  } finally {
    restore();
    restoreEnv();
  }
}

// ---------------------------------------------------------------------------
// Foto — validação, prompt e análise no Gemini (chamadas simuladas)
// ---------------------------------------------------------------------------
// Amostras com assinatura real de cada formato (só o cabeçalho do
// arquivo): a validação confere os magic bytes, não só o mimeType.

export const JPEG_SAMPLE = "/9j/4AAQSkZJRgABAQAAAQABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

export const PNG_SAMPLE = "iVBORw0KGgoAAAANSUhEUgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

export const WEBP_SAMPLE = "UklGRiQAAABXRUJQVlA4IAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

export const GIF_SAMPLE = "R0lGODlhAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

// ---------------------------------------------------------------------------
// Foto — contrato de ponta a ponta no handler (fetch simulado)
// ---------------------------------------------------------------------------

export function binoChatRequest(userId: string, body: unknown): Request {
  const payload = base64url(
    JSON.stringify({ sub: userId, role: "authenticated" }),
  );
  return new Request("https://exemplo.supabase.co/functions/v1/bino", {
    method: "POST",
    headers: {
      Authorization: `Bearer cabecalho.${payload}.assinatura`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

export function semDadosHandlers(): Record<string, FetchHandler> {
  return {
    "trips?": () => jsonOk([]),
    "vehicles?": () => jsonOk([]),
  };
}

// ---------------------------------------------------------------------------
// Lançamento a partir da foto da notinha
// ---------------------------------------------------------------------------

export function comViagemHandlers(): Record<string, FetchHandler> {
  return {
    "trips?": () =>
      jsonOk([{
        id: "11111111-1111-4111-8111-111111111111",
        vehicle_id: null,
        status: "open",
        estimated_distance: 1000,
        created_at: "2026-12-14T10:00:00Z",
      }]),
    "vehicles?": () => jsonOk([]),
    "freights?": () => jsonOk([]),
    "expenses?": () => jsonOk([]),
    "fuelings?": () => jsonOk([]),
  };
}

export function geminiReceipt(receipt: unknown, reply = "Li seu comprovante.") {
  return geminiOk(JSON.stringify({ reply, receipt }));
}

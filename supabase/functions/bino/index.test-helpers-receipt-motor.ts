// Helpers compartilhados dos testes do Bino (extraídos de index.test.ts
// na quebra por responsabilidade, quality/max-lines=350). Sem rede real:
// fetch e ambiente são simulados dentro de cada teste.
import {
  KB_ARLA_ROW,
  geminiGroundingOk,
} from "./index.test-helpers-close-receipt.ts";
import {
  FALLBACK_KEYS,
  FetchHandler,
  binoChatRequest,
  geminiOk,
  httpError,
  jsonOk,
  semDadosHandlers,
  setFallbackEnv,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  CLOSE_CONVERSATION,
  CLOSE_KEY,
  CLOSE_USER,
  canonicalHandlers,
  setServiceEnv,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  handleRequest,
  resetRateLimits,
} from "./index.ts";

export async function motor1WebScenario(input: {
  text: string;
  enabled: boolean;
  reserveAllowed?: boolean;
  webStatus?: number;
  webNoSources?: boolean;
  pending?: boolean;
}) {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({
    ...FALLBACK_KEYS,
    ...(input.enabled ? { BINO_WEB_SEARCH_ENABLED: "true" } : {}),
  });
  const restoreSupabase = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const { calls, restore } = stubFetch({
    ...canonicalHandlers(CLOSE_USER, {
      ...(input.pending
        ? {
          "bino_pending_actions": () =>
            jsonOk({
              id: "99999999-9999-4999-8999-999999999999",
              user_id: CLOSE_USER,
              conversation_id: CLOSE_CONVERSATION,
              channel: "app",
              action_type: "montar_lancamento",
              status: "pending",
              idempotency_key: CLOSE_KEY,
              payload: {},
              attachment_id: null,
              expires_at: "2999-01-01T00:00:00.000Z",
              created_at: "2026-12-27T12:00:00.000Z",
            }),
          ...semDadosHandlers(),
          "profiles?": () => jsonOk([]),
        }
        : {}),
      "bino_kb_docs": () => jsonOk([KB_ARLA_ROW]),
      "rpc/bino_reserve_web_search": () =>
        jsonOk([{
          allowed: input.reserveAllowed ?? true,
          web_search_turns: 1,
          usage_date: "2026-12-28",
        }]),
      "rpc/bino_commit_web_search": () => jsonOk(true),
      "rpc/bino_release_web_search": () => jsonOk(true),
      "rpc/bino_record_usage": () =>
        jsonOk("00000000-0000-4000-8000-000000000010"),
      "generativelanguage.googleapis.com": (call) => {
        const tools = (call.body as { tools?: unknown }).tools;
        if (tools) {
          if (input.webNoSources) {
            return new Response(JSON.stringify({
              candidates: [{ content: { parts: [{ text: "sem fonte" }] } }],
              usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 40 },
            }), { status: 200, headers: { "Content-Type": "application/json" } });
          }
          return input.webStatus
            ? httpError(input.webStatus)
            : geminiGroundingOk(
              "Bloco 1: o valor vigente está na norma atual. Bloco 2: confira o enquadramento no auto. Bloco 3: confirme na fonte oficial antes de pagar.",
            );
        }
        return geminiOk(
          input.pending
            ? '{"reply":"Estou aqui com você nessa.","intent":{"kind":"conversa","launch":null,"launches":[],"simulation":null,"question":null}}'
            : "Bloco 1: confira o nível do Arla. Bloco 2: complete com produto certificado. Bloco 3: se a luz seguir acesa, procure oficina com scanner.",
        );
      },
    }),
  });
  try {
    const response = await handleRequest(binoChatRequest(CLOSE_USER, {
      role: "chat",
      text: input.text,
      history: [],
    }));
    const body = await response.json() as Record<string, unknown>;
    return { response, body, calls };
  } finally {
    restore();
    restoreService();
    restoreSupabase();
    restoreEnv();
  }
}

// ---------------------------------------------------------------------------
// PR 5.0: raiz do cancelamento (botão, texto natural e cartão antigo)
// ---------------------------------------------------------------------------

export function pendingAction50(
  actionType: string,
  payload: Record<string, unknown>,
  status = "pending",
) {
  return {
    id: "99999999-9999-4999-8999-999999999999",
    user_id: CLOSE_USER,
    conversation_id: CLOSE_CONVERSATION,
    channel: "app",
    action_type: actionType,
    status,
    idempotency_key: CLOSE_KEY,
    payload,
    attachment_id: null,
    expires_at: "2999-01-01T00:00:00.000Z",
    created_at: "2026-12-28T12:00:00.000Z",
  };
}

export async function chat50(
  message: string,
  pending: ReturnType<typeof pendingAction50> | null,
  history: Array<{ role: string; text: string }> = [],
  overrides: Record<string, FetchHandler> = {},
) {
  resetRateLimits();
  const restoreEnv = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const { calls, restore } = stubFetch(canonicalHandlers(CLOSE_USER, {
    "bino_pending_actions": (call) =>
      call.method === "POST"
        ? jsonOk(pendingAction50(
          String(call.body.action_type),
          call.body.payload as Record<string, unknown>,
        ))
        : jsonOk(pending),
    ...overrides,
  }));
  try {
    const response = await handleRequest(binoChatRequest(CLOSE_USER, {
      role: "chat",
      message,
      history,
    }));
    const body = await response.json() as Record<string, unknown>;
    return { response, body, calls };
  } finally {
    restore();
    restoreService();
    restoreEnv();
  }
}

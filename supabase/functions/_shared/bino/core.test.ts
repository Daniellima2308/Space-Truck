// Passo 5.1: contrato do núcleo canônico compartilhado.
// Rodar com: deno test --allow-env supabase/functions/_shared/bino/core.test.ts

import {
  assert,
  assertEquals,
  assertThrows,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  type BinoProposal,
  processBinoTurn,
  resetRateLimits,
  scopedServicePostgrest,
  stripStationLocation,
} from "./core.ts";

const USER = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-2222-4333-8444-555555555555";
const CONVERSATION = "77777777-7777-4777-8777-777777777777";

interface CapturedCall {
  url: string;
  method: string;
  headers: Headers;
  body: Record<string, unknown>;
}

function jsonOk(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function stubFetch(
  handlers: Record<string, (call: CapturedCall) => Response>,
): { calls: CapturedCall[]; restore: () => void } {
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
    const call: CapturedCall = {
      url,
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: typeof rawBody === "string" && rawBody
        ? JSON.parse(rawBody) as Record<string, unknown>
        : {},
    };
    calls.push(call);
    const key = Object.keys(handlers).find((part) => url.includes(part));
    if (!key) throw new Error(`fetch não esperado no teste: ${url}`);
    return handlers[key](call);
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = originalFetch; } };
}

function setEnv(values: Record<string, string | undefined>): () => void {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(values)) {
    previous.set(key, Deno.env.get(key));
    if (value === undefined) Deno.env.delete(key);
    else Deno.env.set(key, value);
  }
  return () => {
    for (const [key, value] of previous) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  };
}

Deno.test("núcleo 5.1: serviço sem escopo explícito do dono não sai para a rede", () => {
  assertThrows(
    () => scopedServicePostgrest("trips?select=id", USER),
    Error,
    "service_scope_required",
  );
  assertThrows(
    () =>
      scopedServicePostgrest(
        `trips?select=id&user_id=eq.${OTHER}`,
        USER,
      ),
    Error,
    "service_scope_required",
  );
  assertThrows(
    () =>
      scopedServicePostgrest("bino_action_log", USER, {
        method: "POST",
        body: { user_id: OTHER },
      }),
    Error,
    "service_scope_required",
  );
  assertThrows(
    () => scopedServicePostgrest("rpc/funcao_desconhecida", USER),
    Error,
    "service_rpc_not_allowed",
  );
  assertThrows(
    () =>
      scopedServicePostgrest(`expenses?user_id=eq.${USER}`, USER, {
        method: "POST",
        body: { user_id: OTHER },
      }),
    Error,
    "service_scope_required",
  );
  assertThrows(
    () =>
      scopedServicePostgrest(
        `expenses?user_id=eq.${USER}&or=(user_id.eq.${OTHER})`,
        USER,
      ),
    Error,
    "service_scope_required",
  );
  assertThrows(
    () =>
      scopedServicePostgrest(
        `expenses?select=user_id=eq.${USER}`,
        USER,
      ),
    Error,
    "service_scope_required",
  );
  assertThrows(
    () =>
      scopedServicePostgrest(`expenses?user_id=eq.${USER}`, USER, {
        method: "DELETE",
      }),
    Error,
    "service_scope_required",
  );
  assertThrows(
    () =>
      scopedServicePostgrest(
        `whatsapp_links?select=phone_e164&user_id=eq.${USER}`,
        USER,
      ),
    Error,
    "service_scope_required",
  );
  const rpc = scopedServicePostgrest("rpc/bino_confirm_launch", USER, {
    method: "POST",
    body: { p_user_id: OTHER, p_table: "expenses", p_row: {} },
  });
  assertEquals(rpc.path, "rpc/bino_service_confirm_launch");
  assertEquals(
    (rpc.body as Record<string, unknown>).p_user_id,
    USER,
    "corpo nunca sobrescreve o dono validado",
  );
});

Deno.test("núcleo 5.1: identidade cruzada entre canais é recusada", async () => {
  const body = { role: "chat", text: "cancela isso", history: [] };
  const whatsappComJwt = await processBinoTurn({
    channel: "whatsapp",
    identity: {
      userId: USER,
      source: "whatsapp_link",
      accessToken: "jwt-que-nao-deveria-existir",
    },
    eventKey: "wamid.teste",
    body,
  });
  assertEquals(whatsappComJwt.status, 401);
  assertEquals(whatsappComJwt.payload.reasonCode, "identidade_invalida");

  const appSemJwt = await processBinoTurn({
    channel: "app",
    identity: { userId: USER, source: "app_jwt" },
    eventKey: "evento-app",
    body,
  });
  assertEquals(appSemJwt.status, 401);

  const restoreEnv = setEnv({
    SUPABASE_URL: "https://exemplo.supabase.co",
    SUPABASE_ANON_KEY: "chave-publica-teste",
    SUPABASE_SERVICE_ROLE_KEY: "chave-servico-teste",
  });
  const { restore } = stubFetch({
    "rpc/bino_service_assert_whatsapp": () => jsonOk(true),
  });
  const whatsappModerador = await processBinoTurn({
    channel: "whatsapp",
    identity: { userId: USER, source: "whatsapp_link" },
    eventKey: "wamid.moderador",
    body: { role: "moderator", text: "oi", history: [] },
  });
  assertEquals(whatsappModerador.status, 400);
  assertEquals(whatsappModerador.payload.reasonCode, "acao_invalida");
  restore();
  restoreEnv();
});

Deno.test("núcleo 5.1: paridade app e WhatsApp direto sem JWT no fluxo determinístico", async () => {
  resetRateLimits();
  const restoreEnv = setEnv({
    SUPABASE_SERVICE_ROLE_KEY: "chave-servico-teste",
    SUPABASE_URL: "https://exemplo.supabase.co",
    SUPABASE_ANON_KEY: "chave-publica-teste",
  });
  const { calls, restore } = stubFetch({
    "rpc/bino_service_assert_whatsapp": () => jsonOk(true),
    "rpc/bino_expire_stale": () => jsonOk([]),
    "rpc/bino_append_message": () => jsonOk({ id: CONVERSATION }),
    "bino_conversations": () =>
      jsonOk({
        id: CONVERSATION,
        user_id: USER,
        origin_channel: "app",
        status: "active",
        created_at: "2026-12-28T12:00:00.000Z",
        updated_at: "2026-12-28T12:00:00.000Z",
        last_message_at: "2026-12-28T12:00:00.000Z",
      }),
    "bino_messages": () => jsonOk([]),
    "bino_pending_actions": () => jsonOk(null),
  });
  try {
    const body = { role: "chat", text: "cancela isso", history: [] };
    const app = await processBinoTurn({
      channel: "app",
      identity: {
        userId: USER,
        source: "app_jwt",
        accessToken: "token-app-teste",
      },
      eventKey: "evento-app-paridade",
      body,
    });
    const whatsapp = await processBinoTurn({
      channel: "whatsapp",
      identity: { userId: USER, source: "whatsapp_link" },
      eventKey: "wamid.paridade",
      body,
    });
    assertEquals(app.status, 200);
    assertEquals(whatsapp.status, app.status);
    assertEquals(whatsapp.payload, app.payload);
    assertEquals(
      calls.filter((call) =>
        call.url.includes("rpc/bino_service_assert_whatsapp")
      ).length,
      1,
      "WhatsApp confere vínculo+Command uma vez na porta",
    );
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("núcleo 5.1: WhatsApp técnico usa teto único e telemetria com canal e evento", async () => {
  resetRateLimits();
  const restoreEnv = setEnv({
    SUPABASE_URL: "https://exemplo.supabase.co",
    SUPABASE_ANON_KEY: "chave-publica-teste",
    SUPABASE_SERVICE_ROLE_KEY: "chave-servico-teste",
    GEMINI_API_KEY: "chave-gemini-teste",
    GROQ_API_KEY: undefined,
    OPENROUTER_API_KEY: undefined,
    CLOUDFLARE_API_TOKEN: undefined,
    CLOUDFLARE_ACCOUNT_ID: undefined,
    BINO_WEB_SEARCH_ENABLED: undefined,
  });
  const { calls, restore } = stubFetch({
    "rpc/bino_service_assert_whatsapp": () => jsonOk(true),
    "rpc/bino_consume_ai_turn": () =>
      jsonOk([{
        allowed: true,
        ai_turns: 1,
        audio_turns: 0,
        image_turns: 0,
        usage_date: "2026-12-28",
      }]),
    "rpc/bino_expire_stale": () => jsonOk([]),
    "rpc/bino_append_message": () => jsonOk({ id: CONVERSATION }),
    "rpc/bino_record_usage": () =>
      jsonOk("00000000-0000-4000-8000-000000000001"),
    "bino_conversations": () =>
      jsonOk({
        id: CONVERSATION,
        user_id: USER,
        origin_channel: "whatsapp",
        status: "active",
        created_at: "2026-12-28T12:00:00.000Z",
        updated_at: "2026-12-28T12:00:00.000Z",
        last_message_at: "2026-12-28T12:00:00.000Z",
      }),
    "bino_messages": () => jsonOk([]),
    "bino_pending_actions": () => jsonOk(null),
    "bino_kb_docs": () =>
      jsonOk([{
        slug: "arla-32",
        tema: "Arla 32 e luz no painel",
        body: "Luz do Arla acesa pede conferir nível e qualidade do produto.",
        tags: ["arla", "painel"],
        fonte: "Biblioteca técnica Space-Truck v1",
        versao: 1,
        vigencia_inicio: "2026-12-27",
        vigencia_fim: null,
      }]),
    "generativelanguage.googleapis.com": () =>
      jsonOk({
        candidates: [{
          content: {
            parts: [{
              text:
                "Confira o nível do Arla.\n\nComplete com produto certificado.\n\nSe a luz seguir acesa, procure oficina com scanner.",
            }],
          },
        }],
      }),
  });
  try {
    const result = await processBinoTurn({
      channel: "whatsapp",
      identity: { userId: USER, source: "whatsapp_link" },
      eventKey: "evt-tecnica-1",
      body: {
        role: "chat",
        text: "O que significa a luz do arla acesa no painel?",
        history: [],
      },
    });
    assertEquals(result.status, 200);
    assertEquals(result.payload.ok, true);
    const appends = calls.filter((call) =>
      call.url.includes("rpc/bino_append_message")
    );
    assert(appends.length >= 2);
    assert(appends.every((call) => call.body.p_channel === "whatsapp"));
    assert(appends.every((call) => call.body.p_user_id === USER));
    const usage = calls.find((call) =>
      call.url.includes("rpc/bino_record_usage")
    );
    assertEquals(usage?.body.p_channel, "whatsapp");
    assertEquals(usage?.body.p_user_id, USER);
    assertEquals(usage?.body.p_event_key, "wamid.tecnica-1:tecnica");
    assertEquals(usage?.body.p_route, "tecnica");
    const consume = calls.find((call) =>
      call.url.includes("rpc/bino_consume_ai_turn")
    );
    assertEquals(consume?.body.p_user_id, USER);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("núcleo 5.1: confirmar pelo WhatsApp chama só a entrada de serviço escopada", async () => {
  resetRateLimits();
  const restoreEnv = setEnv({
    SUPABASE_URL: "https://exemplo.supabase.co",
    SUPABASE_ANON_KEY: "chave-publica-teste",
    SUPABASE_SERVICE_ROLE_KEY: "chave-servico-teste",
  });
  const tripId = "22222222-2222-4222-8222-222222222222";
  const key = "66666666-6666-4666-8666-666666666666";
  const { calls, restore } = stubFetch({
    "rpc/bino_service_assert_whatsapp": () => jsonOk(true),
    "expenses?select=id": () => jsonOk([]),
    "bino_pending_actions": () => jsonOk(null),
    "trips?select=id,vehicle_id,status": () =>
      jsonOk([{ id: tripId, vehicle_id: null, status: "open" }]),
    "rpc/bino_service_confirm_launch": () => jsonOk({ outcome: "inserted" }),
    "rpc/bino_resolve_pending_action": () => jsonOk(null),
    "bino_action_log": () => jsonOk([]),
  });
  try {
    const result = await processBinoTurn({
      channel: "whatsapp",
      identity: { userId: USER, source: "whatsapp_link" },
      eventKey: "wamid.confirmar-1",
      body: {
        action: "confirmar_lancamento",
        proposal: {
          kind: "despesa",
          idempotencyKey: key,
          version: 1,
          tripId,
          tripLabel: "Viagem",
          value: 45,
          category: "alimentacao",
          description: "Almoço",
          date: "2026-12-28",
        },
      },
    });
    assertEquals(result.status, 200);
    assertEquals(result.payload.ok, true);
    const confirm = calls.find((call) =>
      call.url.includes("rpc/bino_service_confirm_launch")
    );
    assert(confirm);
    assertEquals(confirm.body.p_user_id, USER);
    assertEquals(
      (confirm.body.p_row as Record<string, unknown>).user_id,
      USER,
    );
    assertEquals(
      confirm.headers.get("authorization"),
      "Bearer chave-servico-teste",
    );
    assert(
      calls.every((call) =>
        !call.url.includes("rpc/bino_confirm_launch") ||
        call.url.includes("rpc/bino_service_confirm_launch")
      ),
    );
    const scopedReads = calls.filter((call) =>
      call.url.includes("/rest/v1/expenses?") ||
      call.url.includes("/rest/v1/trips?")
    );
    assert(
      scopedReads.every((call) =>
        call.url.includes(`user_id=eq.${USER}`)
      ),
    );
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("núcleo 5.1: GPS sai da proposta WhatsApp e CNPJ fica", () => {
  const input: BinoProposal = {
    kind: "abastecimento",
    idempotencyKey: "66666666-6666-4666-8666-666666666666",
    tripId: "22222222-2222-4222-8222-222222222222",
    tripLabel: "Viagem",
    value: 500,
    date: "2026-12-28",
    stationCnpj: "11222333000181",
    cnpjSource: "manual",
    explicitNow: true,
    stationLocation: {
      latitude: -29.9006,
      longitude: -50.2221,
      heading: null,
      speedMps: null,
      accuracyMeters: 12,
      capturedAt: "2026-12-28T12:00:00.000Z",
    },
  };
  const proposal = stripStationLocation(input);
  assertEquals(proposal.stationLocation, undefined);
  assertEquals(proposal.explicitNow, undefined);
  assertEquals(proposal.locationVeto, true);
  assertEquals(proposal.stationCnpj, "11222333000181");
});


Deno.test("núcleo 5.1: desfazer pelo WhatsApp usa RPC de serviço, nunca DELETE direto", async () => {
  resetRateLimits();
  const restoreEnv = setEnv({
    SUPABASE_URL: "https://exemplo.supabase.co",
    SUPABASE_ANON_KEY: "chave-publica-teste",
    SUPABASE_SERVICE_ROLE_KEY: "chave-servico-teste",
  });
  const recordId = "88888888-8888-4888-8888-888888888888";
  const { calls, restore } = stubFetch({
    "rpc/bino_service_assert_whatsapp": () => jsonOk(true),
    "rpc/bino_service_undo_launch": () => jsonOk({ removed: true }),
    "bino_attachments": () => jsonOk([]),
    "bino_action_log": () => jsonOk([]),
  });
  try {
    const result = await processBinoTurn({
      channel: "whatsapp",
      identity: { userId: USER, source: "whatsapp_link" },
      eventKey: "evt-desfazer-1",
      body: {
        action: "desfazer_lancamento",
        record: { table: "expenses", id: recordId },
      },
    });
    assertEquals(result.status, 200);
    assertEquals(result.payload.ok, true);
    const undo = calls.find((call) =>
      call.url.includes("rpc/bino_service_undo_launch")
    );
    assert(undo);
    assertEquals(undo.body.p_user_id, USER);
    assertEquals(undo.body.p_table, "expenses");
    assertEquals(undo.body.p_id, recordId);
    assert(calls.every((call) => call.method !== "DELETE"));
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("núcleo 5.1: áudio WhatsApp rejeitado não gera voz do aplicativo", async () => {
  resetRateLimits();
  const restoreEnv = setEnv({
    SUPABASE_URL: "https://exemplo.supabase.co",
    SUPABASE_ANON_KEY: "chave-publica-teste",
    SUPABASE_SERVICE_ROLE_KEY: "chave-servico-teste",
    GEMINI_API_KEY: "chave-gemini-teste",
    GROQ_API_KEY: undefined,
    OPENROUTER_API_KEY: undefined,
    CLOUDFLARE_API_TOKEN: undefined,
    CLOUDFLARE_ACCOUNT_ID: undefined,
  });
  const { calls, restore } = stubFetch({
    "rpc/bino_service_assert_whatsapp": () => jsonOk(true),
    "rpc/bino_consume_ai_turn": () =>
      jsonOk([{
        allowed: true,
        ai_turns: 1,
        audio_turns: 1,
        image_turns: 0,
        usage_date: "2026-12-28",
      }]),
    "rpc/bino_expire_stale": () => jsonOk([]),
    "rpc/bino_append_message": () => jsonOk({ id: CONVERSATION }),
    "rpc/bino_record_usage": () =>
      jsonOk("00000000-0000-4000-8000-000000000002"),
    "bino_conversations": () =>
      jsonOk({
        id: CONVERSATION,
        user_id: USER,
        origin_channel: "whatsapp",
        status: "active",
        created_at: "2026-12-28T12:00:00.000Z",
        updated_at: "2026-12-28T12:00:00.000Z",
        last_message_at: "2026-12-28T12:00:00.000Z",
      }),
    "bino_messages": () => jsonOk([]),
    "bino_pending_actions": () => jsonOk(null),
    "generativelanguage.googleapis.com": () =>
      jsonOk({
        candidates: [{
          content: {
            parts: [{ text: "Ganhe dinheiro fácil com pix dobrado" }],
          },
        }],
      }),
  });
  try {
    const result = await processBinoTurn({
      channel: "whatsapp",
      identity: { userId: USER, source: "whatsapp_link" },
      eventKey: "wamid.audio-reject",
      body: {
        role: "chat",
        audio: { data: "AAAA", mimeType: "audio/webm" },
        history: [],
      },
    });
    assertEquals(result.status, 200);
    assertEquals(result.payload.decision, "reject");
    assertEquals(result.payload.voiceAudio, undefined);
    assertEquals(result.payload.voiceFallback, undefined);
    assertEquals(
      calls.filter((call) =>
        new URL(call.url).hostname === "generativelanguage.googleapis.com"
      ).length,
      1,
      "só transcrição; nenhuma síntese de voz do aplicativo",
    );
  } finally {
    restore();
    restoreEnv();
  }
});


Deno.test("núcleo 5.1: assert WhatsApp recusando não lê, grava nem chama IA", async () => {
  resetRateLimits();
  const restoreEnv = setEnv({
    SUPABASE_URL: "https://exemplo.supabase.co",
    SUPABASE_ANON_KEY: "chave-publica-teste",
    SUPABASE_SERVICE_ROLE_KEY: "chave-servico-teste",
  });
  const { calls, restore } = stubFetch({
    "rpc/bino_service_assert_whatsapp": () =>
      new Response(JSON.stringify({ message: "whatsapp_link_command_required" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      }),
  });
  try {
    const result = await processBinoTurn({
      channel: "whatsapp",
      identity: { userId: USER, source: "whatsapp_link" },
      eventKey: "wamid.sem-command",
      body: { role: "chat", text: "oi", history: [] },
    });
    assertEquals(result.status, 401);
    assertEquals(result.payload.reasonCode, "identidade_invalida");
    assertEquals(calls.length, 1);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("núcleo 5.1: eventKey respeita limites da telemetria com sufixos", async () => {
  const body = { role: "chat", text: "cancela isso", history: [] };
  for (const eventKey of ["curta12", "x".repeat(189)]) {
    const result = await processBinoTurn({
      channel: "app",
      identity: {
        userId: USER,
        source: "app_jwt",
        accessToken: "token-app-teste",
      },
      eventKey,
      body,
    });
    assertEquals(result.status, 401);
    assertEquals(result.payload.reasonCode, "identidade_invalida");
  }
});

// Testes do Bino — identidade posto (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  cleanStationLocation,
  hasExplicitFuelingNow,
  hasStationLocationVeto,
} from "../_shared/bino/stationIdentity.ts";
import {
  FALLBACK_KEYS,
  binoChatRequest,
  geminiOk,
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
  attachStationIdentityToProposals,
  handleRequest,
  materializePreservedLaunch,
  preservedFromProposals,
  resetRateLimits,
  todaySaoPaulo,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("posto: preservado atravessa a abertura sem perder o metadado", () => {
  const capture = {
    latitude: -29.9006,
    longitude: -50.2221,
    heading: null,
    speedMps: null,
    accuracyMeters: 12,
    capturedAt: new Date().toISOString(),
  };
  const [withCapture] = attachStationIdentityToProposals(
    [{
      kind: "abastecimento",
      idempotencyKey: "22222222-2222-4222-8222-222222222222",
      tripId: "11111111-1111-4111-8111-111111111111",
      tripLabel: "Viagem",
      value: 500,
      liters: 80,
      fullTank: true,
      kmCurrent: 100000,
      date: todaySaoPaulo(),
      stationCnpj: "11222333000181",
      cnpjSource: "receipt_image",
    }],
    capture,
    { explicitNow: true },
  );
  assertEquals(withCapture.stationLocation, capture);
  const preserved = preservedFromProposals([withCapture]);
  assert(preserved !== null);
  const materialized = materializePreservedLaunch(
    preserved as NonNullable<typeof preserved>,
    "11111111-1111-4111-8111-111111111111",
    "Viagem nova",
  );
  assertEquals(materialized.proposal?.stationCnpj, "11222333000181");
  assertEquals(materialized.proposal?.stationLocation, capture);
});

Deno.test("posto: lote com dois abastecimentos não divide a coordenada", () => {
  const capture = {
    latitude: -29.9006,
    longitude: -50.2221,
    heading: null,
    speedMps: null,
    accuracyMeters: 12,
    capturedAt: new Date().toISOString(),
  };
  const base = {
    kind: "abastecimento" as const,
    tripId: "11111111-1111-4111-8111-111111111111",
    tripLabel: "Viagem",
    value: 500,
    liters: 80,
    fullTank: true,
    kmCurrent: 100000,
    date: todaySaoPaulo(),
  };
  const items = attachStationIdentityToProposals(
    [
      { ...base, idempotencyKey: "22222222-2222-4222-8222-222222222222" },
      { ...base, idempotencyKey: "33333333-3333-4333-8333-333333333333" },
    ],
    capture,
    { explicitNow: true },
  );
  assert(items.every((item) => item.stationLocation === undefined));
});

Deno.test("posto: frase natural recém-concluída libera explicit_now", () => {
  assertEquals(hasExplicitFuelingNow("acabei de abastecer agora aqui"), true);
  assertEquals(hasExplicitFuelingNow("acabei de abastecer"), true);
  assertEquals(hasExplicitFuelingNow("enchi o tanque agora"), true);
  assertEquals(hasExplicitFuelingNow("botei diesel agora"), true);
});

Deno.test("posto: vetos absolutos derrubam explicit_now", () => {
  assertEquals(
    hasExplicitFuelingNow("acabei de abastecer agora, mas foi ontem"),
    false,
  );
  assertEquals(
    hasExplicitFuelingNow("acabei de abastecer aqui semana passada"),
    false,
  );
  assertEquals(hasExplicitFuelingNow("não abasteci agora"), false);
  assertEquals(hasExplicitFuelingNow("não foi agora"), false);
  assertEquals(hasExplicitFuelingNow("não tô mais no posto"), false);
  assertEquals(hasExplicitFuelingNow("vou abastecer agora"), false);
  assertEquals(hasExplicitFuelingNow("tô indo abastecer aqui na frente"), false);
  assertEquals(hasExplicitFuelingNow("não botei diesel agora"), false);
  assertEquals(hasExplicitFuelingNow("não coloquei gasolina aqui"), false);
  assertEquals(hasExplicitFuelingNow("não pus etanol agora"), false);
});

Deno.test("posto: veto derruba também a janela do comprovante", () => {
  const now = new Date();
  const capture = {
    latitude: -29.9006,
    longitude: -50.2221,
    heading: null,
    speedMps: null,
    accuracyMeters: 12,
    capturedAt: now.toISOString(),
  };
  assertEquals(hasStationLocationVeto("lança essa nota, não foi agora"), true);
  assertEquals(
    cleanStationLocation(capture, {
      launchDate: todaySaoPaulo(),
      today: todaySaoPaulo(),
      now,
      receiptIssuedAt: now.toISOString(),
      locationVeto: true,
    }),
    null,
  );
  const [proposal] = attachStationIdentityToProposals(
    [{
      kind: "abastecimento",
      idempotencyKey: "22222222-2222-4222-8222-222222222222",
      tripId: "11111111-1111-4111-8111-111111111111",
      tripLabel: "Viagem",
      value: 500,
      liters: 80,
      fullTank: true,
      date: todaySaoPaulo(),
      receiptIssuedAt: now.toISOString(),
    }],
    capture,
    { locationVeto: true },
  );
  assertEquals(proposal.stationLocation, undefined);
  assertEquals(proposal.locationVeto, true);
});

// ---------------------------------------------------------------------------
// Motor 1 PR 4.1: porteiro, rota técnica e biblioteca
// ---------------------------------------------------------------------------

Deno.test("motor1: dúvida técnica responde pela biblioteca, sem contexto financeiro, com telemetria de rota", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv(FALLBACK_KEYS);
  const restoreSupabase = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const { calls, restore } = stubFetch({
    ...canonicalHandlers(CLOSE_USER, {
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
      "rpc/bino_record_usage": () => jsonOk("00000000-0000-4000-8000-000000000001"),
      "generativelanguage.googleapis.com": () =>
        geminiOk(
          "Bloco 1: confira o nível do Arla. Bloco 2: complete com produto certificado. Bloco 3: se a luz seguir acesa, procure oficina com scanner.",
        ),
    }),
  });
  try {
    const response = await handleRequest(binoChatRequest(CLOSE_USER, {
      role: "chat",
      text: "O que significa a luz do arla acesa no painel?",
      history: [],
    }));
    assertEquals(response.status, 200);
    const body = await response.json() as Record<string, unknown>;
    assertEquals(body.ok, true);
    assert(String(body.reply).includes("Bloco 1"));
    assertEquals(body.proposal, undefined);
    // Prompt técnico sem contexto financeiro e com a ficha.
    const geminiCall = calls.find((call) =>
      new URL(call.url).hostname === "generativelanguage.googleapis.com"
    );
    const promptText = JSON.stringify(geminiCall?.body ?? {});
    assert(promptText.includes("arla-32"));
    assert(!promptText.includes("viagem aberta"));
    assert(!promptText.includes("montar_lancamento"));
    // Telemetria com rota técnica e slug, no teto persistente.
    const usage = calls.find((call) =>
      call.url.includes("rpc/bino_record_usage")
    );
    assertEquals(usage?.body.p_route, "tecnica");
    assertEquals(usage?.body.p_kb_slugs, ["arla-32"]);
    assert(
      calls.some((call) => call.url.includes("rpc/bino_consume_ai_turn")),
    );
  } finally {
    restore();
    restoreService();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("motor1: proposta pendente veta a rota técnica mesmo com pergunta técnica", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv(FALLBACK_KEYS);
  const restoreSupabase = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const { calls, restore } = stubFetch({
    ...canonicalHandlers(CLOSE_USER, {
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
      "bino_kb_docs": () => jsonOk([]),
      ...semDadosHandlers(),
      "profiles?": () => jsonOk([]),
      "rpc/bino_record_usage": () => jsonOk("00000000-0000-4000-8000-000000000002"),
      "generativelanguage.googleapis.com": () =>
        geminiOk(
          '{"reply":"Estou aqui com você nessa.","intent":{"kind":"conversa","launch":null,"launches":[],"simulation":null,"question":null}}',
        ),
    }),
  });
  try {
    const response = await handleRequest(binoChatRequest(CLOSE_USER, {
      role: "chat",
      text: "O que significa a luz do arla acesa no painel?",
      history: [],
    }));
    assertEquals(response.status, 200);
    // Biblioteca nem é consultada: o turno ficou no financeiro.
    assertEquals(
      calls.filter((call) => call.url.includes("bino_kb_docs")).length,
      0,
    );
    const usage = calls.find((call) =>
      call.url.includes("rpc/bino_record_usage")
    );
    assertEquals(usage?.body.p_route, "financeira");
  } finally {
    restore();
    restoreService();
    restoreSupabase();
    restoreEnv();
  }
});

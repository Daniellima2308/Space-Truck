// Testes do Bino — foto validacao (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  JPEG_SAMPLE,
  PNG_SAMPLE,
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
  analyzeImage,
  checkRateLimit,
  handleRequest,
  resetRateLimits,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("foto: 401/403/404, chave inválida e modelo sem visão são configuração definitiva", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  try {
    for (const status of [401, 403, 404]) {
      const stub = stubFetch({
        "generativelanguage.googleapis.com": () => httpError(status),
      });
      const result = await analyzeImage({
        data: JPEG_SAMPLE,
        mimeType: "image/jpeg",
      });
      stub.restore();
      assertEquals(result.ok, false);
      assertEquals(result.reasonCode, "imagem_configuracao");
      assertEquals(result.status, 502);
      assertEquals(result.definitive, true);
    }

    for (const corpo of [
      {
        error: {
          code: 400,
          message: "API key not valid",
          details: [{ reason: "API_KEY_INVALID" }],
        },
      },
      {
        error: {
          code: 400,
          message: "Image input modality is not enabled for this model.",
          status: "INVALID_ARGUMENT",
        },
      },
    ]) {
      const stub = stubFetch({
        "generativelanguage.googleapis.com": () =>
          new Response(JSON.stringify(corpo), {
            status: 400,
            headers: { "Content-Type": "application/json" },
          }),
      });
      const result = await analyzeImage({
        data: JPEG_SAMPLE,
        mimeType: "image/jpeg",
      });
      stub.restore();
      assertEquals(result.ok, false);
      assertEquals(result.reasonCode, "imagem_configuracao");
      assertEquals(result.definitive, true);
    }

    // MIME não suportado no inline_data continua foto inválida,
    // não configuração.
    const stub = stubFetch({
      "generativelanguage.googleapis.com": () =>
        new Response(
          JSON.stringify({
            error: {
              code: 400,
              message: "Unsupported MIME type in inline_data part.",
              status: "INVALID_ARGUMENT",
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    });
    const result = await analyzeImage({
      data: JPEG_SAMPLE,
      mimeType: "image/jpeg",
    });
    stub.restore();
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "imagem_invalida");
    assertEquals(result.definitive, undefined);
  } finally {
    restoreEnv();
  }
});

Deno.test("foto: resposta vazia, malformada ou cortada vira imagem_indisponivel, não 500", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  try {
    const respostas = [
      () => new Response("não é json", { status: 200 }),
      () => geminiOk(""),
      () =>
        new Response(
          JSON.stringify({ candidates: [{ content: { parts: [null] } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      // Análise cortada pelo teto de tokens não é entregue pela metade.
      () =>
        new Response(
          JSON.stringify({
            candidates: [{
              content: { parts: [{ text: "É a luz do óleo, pode seguir mas" }] },
              finishReason: "MAX_TOKENS",
            }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    ];
    for (const resposta of respostas) {
      const { restore } = stubFetch({
        "generativelanguage.googleapis.com": resposta,
      });
      const result = await analyzeImage({
        data: JPEG_SAMPLE,
        mimeType: "image/jpeg",
      });
      restore();
      assertEquals(result.ok, false);
      assertEquals(result.reasonCode, "imagem_indisponivel");
      assertEquals(result.status, 503);
    }
  } finally {
    restoreEnv();
  }
});

Deno.test("foto handler: resposta no formato do chat, sem ecoar imagem, legenda e resposta sanitizadas", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const restoreSupabase = setSupabaseEnv();
  const { calls, restore } = stubFetch({
    ...semDadosHandlers(),
    "generativelanguage.googleapis.com": () =>
      geminiOk(
        "Vi a nota de R$ 300,00 e a placa ABC1D23 no canto. " +
          "Confere o valor antes de assinar. Se precisar de mim, eu tô aqui.",
      ),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-foto-1", {
      role: "chat",
      message: "Meu CPF é 123.456.789-09, essa nota tá certa?",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
      history: [{ role: "user", text: "Tô carregando agora" }],
    }));
    assertEquals(response.status, 200);
    const raw = await response.text();
    // A imagem nunca volta na resposta, nem o CPF da legenda.
    assert(!raw.includes(JPEG_SAMPLE));
    assert(!raw.includes("123.456.789-09"));
    const body = JSON.parse(raw) as Record<string, unknown>;
    assertEquals(body.ok, true);
    assertEquals(body.decision, "allow");
    assertEquals(body.role, "chat");
    assertEquals(body.provider, "gemini");
    assertEquals(typeof body.model, "string");
    assertEquals(body.image, undefined);
    assertEquals(body.transcript, undefined);
    // Valor lido na foto não vira proposta: lançamento só da legenda.
    assertEquals(body.proposal, undefined);
    const reply = body.reply as string;
    assert(reply.includes("R$ 300,00"));
    assert(reply.includes("[placa removida]"));
    assert(!reply.includes("ABC1D23"));
    assert(!reply.includes("tô aqui"));
    // A legenda chegou ao Gemini já sanitizada.
    const geminiCall = calls.find((call) =>
      new URL(call.url).hostname === "generativelanguage.googleapis.com"
    );
    assert(geminiCall !== undefined);
    const promptText = JSON.stringify(geminiCall.body);
    assert(promptText.includes("[CPF removido]"));
    assert(!promptText.includes("123.456.789-09"));
    // Limite diário cobrado uma vez só pela foto.
    const depois = checkRateLimit("usuario-foto-1", "chat", { chatLimit: 30 });
    assertEquals(depois.used, 2);
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("foto handler: legenda de lançamento gera proposta e dados reais entram no prompt", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const restoreSupabase = setSupabaseEnv();
  const tripId = "11111111-1111-4111-8111-111111111111";
  const { calls, restore } = stubFetch({
    "trips?": () =>
      jsonOk([{
        id: tripId,
        vehicle_id: null,
        status: "open",
        estimated_distance: 1000,
        created_at: "2026-12-14T10:00:00Z",
      }]),
    "vehicles?": () => jsonOk([]),
    "freights?": () => jsonOk([]),
    "expenses?": () => jsonOk([]),
    "fuelings?": () => jsonOk([]),
    "generativelanguage.googleapis.com": () =>
      geminiOk("Vi o recibo. Confere o cartão e confirma pra eu lançar."),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-foto-2", {
      role: "chat",
      message: "lança 85 de almoço",
      image: { data: PNG_SAMPLE, mimeType: "image/png" },
    }));
    assertEquals(response.status, 200);
    const body = await response.json() as {
      ok: boolean;
      proposal?: { kind: string; value: number; category?: string };
    };
    assertEquals(body.ok, true);
    assertEquals(body.proposal?.kind, "despesa");
    assertEquals(body.proposal?.value, 85);
    assertEquals(body.proposal?.category, "alimentacao");
    const geminiCall = calls.find((call) =>
      new URL(call.url).hostname === "generativelanguage.googleapis.com"
    );
    assert(geminiCall !== undefined);
    const promptText = JSON.stringify(geminiCall.body);
    assert(promptText.includes("Dados reais do usuário"));
    assert(promptText.includes("cartão de confirmação"));
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("foto handler: legenda de golpe é rejeitada pelas regras sem chamar a IA", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const restoreSupabase = setSupabaseEnv();
  const { calls, restore } = stubFetch({
    ...semDadosHandlers(),
    "generativelanguage.googleapis.com": () => geminiOk("não devia chamar"),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-foto-3", {
      role: "chat",
      message: "ganhe dinheiro facil com essa foto",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    assertEquals(response.status, 200);
    const body = await response.json() as Record<string, unknown>;
    assertEquals(body.decision, "reject");
    assertEquals(body.category, "golpe");
    assertEquals(calls.length, 0);
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

// Testes do Bino — audio (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  geminiOk,
  httpError,
  setFallbackEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  MAX_AUDIO_BYTES,
  callBrain,
  checkRateLimit,
  hasSensitiveData,
  refundRateLimit,
  resetRateLimits,
  sanitizeText,
  transcribeAudio,
  validateBinoBody,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("áudio: acima do teto de tamanho é recusado antes de chamar a IA", () => {
  const big = "A".repeat(Math.ceil(((MAX_AUDIO_BYTES + 1) * 4) / 3));
  const result = validateBinoBody({
    role: "chat",
    audio: { data: big, mimeType: "audio/webm" },
  });
  assert(!result.ok);
  if (!result.ok) assertEquals(result.reasonCode, "audio_muito_longo");
});

Deno.test("áudio: sem chave do Gemini é definitivo e não chama rede", async () => {
  const restoreEnv = setFallbackEnv({});
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => geminiOk("não devia chamar"),
  });
  try {
    const result = await transcribeAudio({ data: "AAAA", mimeType: "audio/webm" });
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "audio_configuracao");
    assertEquals(result.definitive, true);
    assertEquals(result.status, 502);
    assertEquals(calls.length, 0);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("áudio: Gemini transcreve com o áudio inline e devolve só o texto", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () =>
      geminiOk("Tem blitz na BR-101?"),
  });
  try {
    const result = await transcribeAudio({ data: "AAAA", mimeType: "audio/webm" });
    assertEquals(result.ok, true);
    assertEquals(result.text, "Tem blitz na BR-101?");
    assertEquals(result.provider, "gemini");
    assertEquals(calls.length, 1);
    const parts = (calls[0].body.contents as Array<{
      parts: Array<Record<string, unknown>>;
    }>)[0].parts;
    const inline = parts.find((part) => "inline_data" in part) as {
      inline_data: { mime_type: string; data: string };
    };
    assertEquals(inline.inline_data.mime_type, "audio/webm");
    assertEquals(inline.inline_data.data, "AAAA");
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("áudio: sem fala, áudio recusado e Gemini fora viram erro em pt-BR", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  try {
    let stub = stubFetch({
      "generativelanguage.googleapis.com": () => geminiOk("[sem fala]"),
    });
    let result = await transcribeAudio({ data: "AAAA", mimeType: "audio/webm" });
    stub.restore();
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "audio_sem_fala");
    assertEquals(result.status, 422);

    stub = stubFetch({
      "generativelanguage.googleapis.com": () => httpError(400),
    });
    result = await transcribeAudio({ data: "AAAA", mimeType: "audio/webm" });
    stub.restore();
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "audio_invalido");

    stub = stubFetch({
      "generativelanguage.googleapis.com": () => httpError(503),
    });
    result = await transcribeAudio({ data: "AAAA", mimeType: "audio/webm" });
    stub.restore();
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "audio_indisponivel");
    assertEquals(result.status, 503);
  } finally {
    restoreEnv();
  }
});

Deno.test("áudio: Gemini 401/403/404 é definitivo, não queda temporária", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  try {
    for (const status of [401, 403, 404]) {
      const stub = stubFetch({
        "generativelanguage.googleapis.com": () => httpError(status),
      });
      const result = await transcribeAudio({
        data: "AAAA",
        mimeType: "audio/webm",
      });
      stub.restore();
      assertEquals(result.ok, false);
      assertEquals(result.reasonCode, "audio_configuracao");
      assertEquals(result.status, 502);
      assertEquals(result.definitive, true);
    }
  } finally {
    restoreEnv();
  }
});

Deno.test("limite diário: estorno devolve a cota cobrada", () => {
  resetRateLimits();
  const cobrado = checkRateLimit("usuario-estorno", "chat", {
    chatLimit: 30,
    today: "2026-12-12",
  });
  assertEquals(cobrado.used, 1);
  refundRateLimit("usuario-estorno", "chat", "2026-12-12");
  const deNovo = checkRateLimit("usuario-estorno", "chat", {
    chatLimit: 30,
    today: "2026-12-12",
  });
  // Sem o estorno seria 2: a tentativa que falhou por configuração
  // não pode consumir o limite do dia do usuário.
  assertEquals(deNovo.used, 1);
  // Estornar de outro dia ou sem cobrança não quebra nem negativa.
  refundRateLimit("usuario-estorno", "chat", "2026-12-13");
  refundRateLimit("usuario-sem-cobranca", "chat", "2026-12-12");
});

Deno.test("áudio: resposta 2xx malformada vira audio_indisponivel, não 500", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const { restore } = stubFetch({
    "generativelanguage.googleapis.com": () =>
      new Response("não é json", { status: 200 }),
  });
  try {
    const result = await transcribeAudio({ data: "AAAA", mimeType: "audio/webm" });
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "audio_indisponivel");
    assertEquals(result.status, 503);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("gemini: parts fora de array ou com null não vira 500", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  // Áudio: parts como objeto (não array) e parts com item null.
  for (const parts of [{ text: "oi" }, [null], "oi", null]) {
    const { restore } = stubFetch({
      "generativelanguage.googleapis.com": () =>
        new Response(
          JSON.stringify({ candidates: [{ content: { parts } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });
    try {
      const result = await transcribeAudio({
        data: "AAAA",
        mimeType: "audio/webm",
      });
      assertEquals(result.ok, false);
      assertEquals(result.reasonCode, "audio_indisponivel");
    } finally {
      restore();
    }
  }
  // Chat: mesmo formato torto vira indisponível tratável, sem exceção.
  const { restore } = stubFetch({
    "generativelanguage.googleapis.com": () =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 42 }, null] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "ia_indisponivel");
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("privacidade: placa soletrada na transcrição é mascarada", () => {
  for (const ditada of [
    "A B C 1 D 2 3",
    "A, B, C, 1, D, 2, 3",
    "A B C 1 2 3 4",
    "A. B. C. 1. D. 2. 3",
    "A.B.C.1.D.2.3",
    "A.B.C.1D23",
    "ABC.1D.23",
    "A. B. C. 1D23",
    "ABC.1234",
    "A.B.C.1234",
    "ABC-12.34",
  ]) {
    const result = sanitizeText(`Minha placa é ${ditada}, ok?`);
    assert(!result.text.includes(ditada));
    assert(result.text.includes("[placa removida]"));
  }
});

Deno.test("limite diário: estorno sem cobrança não negativa nem libera extra", () => {
  resetRateLimits();
  refundRateLimit("usuario-sem-cobranca-2", "chat", "2026-12-12");
  const primeiro = checkRateLimit("usuario-sem-cobranca-2", "chat", {
    chatLimit: 30,
    today: "2026-12-12",
  });
  assertEquals(primeiro.used, 1);
  refundRateLimit("usuario-sem-cobranca-2", "chat", "2026-12-13");
  const segundo = checkRateLimit("usuario-sem-cobranca-2", "chat", {
    chatLimit: 30,
    today: "2026-12-12",
  });
  assertEquals(segundo.used, 2);
});

Deno.test("privacidade: data abreviada não vira placa, placa explícita mascara", () => {
  const frase = "O IPVA vence em dez.2026. Como planejo esse custo?";
  assertEquals(sanitizeText(frase).text, frase);
  assert(!hasSensitiveData(frase));
  assertEquals(
    sanitizeText("Minha placa é dez.2026, ok?").text,
    "Minha placa é [placa removida], ok?",
  );
  assertEquals(
    sanitizeText("A placa é: DEZ.2026").text,
    "A placa é: [placa removida]",
  );
  assert(hasSensitiveData("Minha placa do caminhão é DEZ.2026"));
  assertEquals(
    sanitizeText("Minha placa do caminhão é DEZ.2026").text,
    "Minha placa do caminhão é [placa removida]",
  );
  assertEquals(
    sanitizeText("A placa é ABC 1234, ok?").text,
    "A placa é [placa removida], ok?",
  );
  assert(hasSensitiveData("placa ABC 1D23"));
  assertEquals(
    sanitizeText("a placa do ônibus abc 1234").text,
    "a placa do ônibus [placa removida]",
  );
  const caixaAlta = "FRETE POR 3500, CAMINHÃO ANO 2020";
  assertEquals(sanitizeText(caixaAlta).text, caixaAlta);
  assert(!hasSensitiveData(caixaAlta));
  assertEquals(
    sanitizeText("A placa ABC.1234 é do caminhão").text,
    "A placa [placa removida] é do caminhão",
  );
});

Deno.test("privacidade: lista de opções não vira placa soletrada", () => {
  const result = sanitizeText("Escolhe A, B, C, 1, D, E, F na tela");
  assert(result.text.includes("A, B, C, 1, D, E, F"));
});

Deno.test("privacidade: palavra seguida de valor não vira placa", () => {
  for (const frase of [
    "Vale pegar um frete por 1500 reais?",
    "Meu caminhão é ano 2019, com 3000 de entrada",
  ]) {
    const result = sanitizeText(frase);
    assertEquals(result.text, frase);
    assert(!hasSensitiveData(frase));
  }
});

Deno.test("áudio: gigante com padding torto é longo demais, não inválido", () => {
  const big = "A".repeat(Math.ceil(((MAX_AUDIO_BYTES + 100) * 4) / 3)) + "=";
  const result = validateBinoBody({
    role: "chat",
    audio: { data: big, mimeType: "audio/webm" },
  });
  assert(!result.ok);
  if (!result.ok) assertEquals(result.reasonCode, "audio_muito_longo");
});

Deno.test("áudio: recusa do Gemini não vira sem fala", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const { restore } = stubFetch({
    "generativelanguage.googleapis.com": () =>
      new Response(
        JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
  });
  try {
    const result = await transcribeAudio({ data: "AAAA", mimeType: "audio/webm" });
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "audio_invalido");
  } finally {
    restore();
    restoreEnv();
  }
});

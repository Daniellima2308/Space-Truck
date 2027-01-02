// Testes do Bino — fallback openrouter (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  CLOUDFLARE_KEYS,
  FALLBACK_KEYS,
  OPENROUTER_KEYS,
  cloudflareOk,
  groqOk,
  httpError,
  openRouterOk,
  setFallbackEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  DEFAULT_CLOUDFLARE_MODEL,
  DEFAULT_CLOUDFLARE_MODEL_QUALITY,
  SYSTEM_PROMPTS,
  callBrain,
  validateBinoBody,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("fallback: sem OPENROUTER_API_KEY, Gemini 503 → Groq responde sem chamar o OpenRouter", async () => {
  const restoreEnv = setFallbackEnv(FALLBACK_KEYS);
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(503),
    "api.groq.com": () => groqOk("Resposta do Groq, parceiro."),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, true);
    assertEquals(result.provider, "groq");
    assertEquals(result.attempts, ["gemini", "groq"]);
    assertEquals(calls.length, 2);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: Gemini 400 não aciona o OpenRouter", async () => {
  const restoreEnv = setFallbackEnv(OPENROUTER_KEYS);
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(400),
    "openrouter.ai": () => openRouterOk("Não devia ser chamado."),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "ia_indisponivel");
    // Erro definitivo: a cadeia para no Gemini, sem queimar a cota do OpenRouter.
    assertEquals(calls.length, 1);
    assertEquals(result.attempts, ["gemini"]);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: modelo padrão do Cloudflare é o gpt-oss-20b do Workers AI", () => {
  // O ID no Workers AI inclui o prefixo "@cf/" — sem ele o Cloudflare
  // devolve 404. O 20b é o padrão porque gasta metade dos Neurons do 120b
  // por conversa, então a cota grátis de 10.000 Neurons dura o dobro.
  assertEquals(DEFAULT_CLOUDFLARE_MODEL, "@cf/openai/gpt-oss-20b");
  assertEquals(DEFAULT_CLOUDFLARE_MODEL_QUALITY, "@cf/openai/gpt-oss-120b");
});

Deno.test("fallback: Gemini 503 → Groq 503 → OpenRouter 503 → Cloudflare responde com o mesmo prompt, persona e histórico", async () => {
  const restoreEnv = setFallbackEnv(CLOUDFLARE_KEYS);
  const history = [
    { role: "user" as const, text: "Meu caminhão é um Volvo FH." },
    { role: "bino" as const, text: "Anotado, Volvo FH." },
  ];
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(503),
    "api.groq.com": () => httpError(503),
    "openrouter.ai": () => httpError(503),
    "api.cloudflare.com": () => cloudflareOk("Resposta do Cloudflare, parceiro."),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?", history);
    assertEquals(result.ok, true);
    assertEquals(result.provider, "cloudflare");
    assertEquals(result.model, "@cf/openai/gpt-oss-20b");
    assertEquals(result.text, "Resposta do Cloudflare, parceiro.");
    assertEquals(result.attempts, ["gemini", "groq", "openrouter", "cloudflare"]);
    // Gemini 1 + Groq 1 + OpenRouter 2 (roteador e Gemma) + Cloudflare 1.
    assertEquals(calls.length, 5);

    // O Cloudflare recebeu o MESMO prompt, a MESMA persona e o MESMO
    // histórico — e o account ID foi na URL, não no header.
    const cloudflareCall = calls[4];
    assert(
      cloudflareCall.url.includes(
        "api.cloudflare.com/client/v4/accounts/conta-teste-cloudflare/ai/v1/chat/completions",
      ),
      `URL do Cloudflare sem o account ID: ${cloudflareCall.url}`,
    );
    const cloudflareBody = cloudflareCall.body as {
      model: string;
      messages: Array<{ role: string; content: string }>;
      reasoning_effort?: string;
      max_tokens?: number;
    };
    assertEquals(cloudflareBody.model, "@cf/openai/gpt-oss-20b");
    assertEquals(cloudflareBody.messages[0], {
      role: "system",
      content: SYSTEM_PROMPTS.chat,
    });
    assertEquals(cloudflareBody.messages[1], {
      role: "user",
      content: "Meu caminhão é um Volvo FH.",
    });
    assertEquals(cloudflareBody.messages[2], {
      role: "assistant",
      content: "Anotado, Volvo FH.",
    });
    assertEquals(cloudflareBody.messages[3], {
      role: "user",
      content: "Opa, como q usa esse app?",
    });
    // Modelo de raciocínio, igual ao Groq: raciocínio curto e orçamento
    // maior, senão a resposta vinha vazia ou cortada.
    assertEquals(cloudflareBody.reasoning_effort, "low");
    assertEquals(cloudflareBody.max_tokens, 1024);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: sem credenciais do Cloudflare, Gemini 503 → OpenRouter 503 → erro sem chamar o Cloudflare", async () => {
  const restoreEnv = setFallbackEnv(OPENROUTER_KEYS);
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(503),
    "openrouter.ai": () => httpError(503),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "ia_indisponivel");
    assertEquals(result.attempts, ["gemini", "openrouter"]);
    // Nenhuma chamada ao Cloudflare: a reserva 3 nem existe sem as credenciais.
    assert(calls.every((call) => !call.url.includes("cloudflare")));
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: token do Cloudflare sem account ID não liga a reserva 3", async () => {
  const restoreEnv = setFallbackEnv({
    ...OPENROUTER_KEYS,
    CLOUDFLARE_API_TOKEN: "teste-cloudflare-token",
  });
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(503),
    "openrouter.ai": () => httpError(503),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "ia_indisponivel");
    assertEquals(result.attempts, ["gemini", "openrouter"]);
    assert(calls.every((call) => !call.url.includes("cloudflare")));
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: Gemini 400 não aciona o Cloudflare", async () => {
  const restoreEnv = setFallbackEnv(CLOUDFLARE_KEYS);
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(400),
    "api.groq.com": () => groqOk("Não devia ser chamado."),
    "openrouter.ai": () => openRouterOk("Não devia ser chamado."),
    "api.cloudflare.com": () => cloudflareOk("Não devia ser chamado."),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "ia_indisponivel");
    // Erro definitivo: a cadeia para no Gemini, sem queimar a cota de ninguém.
    assertEquals(calls.length, 1);
    assertEquals(result.attempts, ["gemini"]);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: Gemini 503 → Groq 503 → OpenRouter 503 → Cloudflare 503 → erro em pt-BR", async () => {
  const restoreEnv = setFallbackEnv(CLOUDFLARE_KEYS);
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(503),
    "api.groq.com": () => httpError(503),
    "openrouter.ai": () => httpError(503),
    "api.cloudflare.com": () => httpError(503),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, false);
    assertEquals(result.status, 503);
    assertEquals(result.reasonCode, "ia_indisponivel");
    assert(result.reason !== undefined && result.reason.includes("indisponível"));
    assertEquals(result.attempts, ["gemini", "groq", "openrouter", "cloudflare"]);
    // Gemini 1 + Groq 1 + OpenRouter 2 (roteador e Gemma) + Cloudflare 1.
    assertEquals(calls.length, 5);
  } finally {
    restore();
    restoreEnv();
  }
});

// ---------------------------------------------------------------------------
// Áudio — validação e transcrição no Gemini (chamadas simuladas)
// ---------------------------------------------------------------------------

Deno.test("áudio: chat aceita webm com codecs e mp4 do iPhone", () => {
  const webm = validateBinoBody({
    role: "chat",
    audio: { data: "AAAA", mimeType: "audio/webm;codecs=opus" },
  });
  assert(webm.ok);
  if (webm.ok) {
    assertEquals(webm.audio?.mimeType, "audio/webm");
    assertEquals(webm.text, "");
  }
  const mp4 = validateBinoBody({
    role: "chat",
    audio: { data: "AAAA", mimeType: "audio/mp4" },
  });
  assert(mp4.ok);
});

Deno.test("áudio: fora do chat, formato errado e base64 inválido são recusados", () => {
  const moderator = validateBinoBody({
    role: "moderator",
    audio: { data: "AAAA", mimeType: "audio/webm" },
  });
  assert(!moderator.ok);
  if (!moderator.ok) assertEquals(moderator.reasonCode, "audio_so_no_chat");

  const formato = validateBinoBody({
    role: "chat",
    audio: { data: "AAAA", mimeType: "video/mp4" },
  });
  assert(!formato.ok);
  if (!formato.ok) {
    assertEquals(formato.reasonCode, "audio_formato_nao_suportado");
  }

  const base64 = validateBinoBody({
    role: "chat",
    audio: { data: "não é base64!!", mimeType: "audio/webm" },
  });
  assert(!base64.ok);
  if (!base64.ok) assertEquals(base64.reasonCode, "audio_invalido");

  // Padding torto também é recusado antes de cobrar a cota.
  for (const data of ["AA=A", "AAAA=", "A===", "AAAAA"]) {
    const torto = validateBinoBody({
      role: "chat",
      audio: { data, mimeType: "audio/webm" },
    });
    assert(!torto.ok, data);
    if (!torto.ok) assertEquals(torto.reasonCode, "audio_invalido");
  }
  const certo = validateBinoBody({
    role: "chat",
    audio: { data: "AAA=", mimeType: "audio/webm" },
  });
  assert(certo.ok);
  const grupoCerto = validateBinoBody({
    role: "chat",
    audio: { data: "AAE=", mimeType: "audio/webm" },
  });
  assert(grupoCerto.ok);
});

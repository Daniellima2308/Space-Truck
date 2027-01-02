// Testes do Bino — fallback groq (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  FALLBACK_KEYS,
  OPENROUTER_KEYS,
  geminiOk,
  groqOk,
  httpError,
  openRouterOk,
  setFallbackEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  DEFAULT_OPENROUTER_MODEL,
  DEFAULT_OPENROUTER_MODEL_FALLBACK,
  SYSTEM_PROMPTS,
  callBrain,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("fallback: Gemini 503 → Groq 503 → erro em pt-BR", async () => {
  const restoreEnv = setFallbackEnv(FALLBACK_KEYS);
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(503),
    "api.groq.com": () => httpError(503),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, false);
    assertEquals(result.status, 503);
    assertEquals(result.reasonCode, "ia_indisponivel");
    assert(result.reason !== undefined && result.reason.includes("indisponível"));
    assertEquals(result.attempts, ["gemini", "groq"]);
    assertEquals(calls.length, 2);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: sem GROQ_API_KEY, Gemini 503 → erro sem chamar outro provedor", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(503),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "ia_indisponivel");
    assertEquals(calls.length, 1);
    assertEquals(result.attempts, ["gemini"]);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: Gemini 400 não aciona o Groq", async () => {
  const restoreEnv = setFallbackEnv(FALLBACK_KEYS);
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(400),
    "api.groq.com": () => groqOk("Não devia ser chamado."),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "ia_indisponivel");
    // Erro definitivo: a cadeia para no Gemini, sem queimar a cota do Groq.
    assertEquals(calls.length, 1);
    assertEquals(result.attempts, ["gemini"]);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: timeout do Gemini → Groq responde", async () => {
  const restoreEnv = setFallbackEnv(FALLBACK_KEYS);
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => new TypeError("Network error"),
    "api.groq.com": () => groqOk("Resposta do Groq, parceiro."),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, true);
    assertEquals(result.provider, "groq");
    assertEquals(calls.length, 2);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: Gemini 429 → Groq responde", async () => {
  const restoreEnv = setFallbackEnv(FALLBACK_KEYS);
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(429),
    "api.groq.com": () => groqOk("Resposta do Groq, parceiro."),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, true);
    assertEquals(result.provider, "groq");
    assertEquals(calls.length, 2);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: sem nenhuma chave não chama rede nenhuma", async () => {
  const restoreEnv = setFallbackEnv({});
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => geminiOk("Não devia ser chamado."),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "ia_nao_configurada");
    assertEquals(calls.length, 0);
    assertEquals(result.attempts, []);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: modelo padrão do OpenRouter é o roteador de modelos grátis", () => {
  // O modelo antigo ("qwen/qwen3.5-flash") não é :free — era pago — e o
  // fallback do OpenRouter nunca funcionaria com ele.
  assertEquals(DEFAULT_OPENROUTER_MODEL, "openrouter/free");
  assertEquals(
    DEFAULT_OPENROUTER_MODEL_FALLBACK,
    "google/gemma-4-26b-a4b-it:free",
  );
});

Deno.test("fallback: Gemini 503 → OpenRouter responde com o mesmo prompt, persona e histórico", async () => {
  const restoreEnv = setFallbackEnv(OPENROUTER_KEYS);
  const history = [
    { role: "user" as const, text: "Meu caminhão é um Volvo FH." },
    { role: "bino" as const, text: "Anotado, Volvo FH." },
  ];
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(503),
    "openrouter.ai": () => openRouterOk("Resposta do OpenRouter, parceiro."),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?", history);
    assertEquals(result.ok, true);
    assertEquals(result.provider, "openrouter");
    assertEquals(result.model, "openrouter/free");
    assertEquals(result.text, "Resposta do OpenRouter, parceiro.");
    assertEquals(result.attempts, ["gemini", "openrouter"]);
    assertEquals(calls.length, 2);

    // O OpenRouter recebeu o MESMO prompt, a MESMA persona e o MESMO histórico.
    const openRouterBody = calls[1].body as {
      model: string;
      messages: Array<{ role: string; content: string }>;
      reasoning?: { effort?: string; exclude?: boolean };
      max_tokens?: number;
    };
    assertEquals(openRouterBody.model, "openrouter/free");
    assertEquals(openRouterBody.messages[0], {
      role: "system",
      content: SYSTEM_PROMPTS.chat,
    });
    assertEquals(openRouterBody.messages[1], {
      role: "user",
      content: "Meu caminhão é um Volvo FH.",
    });
    assertEquals(openRouterBody.messages[2], {
      role: "assistant",
      content: "Anotado, Volvo FH.",
    });
    assertEquals(openRouterBody.messages[3], {
      role: "user",
      content: "Opa, como q usa esse app?",
    });
    // O roteador grátis pode cair num modelo de raciocínio: pensamento
    // limitado (effort low, sem devolver o raciocínio) e orçamento de
    // 1024 tokens pra resposta não vir vazia/cortada.
    assertEquals(openRouterBody.reasoning, { effort: "low", exclude: true });
    assertEquals(openRouterBody.max_tokens, 1024);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: Gemini 503 → OpenRouter 503 → erro em pt-BR", async () => {
  const restoreEnv = setFallbackEnv(OPENROUTER_KEYS);
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(503),
    "openrouter.ai": () => httpError(503),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, false);
    assertEquals(result.status, 503);
    assertEquals(result.reasonCode, "ia_indisponivel");
    assert(result.reason !== undefined && result.reason.includes("indisponível"));
    assertEquals(result.attempts, ["gemini", "openrouter"]);
    assertEquals(calls.length, 3);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: OpenRouter roteador 404 → Gemma grátis responde", async () => {
  const restoreEnv = setFallbackEnv(OPENROUTER_KEYS);
  let openRouterCalls = 0;
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(503),
    "openrouter.ai": () => {
      openRouterCalls += 1;
      // O roteador sumiu da lista grátis (404): o código tenta o Gemma.
      return openRouterCalls === 1
        ? httpError(404)
        : openRouterOk("Resposta do Gemma, parceiro.");
    },
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, true);
    assertEquals(result.provider, "openrouter");
    assertEquals(result.model, "google/gemma-4-26b-a4b-it:free");
    assertEquals(result.text, "Resposta do Gemma, parceiro.");
    assertEquals(result.attempts, ["gemini", "openrouter"]);
    assertEquals(calls.length, 3);
    const gemmaBody = calls[2].body as { model: string };
    assertEquals(gemmaBody.model, "google/gemma-4-26b-a4b-it:free");
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fallback: Gemini 503 → OpenRouter 429 → Groq responde", async () => {
  // Ordem forçada neste teste: a ordem padrão agora é
  // gemini,groq,openrouter,cloudflare, e nela o Groq seria tentado antes do
  // OpenRouter. O que este teste prova é o comportamento do 429 no OpenRouter
  // (teto diário): ele não gasta outra chamada no mesmo provedor, a cadeia
  // segue para o próximo.
  const restoreEnv = setFallbackEnv({
    ...OPENROUTER_KEYS,
    GROQ_API_KEY: "teste-groq",
    BINO_PROVIDER_ORDER: "gemini,openrouter,groq",
  });
  const { calls, restore } = stubFetch({
    "generativelanguage.googleapis.com": () => httpError(503),
    // 429 no grátis é o teto diário: não adianta gastar outra chamada no
    // OpenRouter — a cadeia segue para o Groq.
    "openrouter.ai": () => httpError(429),
    "api.groq.com": () => groqOk("Resposta do Groq, parceiro."),
  });
  try {
    const result = await callBrain("chat", "Opa, como q usa esse app?");
    assertEquals(result.ok, true);
    assertEquals(result.provider, "groq");
    assertEquals(result.text, "Resposta do Groq, parceiro.");
    assertEquals(result.attempts, ["gemini", "openrouter", "groq"]);
    assertEquals(calls.length, 3);
  } finally {
    restore();
    restoreEnv();
  }
});

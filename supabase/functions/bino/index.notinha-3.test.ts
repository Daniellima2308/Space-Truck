// Testes do Bino — notinha (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  JPEG_SAMPLE,
  binoChatRequest,
  comViagemHandlers,
  geminiReceipt,
  setFallbackEnv,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  handleRequest,
  launchFlow,
  resetRateLimits,
  todaySaoPaulo,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("notinha handler: valor depois do posto na legenda é correção", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste" });
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({
    ...comViagemHandlers(),
    "generativelanguage.googleapis.com": () =>
      geminiReceipt({
        kind: "abastecimento",
        fullTank: true,
        kmCurrent: 100900,
        value: 700,
        liters: 150,
        station: "Outro",
        date: "2026-12-14",
        uncertainFields: [],
      }),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-notinha-13", {
      role: "chat",
      message: "posto Graal R$ 650",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    const body = await response.json() as {
      proposal?: Record<string, unknown>;
    };
    assertEquals(body.proposal?.value, 650);
    assertEquals(body.proposal?.station, "Posto Graal");
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("notinha: correção de valor junto da resposta da data vale", () => {
  const history = [
    { role: "user" as const, text: "[Foto]" },
    {
      role: "bino" as const,
      text:
        "Ó, li aqui: despesa · R$ 700,00 · alimentação · sem data legível.\n\nQue dia foi isso? Fala hoje, ontem ou a data que eu anoto.",
    },
  ];
  const flow = launchFlow("ontem, mas o valor foi R$ 650", history);
  assertEquals(flow.kind, "complete");
  if (flow.kind === "complete") {
    assertEquals(flow.draft.value, 650);
    assertEquals(flow.draft.category, "alimentacao");
  }
});

Deno.test("notinha: foto nova em coleta não herda litros nem posto da anterior", () => {
  // Sequência do Codex na PR #320: primeira notinha em coleta
  // (sem data), segunda foto também pendente (sem litros/posto).
  // Responder os litros da nova não pode fechar o cartão com
  // litros/posto da antiga nem trocar o valor lido.
  const history = [
    { role: "user" as const, text: "[Foto]" },
    {
      role: "bino" as const,
      text:
        "Ó, li aqui: abastecimento · R$ 700,00 · 150 litros · posto Graal · sem data legível.\n\nQue dia foi isso? Fala hoje, ontem ou a data que eu anoto.",
    },
    { role: "user" as const, text: "[Foto]" },
    {
      role: "bino" as const,
      text:
        "Ó, li aqui: abastecimento · R$ 900,00 · 14/12/2026.\n\nQuantos litros foram? Se não anotou, fala \"não sei\" que eu sigo sem.",
    },
  ];
  const flow = launchFlow("200", history);
  assertEquals(flow.kind, "complete");
  if (flow.kind === "complete") {
    assertEquals(flow.draft.value, 900);
    assertEquals(flow.draft.liters, 200);
    assertEquals(flow.draft.station, undefined);
    assertEquals(flow.draft.date, "2026-12-14");
  }
});

Deno.test("notinha: correção de categoria junto da data ou da confirmação vale", () => {
  const semData = [
    { role: "user" as const, text: "[Foto]" },
    {
      role: "bino" as const,
      text:
        "Ó, li aqui: despesa · R$ 700,00 · alimentação · sem data legível.\n\nQue dia foi isso? Fala hoje, ontem ou a data que eu anoto.",
    },
  ];
  const pelaData = launchFlow("ontem, mas foi pedágio", semData);
  assertEquals(pelaData.kind, "complete");
  if (pelaData.kind === "complete") {
    assertEquals(pelaData.draft.category, "pedagio");
    assertEquals(pelaData.draft.value, 700);
  }
  const borrado = [
    { role: "user" as const, text: "[Foto]" },
    {
      role: "bino" as const,
      text:
        "Ó, li aqui: despesa · valor borrado, parece R$ 700,00 · alimentação · 14/12/2026.\n\nO valor é R$ 700,00 mesmo? Se não for, me fala o valor certo.",
    },
  ];
  const pelaConfirmacao = launchFlow("sim, mas foi pedágio", borrado);
  assertEquals(pelaConfirmacao.kind, "complete");
  if (pelaConfirmacao.kind === "complete") {
    assertEquals(pelaConfirmacao.draft.category, "pedagio");
    assertEquals(pelaConfirmacao.draft.value, 700);
  }
});

Deno.test("notinha handler: valor em reais depois do posto na legenda é correção", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste" });
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({
    ...comViagemHandlers(),
    "generativelanguage.googleapis.com": () =>
      geminiReceipt({
        kind: "abastecimento",
        fullTank: true,
        kmCurrent: 100900,
        value: 700,
        liters: 150,
        station: "Outro",
        date: "2026-12-14",
        uncertainFields: [],
      }),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-notinha-14", {
      role: "chat",
      message: "lança abastecimento no posto Graal 650 reais",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    const body = await response.json() as {
      proposal?: Record<string, unknown>;
    };
    assertEquals(body.proposal?.value, 650);
    assertEquals(body.proposal?.station, "Posto Graal");
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("notinha: correção com duas categorias vale a afirmada, não a negada", () => {
  const history = [
    { role: "user" as const, text: "[Foto]" },
    {
      role: "bino" as const,
      text:
        "Ó, li aqui: despesa · valor borrado, parece R$ 700,00 · pedágio · 14/12/2026.\n\nO valor é R$ 700,00 mesmo? Se não for, me fala o valor certo.",
    },
  ];
  for (
    const resposta of [
      "sim, mas não é pedágio, é alimentação",
      "sim, mas foi alimentação, não pedágio",
      "sim, não é um pedágio, é alimentação",
      "sim, foi alimentação, não é um pedágio",
      "sim, não foi gasto com pedágio, foi alimentação",
    ]
  ) {
    const flow = launchFlow(resposta, history);
    assertEquals(flow.kind, "complete");
    if (flow.kind === "complete") {
      assertEquals(flow.draft.category, "alimentacao");
      assertEquals(flow.draft.value, 700);
    }
  }
});

Deno.test("notinha handler: tipo corrigido na legenda manda no cartão", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste" });
  const restoreSupabase = setSupabaseEnv();
  let receipt: unknown = {
    kind: "abastecimento",
    fullTank: true,
    kmCurrent: 100900,
    value: 700,
    liters: 150,
    station: "Graal",
    date: "2026-12-14",
    uncertainFields: [],
  };
  const { restore } = stubFetch({
    ...comViagemHandlers(),
    "generativelanguage.googleapis.com": () => geminiReceipt(receipt),
  });
  try {
    const despesa = await handleRequest(binoChatRequest("usuario-notinha-15", {
      role: "chat",
      message: "foi pedágio",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    const bodyDespesa = await despesa.json() as {
      reply: string;
      proposal?: Record<string, unknown>;
    };
    assertEquals(bodyDespesa.proposal?.kind, "despesa");
    assertEquals(bodyDespesa.proposal?.category, "pedagio");
    assertEquals(bodyDespesa.proposal?.value, 700);
    assert(bodyDespesa.reply.includes("Ó, li aqui: despesa"));

    receipt = {
      kind: "despesa",
      value: 85,
      category: "alimentacao",
      description: "Almoço",
      date: "2026-12-14",
      uncertainFields: [],
    };
    const abastecimento = await handleRequest(
      binoChatRequest("usuario-notinha-16", {
        role: "chat",
        message: "foi abastecimento, 150 litros no posto Graal, tanque cheio, km 100900",
        image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
      }),
    );
    const bodyAbastecimento = await abastecimento.json() as {
      proposal?: Record<string, unknown>;
    };
    assertEquals(bodyAbastecimento.proposal?.kind, "abastecimento");
    assertEquals(bodyAbastecimento.proposal?.liters, 150);
    assertEquals(bodyAbastecimento.proposal?.station, "Posto Graal");
    assertEquals(bodyAbastecimento.proposal?.value, 85);
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("notinha: negar o candidato e afirmar outro valor corrige o borrado", () => {
  const history = [
    { role: "user" as const, text: "[Foto]" },
    {
      role: "bino" as const,
      text:
        "Ó, li aqui: abastecimento · valor borrado, parece R$ 700,00 · 150 litros · posto Graal · tanque cheio · km 100.900 · 14/12/2026.\n\nO valor é R$ 700,00 mesmo? Se não for, me fala o valor certo.",
    },
  ];
  for (
    const resposta of [
      "não foi R$ 700, mas R$ 650",
      "foi R$ 650, não R$ 700",
    ]
  ) {
    const flow = launchFlow(resposta, history);
    assertEquals(flow.kind, "complete");
    if (flow.kind === "complete") assertEquals(flow.draft.value, 650);
  }
});

Deno.test("notinha handler: data dia/mês na legenda manda mais que a da foto", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste" });
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({
    ...comViagemHandlers(),
    "generativelanguage.googleapis.com": () =>
      geminiReceipt({
        kind: "abastecimento",
        fullTank: true,
        kmCurrent: 100900,
        value: 700,
        liters: 150,
        station: "Graal",
        date: "2026-12-14",
        uncertainFields: [],
      }),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-notinha-18", {
      role: "chat",
      message: "foi dia 10/12",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    const body = await response.json() as {
      proposal?: Record<string, unknown>;
    };
    assertEquals(
      body.proposal?.date,
      `${todaySaoPaulo().slice(0, 4)}-12-10`,
    );
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

// Testes do Bino — notinha (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  JPEG_SAMPLE,
  PROPOSAL_CTX,
  binoChatRequest,
  comViagemHandlers,
  geminiOk,
  geminiReceipt,
  setFallbackEnv,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  analyzeImage,
  handleRequest,
  launchFlow,
  proposalFromDraft,
  resetRateLimits,
  todaySaoPaulo,
  validateReceipt,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("notinha handler: despesa sem data pergunta o dia e coleta fecha o cartão", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({
    ...comViagemHandlers(),
    "generativelanguage.googleapis.com": () =>
      geminiReceipt({
        kind: "despesa",
        value: 85,
        liters: null,
        station: null,
        category: "alimentacao",
        description: "Almoço",
        date: null,
        uncertainFields: [],
      }),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-notinha-2", {
      role: "chat",
      message: "lança essa",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    const body = await response.json() as {
      reply: string;
      proposal?: unknown;
    };
    assertEquals(body.proposal, undefined);
    assert(body.reply.includes("sem data legível"));
    assert(body.reply.endsWith("Que dia foi isso? Fala hoje, ontem ou a data que eu anoto."));

    const flow = launchFlow("ontem", [
      { role: "user" as const, text: "lança essa" },
      { role: "bino" as const, text: body.reply },
    ]);
    assertEquals(flow.kind, "complete");
    if (flow.kind === "complete") {
      const proposal = proposalFromDraft(flow.draft, PROPOSAL_CTX);
      assert(proposal !== null);
      assertEquals(proposal.kind, "despesa");
      assertEquals(proposal.value, 85);
      assertEquals(proposal.category, "alimentacao");
      assertEquals(proposal.date, "2026-12-14");
    }
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("notinha handler: valor borrado pede confirmação, nunca chuta", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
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
        uncertainFields: ["value"],
      }),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-notinha-3", {
      role: "chat",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    const body = await response.json() as {
      reply: string;
      proposal?: unknown;
    };
    assertEquals(body.proposal, undefined);
    assert(body.reply.includes("valor borrado, parece R$ 700,00"));
    assert(body.reply.includes("O valor é R$ 700,00 mesmo?"));

    const history = [
      { role: "user" as const, text: "[Foto]" },
      { role: "bino" as const, text: body.reply },
    ];
    const confirmou = launchFlow("sim", history);
    assertEquals(confirmou.kind, "complete");
    if (confirmou.kind === "complete") {
      assertEquals(confirmou.draft.value, 700);
      assertEquals(confirmou.draft.liters, 150);
    }
    const corrigiu = launchFlow("foi 650", history);
    assertEquals(corrigiu.kind, "complete");
    if (corrigiu.kind === "complete") {
      assertEquals(corrigiu.draft.value, 650);
    }
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("notinha handler: foto que não é nota segue só análise, sem cartão", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({
    ...comViagemHandlers(),
    "generativelanguage.googleapis.com": () =>
      geminiReceipt(null, "É a luz do óleo. Confere o nível no próximo posto."),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-notinha-4", {
      role: "chat",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    const body = await response.json() as {
      reply: string;
      proposal?: unknown;
    };
    assertEquals(body.proposal, undefined);
    assert(body.reply.includes("luz do óleo"));
    assert(!body.reply.includes("Li no comprovante"));
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("notinha: leitura inválida ou com dado pessoal não vira lançamento", () => {
  assertEquals(validateReceipt(null), null);
  assertEquals(validateReceipt({ kind: "frete", value: 100 }), null);
  assertEquals(validateReceipt({ kind: "despesa", value: -5 }), null);
  assertEquals(validateReceipt({ kind: "despesa", value: "85" }), null);
  const comPlaca = validateReceipt({
    kind: "abastecimento",
    fullTank: true,
    kmCurrent: 100900,
    value: 700,
    liters: 150,
    station: "Posto ABC1D23",
    date: "2999-01-01",
    uncertainFields: [],
  });
  assert(comPlaca !== null);
  // Placa no posto derruba o campo; data futura cai pra coleta.
  assertEquals(comPlaca.station, undefined);
  assertEquals(comPlaca.date, undefined);
});

Deno.test("notinha: cartão concluído não é semente de lançamento novo", () => {
  // Sequência do Codex na PR #320: notinha virou cartão, depois o
  // motorista começa OUTRA despesa — categoria e data da notinha
  // antiga não podem vazar pro lançamento novo.
  const history = [
    { role: "user" as const, text: "[Foto]" },
    {
      role: "bino" as const,
      text:
        "Ó, li aqui: despesa · R$ 85,00 · alimentação · Almoço · 14/12/2026.\n\nConfere aí. Se tiver certo, confirma que eu lanço. Se algo tiver errado, me fala o certo.",
    },
    { role: "user" as const, text: "lança uma despesa" },
    {
      role: "bino" as const,
      text: "Bora lançar essa despesa. Quanto foi?",
    },
  ];
  const flow = launchFlow("50", history);
  // Sem herdar motivo/data: pergunta o motivo do gasto novo.
  assertEquals(flow.kind, "question");
  if (flow.kind === "question") {
    assertEquals(flow.draft.value, 50);
    assertEquals(flow.draft.category, undefined);
    assertEquals(flow.draft.date, undefined);
  }
});

Deno.test("notinha handler: data da legenda manda mais que a da foto", async () => {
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
        date: "2026-12-10",
        uncertainFields: [],
      }),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-notinha-5", {
      role: "chat",
      message: "lança abastecimento ontem",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    const body = await response.json() as {
      reply: string;
      proposal?: Record<string, unknown>;
    };
    const [year, month, day] = todaySaoPaulo().split("-").map(Number);
    const ontem = new Date(Date.UTC(year, month - 1, day - 1))
      .toISOString().slice(0, 10);
    assertEquals(body.proposal?.date, ontem);
    assert(!body.reply.includes("10/12/2026"));
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("notinha handler: falha ao ler viagem não vira 'sem viagem aberta'", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste" });
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({
    "trips?": () => new Error("postgrest fora do ar"),
    "generativelanguage.googleapis.com": () =>
      geminiReceipt({
        kind: "despesa",
        value: 85,
        category: "alimentacao",
        description: "Almoço",
        date: "2026-12-14",
        uncertainFields: [],
      }),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-notinha-6", {
      role: "chat",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    const body = await response.json() as {
      reply: string;
      proposal?: unknown;
    };
    assertEquals(body.proposal, undefined);
    assert(body.reply.includes("Não consegui ver sua viagem agora"));
    assert(!body.reply.includes("precisa ter uma viagem aberta"));
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("foto: JSON truncado ou sem reply nunca vaza cru pro motorista", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste" });
  let texto = '{"reply":"Li seu comprovante","receipt":{"kind":"despesa","val';
  const { restore } = stubFetch({
    "generativelanguage.googleapis.com": () => geminiOk(texto),
  });
  try {
    let result = await analyzeImage({
      data: JPEG_SAMPLE,
      mimeType: "image/jpeg",
    });
    assertEquals(result.ok, true);
    assert(!result.text?.includes("{"));
    assertEquals(result.receipt, null);

    texto = '{"reply":"","receipt":null}';
    result = await analyzeImage({ data: JPEG_SAMPLE, mimeType: "image/jpeg" });
    assertEquals(result.ok, true);
    assert(!result.text?.includes("{"));
    assertEquals(result.receipt, null);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("notinha: negar o valor borrado não confirma o candidato", () => {
  const history = [
    { role: "user" as const, text: "[Foto]" },
    {
      role: "bino" as const,
      text:
        "Ó, li aqui: abastecimento · valor borrado, parece R$ 700,00 · 150 litros · posto Graal · tanque cheio · km 100.900 · 14/12/2026.\n\nO valor é R$ 700,00 mesmo? Se não for, me fala o valor certo.",
    },
  ];
  for (const negacao of ["não é esse", "não, esse valor não está certo"]) {
    const flow = launchFlow(negacao, history);
    assertEquals(flow.kind, "question");
    if (flow.kind === "question") {
      assertEquals(flow.draft.value, undefined);
      assertEquals(flow.draft.uncertainValue, 700);
    }
  }
  const corrigiu = launchFlow("não é esse, foi 650", history);
  assertEquals(corrigiu.kind, "complete");
  if (corrigiu.kind === "complete") {
    assertEquals(corrigiu.draft.value, 650);
  }
});

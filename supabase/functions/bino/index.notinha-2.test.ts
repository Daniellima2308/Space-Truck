// Testes do Bino — notinha (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  JPEG_SAMPLE,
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
  resetRateLimits,
  todaySaoPaulo,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("notinha: confirmação com 'não' depois ainda confirma", () => {
  const history = [
    { role: "user" as const, text: "[Foto]" },
    {
      role: "bino" as const,
      text:
        "Ó, li aqui: abastecimento · valor borrado, parece R$ 700,00 · 150 litros · posto Graal · tanque cheio · km 100.900 · 14/12/2026.\n\nO valor é R$ 700,00 mesmo? Se não for, me fala o valor certo.",
    },
  ];
  for (
    const confirmacao of [
      "sim, o valor não está errado",
      "isso mesmo, não tem erro",
    ]
  ) {
    const flow = launchFlow(confirmacao, history);
    assertEquals(flow.kind, "complete");
    if (flow.kind === "complete") assertEquals(flow.draft.value, 700);
  }
});

Deno.test("notinha handler: correção na legenda sem verbo de lançamento vale", async () => {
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
    const response = await handleRequest(binoChatRequest("usuario-notinha-7", {
      role: "chat",
      message: "foi R$ 650, não 700",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    const body = await response.json() as {
      reply: string;
      proposal?: Record<string, unknown>;
    };
    assertEquals(body.proposal?.value, 650);
    assert(body.reply.includes("R$ 650,00"));
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("notinha: negação iniciada por 'isso' e repetir negando não confirma", () => {
  const history = [
    { role: "user" as const, text: "[Foto]" },
    {
      role: "bino" as const,
      text:
        "Ó, li aqui: abastecimento · valor borrado, parece R$ 700,00 · 150 litros · posto Graal · tanque cheio · km 100.900 · 14/12/2026.\n\nO valor é R$ 700,00 mesmo? Se não for, me fala o valor certo.",
    },
  ];
  for (
    const negacao of [
      "isso não está certo",
      "certo, mas não é esse",
      "não foi R$ 700",
    ]
  ) {
    const flow = launchFlow(negacao, history);
    assertEquals(flow.kind, "question");
    if (flow.kind === "question") {
      assertEquals(flow.draft.value, undefined);
      assertEquals(flow.draft.uncertainValue, 700);
    }
  }
  // Campo dito junto da correção não se perde.
  const comPosto = launchFlow("foi 650 no posto Shell", history);
  assertEquals(comPosto.kind, "complete");
  if (comPosto.kind === "complete") {
    assertEquals(comPosto.draft.value, 650);
    assertEquals(comPosto.draft.station, "Posto Shell");
  }
});

Deno.test("notinha handler: posto com número e data explícita na legenda", async () => {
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
        date: "2025-12-10",
        uncertainFields: [],
      }),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-notinha-8", {
      role: "chat",
      message: "no posto BR 101 em 14/12/2025",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    const body = await response.json() as {
      proposal?: Record<string, unknown>;
    };
    // 101 é nome do posto, não valor; data da legenda manda.
    assertEquals(body.proposal?.value, 700);
    assertEquals(body.proposal?.station, "Posto BR 101");
    assertEquals(body.proposal?.date, "2025-12-14");
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("notinha handler: sem total legível pergunta o valor com o resto pronto", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste" });
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({
    ...comViagemHandlers(),
    "generativelanguage.googleapis.com": () =>
      geminiReceipt({
        kind: "despesa",
        value: null,
        category: "alimentacao",
        description: "Almoço · R$ 20,00",
        date: "2026-12-14",
        uncertainFields: [],
      }),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-notinha-9", {
      role: "chat",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    const body = await response.json() as {
      reply: string;
      proposal?: unknown;
    };
    assertEquals(body.proposal, undefined);
    assert(body.reply.includes("sem valor legível"));
    assert(body.reply.endsWith("Bora lançar essa despesa. Quanto foi?"));
    const flow = launchFlow("85", [
      { role: "user" as const, text: "[Foto]" },
      { role: "bino" as const, text: body.reply },
    ]);
    assertEquals(flow.kind, "complete");
    if (flow.kind === "complete") {
      assertEquals(flow.draft.value, 85);
      assertEquals(flow.draft.category, "alimentacao");
      assertEquals(flow.draft.date, "2026-12-14");
    }
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("notinha handler: 'cancela' na legenda e foto nova sem legenda não herda coleta", async () => {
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
    const cancelada = await handleRequest(
      binoChatRequest("usuario-notinha-10", {
        role: "chat",
        message: "cancela",
        image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
      }),
    );
    const canceladaBody = await cancelada.json() as { proposal?: unknown };
    assertEquals(canceladaBody.proposal, undefined);

    const nova = await handleRequest(binoChatRequest("usuario-notinha-11", {
      role: "chat",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
      history: [
        { role: "user", text: "[Foto]" },
        {
          role: "bino",
          text:
            "Ó, li aqui: despesa · R$ 85,00 · alimentação · sem data legível.\n\nQue dia foi isso? Fala hoje, ontem ou a data que eu anoto.",
        },
      ],
    }));
    const novaBody = await nova.json() as {
      proposal?: Record<string, unknown>;
    };
    assertEquals(novaBody.proposal?.kind, "abastecimento");
    assertEquals(novaBody.proposal?.value, 700);
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("foto: JSON em array não vaza cru pro motorista", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste" });
  const { restore } = stubFetch({
    "generativelanguage.googleapis.com": () =>
      geminiOk('[{"reply":"Li seu comprovante.","receipt":null}]'),
  });
  try {
    const result = await analyzeImage({
      data: JPEG_SAMPLE,
      mimeType: "image/jpeg",
    });
    assertEquals(result.ok, true);
    assert(!result.text?.includes("["));
    assertEquals(result.receipt, null);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("notinha handler: foto nova com legenda 'hoje' não completa coleta antiga", async () => {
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
    const response = await handleRequest(binoChatRequest("usuario-notinha-12", {
      role: "chat",
      message: "hoje",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
      history: [
        { role: "user", text: "[Foto]" },
        {
          role: "bino",
          text:
            "Ó, li aqui: despesa · R$ 85,00 · alimentação · sem data legível.\n\nQue dia foi isso? Fala hoje, ontem ou a data que eu anoto.",
        },
      ],
    }));
    const body = await response.json() as {
      proposal?: Record<string, unknown>;
    };
    assertEquals(body.proposal?.kind, "abastecimento");
    assertEquals(body.proposal?.value, 700);
    assertEquals(body.proposal?.date, todaySaoPaulo());
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

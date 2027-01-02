// Testes do Bino — foto handler (quebra de index.test.ts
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
  httpError,
  semDadosHandlers,
  setFallbackEnv,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  VOICE_ENV,
  voiceServiceOk,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  DEFAULT_DAILY_LIMIT_CHAT,
  clearVoiceCacheForTests,
  handleRequest,
  launchFlow,
  proposalFromDraft,
  resetRateLimits,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("foto handler: validação recusada não queima o limite diário", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({
    ...semDadosHandlers(),
    "generativelanguage.googleapis.com": () => geminiOk("Vi o painel, tá tudo certo."),
  });
  try {
    // Mais recusas que o limite do dia: nenhuma pode cobrar a cota.
    for (let i = 0; i < 35; i++) {
      const recusada = await handleRequest(binoChatRequest("usuario-foto-4", {
        role: "chat",
        image: { data: "AAAA", mimeType: "image/jpeg" },
      }));
      assertEquals(recusada.status, 400);
      const corpo = await recusada.json() as Record<string, unknown>;
      assertEquals(corpo.reasonCode, "imagem_invalida");
    }
    const foraDoChat = await handleRequest(binoChatRequest("usuario-foto-4", {
      role: "moderator",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    assertEquals(foraDoChat.status, 400);
    assertEquals(
      (await foraDoChat.json() as Record<string, unknown>).reasonCode,
      "imagem_so_no_chat",
    );
    const valida = await handleRequest(binoChatRequest("usuario-foto-4", {
      role: "chat",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    assertEquals(valida.status, 200);
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("foto handler: falha definitiva de configuração estorna o limite", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({});
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({ ...semDadosHandlers() });
  try {
    for (let i = 0; i < 35; i++) {
      const response = await handleRequest(binoChatRequest("usuario-foto-5", {
        role: "chat",
        image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
      }));
      // Nunca vira limite_diario: cada tentativa foi estornada.
      assertEquals(response.status, 502);
      assertEquals(
        (await response.json() as Record<string, unknown>).reasonCode,
        "imagem_configuracao",
      );
    }
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("foto handler: falha transitória cobra o limite uma vez por foto até o teto", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({
    ...semDadosHandlers(),
    "generativelanguage.googleapis.com": () => httpError(503),
  });
  try {
    for (let i = 0; i < DEFAULT_DAILY_LIMIT_CHAT; i++) {
      const response = await handleRequest(binoChatRequest("usuario-foto-6", {
        role: "chat",
        image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
      }));
      assertEquals(response.status, 503);
      assertEquals(
        (await response.json() as Record<string, unknown>).reasonCode,
        "imagem_indisponivel",
      );
    }
    const estourou = await handleRequest(binoChatRequest("usuario-foto-6", {
      role: "chat",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    assertEquals(estourou.status, 429);
    assertEquals(
      (await estourou.json() as Record<string, unknown>).reasonCode,
      "limite_diario",
    );
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("regressão handler: texto e áudio continuam respondendo como antes", async () => {
  resetRateLimits();
  clearVoiceCacheForTests();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste", ...VOICE_ENV });
  const restoreSupabase = setSupabaseEnv();
  const { calls, restore } = stubFetch({
    ...semDadosHandlers(),
    "faber.exemplo.run.app": () => voiceServiceOk(),
    "generativelanguage.googleapis.com": (call) => {
      const parts = JSON.stringify(call.body);
      // Chamada de transcrição tem o áudio inline; a da resposta, não.
      return parts.includes("audio/webm")
        ? geminiOk("Tem blitz na BR-101?")
        : geminiOk("Não tenho aviso de blitz agora. Segue com cuidado.");
    },
  });
  try {
    const texto = await handleRequest(binoChatRequest("usuario-regressao", {
      role: "chat",
      message: "Tem blitz na BR-101?",
    }));
    assertEquals(texto.status, 200);
    const corpoTexto = await texto.json() as Record<string, unknown>;
    assertEquals(corpoTexto.ok, true);
    assertEquals(typeof corpoTexto.reply, "string");
    assertEquals(corpoTexto.transcript, undefined);

    const audio = await handleRequest(binoChatRequest("usuario-regressao", {
      role: "chat",
      audio: { data: "AAAA", mimeType: "audio/webm" },
    }));
    assertEquals(audio.status, 200);
    const corpoAudio = await audio.json() as Record<string, unknown>;
    assertEquals(corpoAudio.ok, true);
    assertEquals(corpoAudio.transcript, "Tem blitz na BR-101?");
    assertEquals(typeof corpoAudio.reply, "string");
    // Texto: 1 chamada. Áudio: transcrição + resposta + voz falada.
    const geminiCalls = calls.filter((call) =>
      new URL(call.url).hostname === "generativelanguage.googleapis.com"
    );
    assertEquals(geminiCalls.length, 3);
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

// ---------------------------------------------------------------------------
// Foto + coleta guiada (junção da foto com a coleta de lançamento)
// ---------------------------------------------------------------------------

Deno.test("foto handler: legenda incompleta analisa a foto e anexa a pergunta da coleta", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-de-teste" });
  const restoreSupabase = setSupabaseEnv();
  const { calls, restore } = stubFetch({
    ...semDadosHandlers(),
    "generativelanguage.googleapis.com": () =>
      geminiOk("Vi a nota na foto, tá legível."),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-foto-coleta", {
      role: "chat",
      message: "lança uma despesa",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    assertEquals(response.status, 200);
    const body = await response.json() as Record<string, unknown>;
    assertEquals(body.ok, true);
    // A foto é analisada (não cai só na pergunta determinística) e a
    // pergunta da coleta vai anexada, sem cartão ainda.
    assertEquals(
      body.reply,
      "Vi a nota na foto, tá legível.\n\nBora lançar essa despesa. Quanto foi?",
    );
    assertEquals(body.proposal, undefined);
    const geminiCalls = calls.filter((call) =>
      new URL(call.url).hostname === "generativelanguage.googleapis.com"
    );
    assertEquals(geminiCalls.length, 1);

    // O turno seguinte continua a coleta a partir dessa resposta.
    const flow = launchFlow("85 de alimentação", [
      { role: "user" as const, text: "lança uma despesa" },
      { role: "bino" as const, text: body.reply as string },
    ]);
    assertEquals(flow.kind, "complete");
    if (flow.kind === "complete") {
      const proposal = proposalFromDraft(flow.draft, PROPOSAL_CTX);
      assert(proposal !== null);
      assertEquals(proposal.kind, "despesa");
      assertEquals(proposal.value, 85);
      assertEquals(proposal.category, "alimentacao");
    }
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("notinha handler: abastecimento completo monta cartão pré-preenchido", async () => {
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
        category: null,
        description: null,
        date: "2026-12-14",
        uncertainFields: [],
      }),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-notinha-1", {
      role: "chat",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    assertEquals(response.status, 200);
    const body = await response.json() as {
      reply: string;
      proposal?: Record<string, unknown>;
    };
    assert(body.reply.includes("Ó, li aqui: abastecimento"));
    assert(body.reply.includes("150 litros"));
    assert(body.reply.includes("posto Graal"));
    assert(body.reply.includes("14/12/2026"));
    assert(body.reply.includes("confirma que eu lanço"));
    assert(!body.reply.includes("comprovante temporário"));
    assertEquals(body.proposal?.kind, "abastecimento");
    assertEquals(body.proposal?.value, 700);
    assertEquals(body.proposal?.liters, 150);
    assertEquals(body.proposal?.station, "Graal");
    assertEquals(body.proposal?.date, "2026-12-14");
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

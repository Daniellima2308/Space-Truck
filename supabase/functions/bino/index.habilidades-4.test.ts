// Testes do Bino — habilidades (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  PROPOSAL_CTX,
  binoChatRequest,
  geminiOk,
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
  checkVoiceRateLimit,
  clearVoiceCacheForTests,
  extractFullTank,
  handleRequest,
  launchFlow,
  proposalFromDraft,
  refundVoiceRateLimit,
  resetRateLimits,
  resolveVoicePlan,
  synthesizeSpeech,
  validateProposalInput,
  voiceDailyLimit,
  voiceProviderOrder,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("voz: plano resolve por flag e limite grátis é menor", () => {
  const restoreEnv = setFallbackEnv({
    BINO_VOICE_COMMAND_USER_IDS: "user-command",
    BINO_VOICE_ORBIT_USER_IDS: "user-orbit",
  });
  try {
    assertEquals(resolveVoicePlan("user-command"), "command");
    assertEquals(resolveVoicePlan("user-orbit"), "orbit");
    assertEquals(resolveVoicePlan("qualquer"), "gratis");
    assertEquals(voiceProviderOrder("command"), ["qwen", "faber"]);
    assertEquals(voiceProviderOrder("orbit"), ["faber"]);
    assert(voiceDailyLimit("gratis") < voiceDailyLimit("orbit"));
    assert(voiceDailyLimit("command") > voiceDailyLimit("orbit"));
  } finally {
    restoreEnv();
  }
});

Deno.test("voz: Command sem GPU cai pra faber, nunca mudo", async () => {
  clearVoiceCacheForTests();
  const restoreEnv = setFallbackEnv({ ...VOICE_ENV });
  const { calls, restore } = stubFetch({
    "qwen.exemplo.modal.run": () => httpError(503),
    "faber.exemplo.run.app": () => voiceServiceOk(),
  });
  try {
    const result = await synthesizeSpeech("Opa!", "command");
    assertEquals(result.ok, true);
    assertEquals(result.audio?.voice, "faber");
    assertEquals(calls.length, 2);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("voz: frase repetida vem do cache sem gerar de novo", async () => {
  clearVoiceCacheForTests();
  const restoreEnv = setFallbackEnv({ ...VOICE_ENV });
  const { calls, restore } = stubFetch({
    "faber.exemplo.run.app": () => voiceServiceOk(),
  });
  try {
    const first = await synthesizeSpeech("Tá tudo certo por aqui.", "orbit");
    const second = await synthesizeSpeech("Tá tudo certo por aqui.", "orbit");
    assertEquals(first.ok, true);
    assertEquals(second.cached, true);
    assertEquals(calls.length, 1);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("voz: serviço não ligado é erro honesto de configuração", async () => {
  clearVoiceCacheForTests();
  const restoreEnv = setFallbackEnv({});
  try {
    const result = await synthesizeSpeech("Opa!", "gratis");
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "voz_configuracao");
  } finally {
    restoreEnv();
  }
});

Deno.test("voz: falha do serviço não é definitiva e cota tem teto", async () => {
  resetRateLimits();
  clearVoiceCacheForTests();
  const restoreEnv = setFallbackEnv({ ...VOICE_ENV });
  const { restore } = stubFetch({
    "faber.exemplo.run.app": () => httpError(503),
  });
  try {
    const result = await synthesizeSpeech("Opa!", "orbit");
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "voz_indisponivel");
    assertEquals(result.definitive, false);
  } finally {
    restore();
    restoreEnv();
  }
  assert(checkVoiceRateLimit("usuario-voz", { voiceLimit: 2 }).allowed);
  assert(checkVoiceRateLimit("usuario-voz", { voiceLimit: 2 }).allowed);
  assertEquals(
    checkVoiceRateLimit("usuario-voz", { voiceLimit: 2 }).allowed,
    false,
  );
  refundVoiceRateLimit("usuario-voz");
  assert(checkVoiceRateLimit("usuario-voz", { voiceLimit: 2 }).allowed);
});

Deno.test("voz handler: Ouvir sem serviço devolve erro honesto e estorna cota", async () => {
  resetRateLimits();
  clearVoiceCacheForTests();
  const restoreEnv = setFallbackEnv({});
  try {
    const response = await handleRequest(binoChatRequest("usuario-voz-limite", {
      action: "falar_resposta",
      text: "Tá tudo certo por aqui, parceiro.",
    }));
    assertEquals(response.status, 502);
    const body = await response.json() as { reasonCode?: string };
    assertEquals(body.reasonCode, "voz_configuracao");
    assert(checkVoiceRateLimit("usuario-voz-limite", { voiceLimit: 1 }).allowed);
  } finally {
    restoreEnv();
  }
});

Deno.test("voz handler: mandou áudio, resposta volta com voz e transcrição", async () => {
  resetRateLimits();
  clearVoiceCacheForTests();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste", ...VOICE_ENV });
  const restoreSupabase = setSupabaseEnv();
  let geminiCalls = 0;
  const { restore } = stubFetch({
    ...semDadosHandlers(),
    "faber.exemplo.run.app": () => voiceServiceOk(),
    "generativelanguage.googleapis.com": (call) => {
      geminiCalls += 1;
      // 1ª chamada transcreve, 2ª responde.
      return geminiCalls === 1
        ? geminiOk("Tem blitz na BR-101?")
        : geminiOk("Tá tudo certo por aqui, parceiro.");
    },
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-voz-1", {
      role: "chat",
      audio: { data: "AAAA", mimeType: "audio/webm" },
    }));
    const body = await response.json() as {
      reply?: string;
      transcript?: string;
      voiceAudio?: { mimeType?: string; voice?: string };
    };
    assertEquals(body.transcript, "Tem blitz na BR-101?");
    assert(body.reply?.includes("Tá tudo certo"));
    assertEquals(body.voiceAudio?.mimeType, "audio/wav");
    assertEquals(body.voiceAudio?.voice, "faber");
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("voz+habilidades: áudio pedindo resumo volta falado, com transcrição", async () => {
  resetRateLimits();
  clearVoiceCacheForTests();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste", ...VOICE_ENV });
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({
    ...semDadosHandlers(),
    "faber.exemplo.run.app": () => voiceServiceOk(),
    "generativelanguage.googleapis.com": () => geminiOk("Como tá minha viagem?"),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-voz-resumo", {
      role: "chat",
      audio: { data: "AAAA", mimeType: "audio/webm" },
    }));
    const body = await response.json() as {
      reply?: string;
      transcript?: string;
      summary?: unknown;
      voiceAudio?: { mimeType?: string; voice?: string };
    };
    // Sem viagem aberta o resumo determinístico responde — e, como
    // ele mandou áudio, a resposta volta falada junto.
    assertEquals(body.transcript, "Como tá minha viagem?");
    assert(body.reply?.includes("Não achei viagem aberta"));
    assertEquals(body.summary, undefined);
    assertEquals(body.voiceAudio?.mimeType, "audio/wav");
    assertEquals(body.voiceAudio?.voice, "faber");
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("tanque: cartão nasce sem assumir cheio nem parcial", () => {
  // Sem dizer: o cartão nasce com tanque e km vazios, sem assumir.
  const flow = launchFlow(
    "lança abastecimento de 700 reais, 150 litros no posto Graal",
    [],
  );
  assertEquals(flow.kind, "complete");
  if (flow.kind === "complete") {
    assertEquals(flow.draft.fullTank, undefined);
    assertEquals(flow.draft.kmCurrent, undefined);
  }
  const history = [
    {
      role: "user" as const,
      text: "lança abastecimento de 700 reais, 150 litros no posto Graal",
    },
    {
      role: "bino" as const,
      text: "Foi tanque cheio ou parcial? Preciso saber pra média fechar certo.",
    },
  ];
  const parcial = launchFlow("foi parcial, km 100900", history);
  assertEquals(parcial.kind, "complete");
  if (parcial.kind === "complete") {
    assertEquals(
      proposalFromDraft(parcial.draft, PROPOSAL_CTX)?.fullTank,
      false,
    );
  }
  const cheio = launchFlow("tanque cheio, km 100900", history);
  assertEquals(cheio.kind, "complete");
  if (cheio.kind === "complete") {
    assertEquals(proposalFromDraft(cheio.draft, PROPOSAL_CTX)?.fullTank, true);
  }
  // "não sei" não assume nada: cartão sem tanque marcado.
  const naoSei = launchFlow("não sei", history);
  assertEquals(naoSei.kind, "complete");
  if (naoSei.kind === "complete") {
    assertEquals(naoSei.draft.fullTank, undefined);
  }
  // Negação nunca vira cheio.
  assertEquals(extractFullTank("nao foi tanque cheio"), false);
  assertEquals(extractFullTank("enchi o tanque"), true);
  assertEquals(extractFullTank("abasteci 700 reais"), undefined);
  // Confirmação sem o campo é recusada no servidor.
  assertEquals(
    validateProposalInput({
      kind: "abastecimento",
      idempotencyKey: PROPOSAL_CTX.idempotencyKey,
      tripId: PROPOSAL_CTX.tripId,
      value: 700,
      liters: 150,
      date: "2026-12-15",
    }).ok,
    false,
  );
});

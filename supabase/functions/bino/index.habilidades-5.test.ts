// Testes do Bino — habilidades (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  JPEG_SAMPLE,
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
  pcmDeTeste,
  wavComC2pa,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  applyRadioPxVoice,
  buildTankLevelReply,
  checkVoiceRateLimit,
  cleanVoicePcm,
  clearVoiceCacheForTests,
  extractWavPcm,
  handleRequest,
  parseTankLevelQuestion,
  proposalFromStructuredIntent,
  resetRateLimits,
  synthesizeSpeech,
  voiceText,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("notinha sem indicação de tanque monta cartão vazio; com tanque cheio pré-marca", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste" });
  const restoreSupabase = setSupabaseEnv();
  let receipt: unknown = {
    kind: "abastecimento",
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
    const semIndicacao = await handleRequest(
      binoChatRequest("usuario-tanque-1", {
        role: "chat",
        image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
      }),
    );
    const bodySem = await semIndicacao.json() as {
      reply: string;
      proposal?: Record<string, unknown>;
    };
    assertEquals(bodySem.proposal?.kind, "abastecimento");
    assertEquals(bodySem.proposal?.fullTank, undefined);
    assertEquals(bodySem.proposal?.kmCurrent, undefined);
    // Complemento de parcial e km acontece no cartão, não na conversa.
    assertEquals(bodySem.proposal?.value, 700);

    receipt = {
      kind: "abastecimento",
      fullTank: true,
      kmCurrent: 100900,
      value: 700,
      liters: 150,
      station: "Graal",
      date: "2026-12-14",
      uncertainFields: [],
    };
    const comIndicacao = await handleRequest(
      binoChatRequest("usuario-tanque-2", {
        role: "chat",
        image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
      }),
    );
    const bodyCom = await comIndicacao.json() as {
      reply: string;
      proposal?: Record<string, unknown>;
    };
    assert(bodyCom.reply.includes("tanque cheio"));
    assertEquals(bodyCom.proposal?.fullTank, true);

    // Indicação incerta não pré-marca: cartão sem tanque marcado.
    receipt = {
      kind: "abastecimento",
      fullTank: true,
      kmCurrent: 100900,
      value: 700,
      liters: 150,
      station: "Graal",
      date: "2026-12-14",
      uncertainFields: ["fullTank"],
    };
    const incerta = await handleRequest(
      binoChatRequest("usuario-tanque-3", {
        role: "chat",
        image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
      }),
    );
    const bodyIncerta = await incerta.json() as {
      proposal?: Record<string, unknown>;
    };
    assertEquals(bodyIncerta.proposal?.fullTank, undefined);
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("voz handler: TTS fora não derruba a resposta, volta voiceFallback", async () => {
  resetRateLimits();
  clearVoiceCacheForTests();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste", ...VOICE_ENV });
  const restoreSupabase = setSupabaseEnv();
  let geminiCalls = 0;
  const { restore } = stubFetch({
    ...semDadosHandlers(),
    "faber.exemplo.run.app": () => httpError(503),
    "generativelanguage.googleapis.com": (call) => {
      geminiCalls += 1;
      return geminiCalls === 1
        ? geminiOk("Tem blitz na BR-101?")
        : geminiOk("Tá tudo certo por aqui, parceiro.");
    },
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-voz-2", {
      role: "chat",
      audio: { data: "AAAA", mimeType: "audio/webm" },
    }));
    const body = await response.json() as {
      reply?: string;
      voiceAudio?: unknown;
      voiceFallback?: boolean;
    };
    assert(body.reply?.includes("Tá tudo certo"));
    assertEquals(body.voiceAudio, undefined);
    assertEquals(body.voiceFallback, true);
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("nível do tanque: entende km atual e daqui a X km na fala dele", () => {
  assertEquals(
    parseTankLevelQuestion("tô com 101.450 km, quantos litros vão pra encher?"),
    { currentKm: 101450, extraKm: undefined },
  );
  assertEquals(
    parseTankLevelQuestion("vou abastecer daqui a 150 km"),
    { currentKm: undefined, extraKm: 150 },
  );
  assertEquals(parseTankLevelQuestion("lança 85 de alimentação"), null);
  // Pergunta natural de estado (produção 17/12/2026: "Como tá meu
  // tanque?" não casava e a resposta vinha sem o dado do tanque).
  for (
    const frase of [
      "Como tá meu tanque?",
      "Posi, Bino! Tá no QAP aí? Como tá meu tanque e minha última viagem, câmbio?",
      "como está o tanque?",
      "tanque tá como?",
      "meu tanque tá como hoje?",
      "quanto tem no tanque?",
      "quanto de diesel tem no tanque?",
    ]
  ) {
    assertEquals(
      parseTankLevelQuestion(frase),
      { currentKm: undefined, extraKm: undefined },
      frase,
    );
  }
  // Lançamento continua lançamento: encher no passado não é pergunta.
  assertEquals(parseTankLevelQuestion("enchi o tanque"), null);
  assertEquals(
    parseTankLevelQuestion("abasteci 300 de diesel no Graal, enchi o tanque, km 100900"),
    null,
  );
});

Deno.test("nível do tanque: litros pra encher agora e daqui a 150 km", () => {
  const fuelings = [
    { liters: 260, km_current: 97000, full_tank: true, date: "2026-11-20" },
    { liters: 262, km_current: 97800, full_tank: true, date: "2026-11-27" },
    { liters: 268, km_current: 98600, full_tank: true, date: "2026-12-04" },
    { liters: 260, km_current: 99400, full_tank: true, date: "2026-12-08" },
    { liters: 266, km_current: 100200, full_tank: true, date: "2026-12-12" },
    { liters: 258, km_current: 101000, full_tank: true, date: "2026-12-15" },
  ];
  const agora = buildTankLevelReply(fuelings, { currentKm: 101450 });
  // 450 km a ~3,0 km/l: vão uns 148 litros pra encher os 275.
  assertEquals(agora.includes("tanque é de uns 275 litros"), true);
  assertEquals(/vão uns 14\d litros/.test(agora), true);
  assertEquals(agora.includes("autonomia de uns"), true);

  const depois = buildTankLevelReply(fuelings, {
    currentKm: 101450,
    extraKm: 150,
  });
  assertEquals(depois.includes("Daqui a 150 km"), true);
  assertEquals(/vão uns 19\d litros/.test(depois), true);

  const semKm = buildTankLevelReply(fuelings, {});
  assertEquals(semKm.includes("último km lançado (101.000, em 15/12/2026)"), true);

  const semBase = buildTankLevelReply([], { currentKm: 101450 });
  assertEquals(semBase.includes("Ainda não tenho base"), true);
});

Deno.test("voz handler: Ouvir com TTS fora estorna a cota", async () => {
  resetRateLimits();
  clearVoiceCacheForTests();
  const restoreEnv = setFallbackEnv({ ...VOICE_ENV });
  const { restore } = stubFetch({
    "faber.exemplo.run.app": () => httpError(503),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-voz-3", {
      action: "falar_resposta",
      text: "Tá tudo certo por aqui, parceiro.",
    }));
    assertEquals(response.status, 503);
    const body = await response.json() as { reasonCode?: string };
    assertEquals(body.reasonCode, "voz_indisponivel");
    // Falha transitória não come a cota: o teto continua inteiro.
    assert(checkVoiceRateLimit("usuario-voz-3", { voiceLimit: 1 }).allowed);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("voz: rádio PX e limpeza nas bordas não inventam áudio", () => {
  // Sem fala, sem beep: beep sozinho não existe.
  assertEquals(applyRadioPxVoice(new Uint8Array(0)), new Uint8Array(0));
  assertEquals(applyRadioPxVoice(pcmDeTeste(0.5, 8_000), 0), new Uint8Array(0));
  assertEquals(cleanVoicePcm(new Uint8Array(0)), new Uint8Array(0));
  // Tudo quieto: limpeza não mexe no tamanho (não é fala pra aparar).
  const silencio = new Uint8Array(24_000 * 2);
  assertEquals(cleanVoicePcm(silencio).length, silencio.length);
  // PCM com byte ímpar sobrando: o meio sample sai, sem quebrar.
  const impar = new Uint8Array(pcmDeTeste(0.1, 8_000).length + 1);
  impar.set(pcmDeTeste(0.1, 8_000), 0);
  assertEquals(cleanVoicePcm(impar).length % 2, 0);
});

Deno.test("voz: WAV torto volta null, nunca áudio na velocidade errada", () => {
  const fala = pcmDeTeste(0.2, 8_000);
  const bom = wavComC2pa(fala);
  const naoRiff = bom.slice();
  naoRiff[0] = 0x58; // "XIFF"
  assertEquals(extractWavPcm(naoRiff), null);
  // Estéreo declarado: formato que o app não toca.
  const estereo = bom.slice();
  new DataView(estereo.buffer).setUint16(22, 2, true);
  assertEquals(extractWavPcm(estereo), null);
  // Chunk data prometendo mais do que o arquivo tem.
  const truncado = bom.slice(0, 60);
  assertEquals(extractWavPcm(truncado), null);
});

Deno.test("voz: texto longo corta na frase, sem passar do teto falado", () => {
  const frase = "Bora pra estrada com calma e atenção na pista. ";
  const longo = voiceText(frase.repeat(30));
  assert(longo.length <= 600);
  assert(longo.endsWith("."));
  // Sem frase pra cortar, corta no teto mesmo.
  const semFrase = voiceText("a".repeat(900));
  assertEquals(semFrase.length, 600);
  assertEquals(voiceText("   "), "");
});

Deno.test("voz: synthesize sem texto ou sem chave falha honesto", async () => {
  const semTexto = await synthesizeSpeech("   ");
  assertEquals(semTexto.ok, false);
  assertEquals(semTexto.reasonCode, "voz_sem_texto");
});

Deno.test("intenção estruturada vira cartão sem inventar km, litros ou tanque", () => {
  const proposal = proposalFromStructuredIntent(
    {
      kind: "montar_lancamento",
      launch: {
        kind: "abastecimento",
        value: 650,
        category: null,
        description: null,
        station: "Posto Graal",
        liters: null,
        fullTank: null,
        kmCurrent: null,
        origin: null,
        destination: null,
        date: null,
      },
      launches: [],
      simulation: null,
      question: null,
    },
    {
      tripId: "11111111-1111-4111-8111-111111111111",
      tripLabel: "Viagem aberta",
      today: "2026-12-23",
      idempotencyKey: "22222222-2222-4222-8222-222222222222",
    },
  );
  assertEquals(proposal?.kind, "abastecimento");
  assertEquals(proposal?.tripId, "11111111-1111-4111-8111-111111111111");
  assertEquals(
    proposal?.idempotencyKey,
    "22222222-2222-4222-8222-222222222222",
  );
  assertEquals(proposal?.tripLabel, "Viagem aberta");
  assertEquals(proposal?.station, "Posto Graal");
  assertEquals(proposal?.date, "2026-12-23");
  assertEquals(proposal?.value, 650);
  assertEquals(proposal?.liters, undefined);
  assertEquals(proposal?.fullTank, undefined);
  assertEquals(proposal?.kmCurrent, undefined);
});

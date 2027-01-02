// Testes do Bino — habilidades (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  JPEG_SAMPLE,
  PROPOSAL_CTX,
  binoChatRequest,
  geminiOk,
  jsonOk,
  semDadosHandlers,
  setFallbackEnv,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  SKILL_VEHICLE_1,
  VOICE_ENV,
  pcmDeTeste,
  voiceServiceOk,
  wavComC2pa,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  PX_CLOSE_BEEP_DURATION_MS,
  PX_CLOSE_BEEP_FREQUENCY_HZ,
  PX_CLOSING_PAUSE_MS,
  PX_OPENING_MS,
  PX_OPENING_PAUSE_MS,
  PX_OPEN_BEEP_FREQUENCY_HZ,
  applyRadioPxVoice,
  cleanVoicePcm,
  clearVoiceCacheForTests,
  extractWavPcm,
  handleRequest,
  resetRateLimits,
  synthesizeSpeech,
  voiceText,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("habilidades handler: 'abre uma viagem' durante coleta interrompe com aviso", async () => {
  resetRateLimits();
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({
    "vehicles?": () => jsonOk([SKILL_VEHICLE_1]),
    "trips?": () => jsonOk([]),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-hab-3", {
      role: "chat",
      message: "abre uma viagem",
      history: [
        { role: "user", text: "Lança uma despesa" },
        { role: "bino", text: "Bora lançar essa despesa. Quanto foi?" },
      ],
    }));
    const body = await response.json() as {
      reply: string;
      skillProposal?: Record<string, unknown>;
      proposal?: unknown;
    };
    // Precedência: pedido explícito novo vence a coleta em andamento
    // (não vira "valor" nem descrição do lançamento), com aviso de
    // que o rascunho ficou de lado.
    assertEquals(body.skillProposal?.vehicleId, SKILL_VEHICLE_1.id);
    assertEquals(body.proposal, undefined);
    assert(body.reply.includes("Deixei aquele lançamento pra depois"));
  } finally {
    restore();
    restoreSupabase();
  }
});

Deno.test("habilidades handler: resumo devolve summary e fala sem repetir números", async () => {
  resetRateLimits();
  const restoreSupabase = setSupabaseEnv();
  const { calls, restore } = stubFetch({
    "trips?": () =>
      jsonOk([{
        id: PROPOSAL_CTX.tripId,
        vehicle_id: SKILL_VEHICLE_1.id,
        status: "open",
        estimated_distance: 1000,
        created_at: "2026-12-14T10:00:00Z",
      }]),
    "vehicles?": () => jsonOk([SKILL_VEHICLE_1]),
    "freights?": () =>
      jsonOk([{
        origin: "Osório",
        destination: "São Paulo",
        km_initial: 100000,
        km_final: 101000,
        gross_value: 5000,
        commission_value: 850,
      }]),
    "expenses?": () => jsonOk([{ category: "pedagio", value: 200 }]),
    "fuelings?": () =>
      jsonOk([{
        station: "Graal",
        total_value: 500,
        liters: 100,
        average: 10,
        full_tank: true,
      }]),
    "maintenance_services?": () => jsonOk([]),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-hab-4", {
      role: "chat",
      message: "como tá indo?",
    }));
    assertEquals(response.status, 200);
    const body = await response.json() as {
      reply: string;
      summary?: Record<string, unknown>;
    };
    assertEquals(body.summary?.tripLabel, "Osório → São Paulo");
    assertEquals(body.summary?.balance, 3450);
    // Média do average gravado (10), e a leitura pede average/full_tank.
    assertEquals(body.summary?.averageKmPerLiter, 10);
    const fuelingCall = calls.find((call) => call.url.includes("fuelings?"));
    assert(fuelingCall !== undefined);
    assert(fuelingCall.url.includes("average"));
    assert(fuelingCall.url.includes("full_tank"));
    // Timeline da média: lê id, km_current e date pra ordenar igual ao app.
    assert(fuelingCall.url.includes("select=id,"));
    assert(fuelingCall.url.includes("km_current"));
    assert(fuelingCall.url.includes("date"));
    assert(!body.reply.includes("5.000"));
    assert(!body.reply.includes("4.300"));
  } finally {
    restore();
    restoreSupabase();
  }
});

Deno.test("habilidades handler: resumo sem viagem orienta e oferece abrir", async () => {
  resetRateLimits();
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({ ...semDadosHandlers() });
  try {
    const response = await handleRequest(binoChatRequest("usuario-hab-5", {
      role: "chat",
      message: "resumo da viagem",
    }));
    const body = await response.json() as {
      reply: string;
      summary?: unknown;
    };
    assertEquals(body.summary, undefined);
    assert(body.reply.includes("Não achei viagem aberta"));
    assert(body.reply.includes("abre uma viagem"));
  } finally {
    restore();
    restoreSupabase();
  }
});

Deno.test("habilidades handler: legenda de foto não dispara habilidade", async () => {
  resetRateLimits();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-de-teste" });
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({
    ...semDadosHandlers(),
    "generativelanguage.googleapis.com": () =>
      geminiOk("Vi tua foto, tá tudo certo nela."),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-hab-6", {
      role: "chat",
      message: "abre uma viagem",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    assertEquals(response.status, 200);
    const body = await response.json() as {
      reply: string;
      skillProposal?: unknown;
      summary?: unknown;
    };
    assertEquals(body.skillProposal, undefined);
    assertEquals(body.summary, undefined);
    assert(body.reply.includes("Vi sua foto"));
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("voz: WAV com chunk extra sai só com a fala, sem ruído no final", async () => {
  const fala = pcmDeTeste(0.5, 8_000);
  const extracted = extractWavPcm(wavComC2pa(fala));
  assertEquals(extracted?.sampleRate, 24_000);
  assertEquals(extracted?.pcm, fala);
  assertEquals(extractWavPcm(new Uint8Array([1, 2, 3])), null);

  clearVoiceCacheForTests();
  const restoreEnv = setFallbackEnv({ ...VOICE_ENV });
  const { restore } = stubFetch({
    "faber.exemplo.run.app": () =>
      new Response(wavComC2pa(fala).buffer as ArrayBuffer, {
        status: 200,
        headers: { "Content-Type": "audio/wav" },
      }),
  });
  try {
    const result = await synthesizeSpeech("Opa, e aí? Bora pra estrada.");
    assertEquals(result.ok, true);
    assertEquals(result.audio?.voice, "faber");
    assertEquals(result.audio?.durationSeconds, 1.2);
    const decoded = atob(result.audio!.data);
    const beepBytes = Math.round(
      (24_000 *
        (PX_OPENING_MS + PX_OPENING_PAUSE_MS + PX_CLOSING_PAUSE_MS +
          PX_CLOSE_BEEP_DURATION_MS)) / 1_000,
    ) * 2;
    assertEquals(decoded.length, 44 + fala.length + beepBytes);
    assertEquals(decoded.includes("C2PA"), false);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("voz: limpeza apara silêncio do final e faz fade sem cortar fala", () => {
  const fala = pcmDeTeste(0.5, 8_000);
  const silencio = new Uint8Array(24_000 * 2); // 1s quieto
  const comCauda = new Uint8Array(fala.length + silencio.length);
  comCauda.set(fala, 0);
  const limpo = cleanVoicePcm(comCauda);
  // 0,5s de fala + 0,1s de folga; o resto do silêncio sai.
  assertEquals(limpo.length, Math.round(24_000 * 0.6) * 2);
  const view = new DataView(limpo.buffer, limpo.byteOffset, limpo.length);
  assertEquals(view.getInt16(0, true), 0);
  assertEquals(view.getInt16(limpo.length - 2, true), 0);
  // Fala até o último sample: nada é aparado, só o fade das pontas.
  const ateOFim = cleanVoicePcm(pcmDeTeste(1, 8_000));
  assertEquals(ateOFim.length, 24_000 * 2);
});

Deno.test("voz: rádio PX leve com beep de abertura e fechamento estilo Baofeng", () => {
  // Fala de teste em 440 Hz (tom de voz), não o alternado de Nyquist
  // do pcmDeTeste, que o passa-baixa do rádio cortaria inteiro.
  const fala = new Uint8Array(24_000);
  const falaView = new DataView(fala.buffer);
  for (let i = 0; i < 12_000; i += 1) {
    falaView.setInt16(
      i * 2,
      Math.round(8_000 * Math.sin((2 * Math.PI * 440 * i) / 24_000)),
      true,
    );
  }
  const comRadio = applyRadioPxVoice(fala, 24_000);
  const ms = (value: number) => Math.round((24_000 * value) / 1_000);
  const openingSamples = ms(PX_OPENING_MS);
  const speechStart = openingSamples + ms(PX_OPENING_PAUSE_MS);
  const falaSamples = fala.length / 2;
  const closingStart = speechStart + falaSamples + ms(PX_CLOSING_PAUSE_MS);
  const closingSamples = ms(PX_CLOSE_BEEP_DURATION_MS);
  // Duração exata: abertura + pausa + fala + pausa + fechamento.
  assertEquals(comRadio.length, (closingStart + closingSamples) * 2);
  const view = new DataView(comRadio.buffer, comRadio.byteOffset, comRadio.length);
  const sample = (index: number) => view.getInt16(index * 2, true);
  const rms = (start: number, count: number) => {
    let sum = 0;
    for (let i = 0; i < count; i += 1) sum += sample(start + i) ** 2;
    return Math.sqrt(sum / count);
  };
  const cycles = (start: number, count: number) => {
    let total = 0;
    for (let i = 1; i < count; i += 1) {
      if (sample(start + i - 1) < 0 && sample(start + i) >= 0) total += 1;
    }
    return total;
  };
  // Abertura: clique de PTT no começo e DOIS pips de ~2.300 Hz
  // separados por silêncio — o beep do começo que faltava na leve.
  assert(rms(0, ms(50)) > 200);
  const pip1 = ms(100);
  const pipSamples = ms(90);
  assert(rms(pip1, pipSamples) > 5_000);
  assert(rms(ms(190), ms(60)) < 100);
  assert(rms(ms(250), pipSamples) > 5_000);
  const expectedOpenCycles = (PX_OPEN_BEEP_FREQUENCY_HZ * 90) / 1_000;
  assert(Math.abs(cycles(pip1, pipSamples) - expectedOpenCycles) <= 3);
  // Pausa limpa entre a abertura e a fala.
  assertEquals(rms(openingSamples, ms(PX_OPENING_PAUSE_MS)), 0);
  // A fala mantém a duração e continua audível com o efeito leve.
  assert(rms(speechStart, falaSamples) > 1_000);
  // Pausa limpa antes do fechamento, que nasce e morre sem clique.
  assertEquals(rms(closingStart - ms(PX_CLOSING_PAUSE_MS), ms(PX_CLOSING_PAUSE_MS)), 0);
  assertEquals(sample(closingStart), 0);
  assertEquals(sample(closingStart + closingSamples - 1), 0);
  let peak = 0;
  for (let i = 0; i < closingSamples; i += 1) {
    peak = Math.max(peak, Math.abs(sample(closingStart + i)));
  }
  // Audível na cabine, sem estourar o fundo de escala.
  assert(peak > 10_000 && peak < 20_000);
  // Tom de fechamento na frequência medida do Baofeng (~1.805 Hz).
  const expectedCloseCycles =
    (PX_CLOSE_BEEP_FREQUENCY_HZ * PX_CLOSE_BEEP_DURATION_MS) / 1_000;
  assert(Math.abs(cycles(closingStart, closingSamples) - expectedCloseCycles) <= 3);
  // Sem fala, sem beep solto; outra taxa escala tudo junto.
  assertEquals(applyRadioPxVoice(new Uint8Array(0), 24_000).length, 0);
  const totalMs = PX_OPENING_MS + PX_OPENING_PAUSE_MS + PX_CLOSING_PAUSE_MS +
    PX_CLOSE_BEEP_DURATION_MS;
  assertEquals(
    applyRadioPxVoice(fala, 16_000).length,
    fala.length + Math.round((16_000 * totalMs) / 1_000) * 2,
  );
});

Deno.test("voz: texto falado sai sanitizado e sem markdown", () => {
  const spoken = voiceText("**Opa!** Teu CPF 123.456.789-09 e a placa ABC1D23 não vão pra fala.");
  assert(!spoken.includes("123.456.789-09"));
  assert(!spoken.includes("ABC1D23"));
  assert(!spoken.includes("*"));
});

Deno.test("voz: grátis e Orbit usam faber, Command usa Qwen", async () => {
  clearVoiceCacheForTests();
  const restoreEnv = setFallbackEnv({ ...VOICE_ENV });
  const { calls, restore } = stubFetch({
    "faber.exemplo.run.app": () => voiceServiceOk(),
    "qwen.exemplo.modal.run": () => voiceServiceOk(),
  });
  try {
    const gratis = await synthesizeSpeech("Opa, e aí? Bora pra estrada.", "gratis");
    assertEquals(gratis.audio?.voice, "faber");
    assertEquals(gratis.audio?.plan, "gratis");
    const orbit = await synthesizeSpeech("Segue o trecho, parceiro.", "orbit");
    assertEquals(orbit.audio?.voice, "faber");
    const command = await synthesizeSpeech("Opa, e aí? Bora pra estrada.", "command");
    assertEquals(command.audio?.voice, "qwen-faber");
    assertEquals(command.audio?.provider, "qwen");
    assertEquals(calls.length, 3);
    assert(calls[0].url.includes("faber.exemplo"));
    assert(calls[2].url.includes("qwen.exemplo"));
    assertEquals(calls[0].body.text, "Opa, e aí? Bora pra estrada.");
    assert(atob(gratis.audio!.data).startsWith("RIFF"));
  } finally {
    restore();
    restoreEnv();
  }
});

// Testes do Bino — coleta guiada (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  GIF_SAMPLE,
  JPEG_SAMPLE,
  PNG_SAMPLE,
  PROPOSAL_CTX,
  WEBP_SAMPLE,
} from "./index.test-helpers-fetch.ts";
import {
  BINO_APP_MAP,
  BINO_PERSONA_BASE,
  SUPPORTED_IMAGE_MIME_TYPES,
  chatCommandReply,
  isLaunchIntent,
  launchFlow,
  proposalFromDraft,
  validateBinoBody,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

// ---------------------------------------------------------------------------
// Coleta guiada (falas exatas do vídeo de 2026-12-15)
// ---------------------------------------------------------------------------

Deno.test("coleta: 'lança uma despesa' pergunta o valor, não cai no cérebro", () => {
  const flow = launchFlow("Lança uma despesa", []);
  assertEquals(flow.kind, "question");
  if (flow.kind === "question") {
    assertEquals(flow.reply, "Bora lançar essa despesa. Quanto foi?");
  }
});

Deno.test("coleta: despesa em pedaços monta o cartão", () => {
  const history = [
    { role: "user" as const, text: "Lança uma despesa" },
    { role: "bino" as const, text: "Bora lançar essa despesa. Quanto foi?" },
    { role: "user" as const, text: "85 reais" },
    {
      role: "bino" as const,
      text: "Anotado o valor. Foi gasto com o quê? Pedágio, comida, hotel, manutenção...?",
    },
  ];
  const flow = launchFlow("alimentação", history);
  assertEquals(flow.kind, "complete");
  if (flow.kind === "complete") {
    const proposal = proposalFromDraft(flow.draft, PROPOSAL_CTX);
    assert(proposal !== null);
    assertEquals(proposal.kind, "despesa");
    assertEquals(proposal.value, 85);
    assertEquals(proposal.category, "alimentacao");
  }
});

Deno.test("coleta: 'lança abastecida pra mim' pergunta o valor e monta o cartão", () => {
  assert(isLaunchIntent("lança abastecida pra mim"));
  const first = launchFlow("Pretendo trocar amanhã, lança abastecida pra mim", []);
  assertEquals(first.kind, "question");
  if (first.kind === "question") {
    assertEquals(first.reply, "Bora lançar esse abastecimento. Quanto deu no total?");
    assertEquals(first.draft.dateOffsetDays, 1);
  }
  const history = [
    { role: "user" as const, text: "Pretendo trocar amanhã, lança abastecida pra mim" },
    { role: "bino" as const, text: "Bora lançar esse abastecimento. Quanto deu no total?" },
    { role: "user" as const, text: "300 reais, 50 litros" },
    {
      role: "bino" as const,
      text: "Em qual posto foi? Se não lembrar, fala \"não sei\" que eu sigo sem.",
    },
  ];
  // Com valor, litros e posto o cartão já nasce; tanque e km ausentes
  // ficam vazios para complementar no cartão, sem interrogatório.
  const card = launchFlow("posto Graal", history);
  assertEquals(card.kind, "complete");
  if (card.kind === "complete") {
    assertEquals(card.draft.fullTank, undefined);
    assertEquals(card.draft.kmCurrent, undefined);
  }
  const flow = launchFlow("100900", [
    ...history,
    { role: "user" as const, text: "posto Graal" },
    {
      role: "bino" as const,
      text: "Foi tanque cheio ou parcial? Preciso saber pra média fechar certo.",
    },
    { role: "user" as const, text: "tanque cheio" },
    {
      role: "bino" as const,
      text: "Qual o km do painel agora? É ele que fecha a média certinha.",
    },
  ]);
  assertEquals(flow.kind, "complete");
  if (flow.kind === "complete") {
    const proposal = proposalFromDraft(flow.draft, PROPOSAL_CTX);
    assert(proposal !== null);
    assertEquals(proposal.kind, "abastecimento");
    assertEquals(proposal.value, 300);
    assertEquals(proposal.liters, 50);
    assertEquals(proposal.station, "Posto Graal");
    assertEquals(proposal.fullTank, true);
    assertEquals(proposal.kmCurrent, 100900);
    // "amanhã" respeitado: hoje do contexto é 2026-12-15.
    assertEquals(proposal.date, "2026-12-16");
  }
});

Deno.test("coleta: 'lança pedágio aí pra mim' pergunta o valor", () => {
  const flow = launchFlow("lança pedágio aí pra mim", []);
  assertEquals(flow.kind, "question");
});

Deno.test("coleta: cancelar no meio encerra sem lançar", () => {
  const history = [
    { role: "user" as const, text: "Lança uma despesa" },
    { role: "bino" as const, text: "Bora lançar essa despesa. Quanto foi?" },
  ];
  const flow = launchFlow("cancela, deixa pra lá", history);
  assertEquals(flow.kind, "cancelled");
});

Deno.test("coleta: conversa antiga não é sequestrada", () => {
  const history = [
    { role: "user" as const, text: "Lança uma despesa" },
    { role: "bino" as const, text: "Beleza, e como tá o bruto hoje?" },
  ];
  assertEquals(launchFlow("85 reais", history).kind, "none");
  assertEquals(launchFlow("como lanço uma despesa?", []).kind, "none");
});

Deno.test("coleta: frete sem rota pergunta origem e destino", () => {
  const first = launchFlow("lança um frete de 5000 reais", []);
  assertEquals(first.kind, "question");
  const history = [
    { role: "user" as const, text: "lança um frete de 5000 reais" },
    { role: "bino" as const, text: "De onde sai esse frete?" },
    { role: "user" as const, text: "Osório" },
    { role: "bino" as const, text: "E vai pra onde?" },
  ];
  const flow = launchFlow("São Paulo", history);
  assertEquals(flow.kind, "complete");
  if (flow.kind === "complete") {
    const proposal = proposalFromDraft(flow.draft, PROPOSAL_CTX);
    assert(proposal !== null);
    assertEquals(proposal.origin, "Osório");
    assertEquals(proposal.destination, "São Paulo");
    assertEquals(proposal.value, 5000);
  }
});

Deno.test("comando do chat: como cancelo o envio tem resposta própria", () => {
  const reply = chatCommandReply("Como cancelo o envio?");
  assert(reply !== null);
  assert(reply.includes("Cancelar envio"));
  assertEquals(chatCommandReply("quanto sobrou na viagem?"), null);
});

Deno.test("prompt: um assunto por vez e mapa sem caminho inventado", () => {
  assert(BINO_PERSONA_BASE.includes("Um assunto por resposta"));
  assert(BINO_PERSONA_BASE.includes("nunca emende alerta de manutenção"));
  assert(BINO_APP_MAP.includes("NÃO é despesa da viagem"));
  assert(BINO_APP_MAP.includes("Despesas → Adicionar despesa"));
});

Deno.test("coleta: número seco nos litros não sobrescreve o total", () => {
  const history = [
    { role: "user" as const, text: "lança abastecimento de 300 reais" },
    {
      role: "bino" as const,
      text: "Quantos litros foram? Se não anotou, fala \"não sei\" que eu sigo sem.",
    },
  ];
  const flow = launchFlow("50", history);
  assertEquals(flow.kind, "complete");
  if (flow.kind === "complete") {
    assertEquals(flow.draft.value, 300);
    assertEquals(flow.draft.liters, 50);
  }
});

Deno.test("coleta: 'não sei' nos litros monta o cartão sem litros", () => {
  const history = [
    { role: "user" as const, text: "lança abastecimento de 300 reais" },
    {
      role: "bino" as const,
      text: "Quantos litros foram? Se não anotou, fala \"não sei\" que eu sigo sem.",
    },
  ];
  const flow = launchFlow("não sei", history);
  assertEquals(flow.kind, "complete");
  if (flow.kind === "complete") {
    assertEquals(flow.draft.value, 300);
    assertEquals(flow.draft.liters, undefined);
  }
});

Deno.test("foto: contrato aceita jpeg, png e webp, com e sem legenda", () => {
  assertEquals([...SUPPORTED_IMAGE_MIME_TYPES], [
    "image/jpeg",
    "image/png",
    "image/webp",
  ]);

  const semLegenda = validateBinoBody({
    role: "chat",
    image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    history: [{ role: "user", text: "Opa" }],
  });
  assert(semLegenda.ok);
  if (semLegenda.ok) {
    assertEquals(semLegenda.text, "");
    assertEquals(semLegenda.image?.mimeType, "image/jpeg");
    assertEquals(semLegenda.image?.data, JPEG_SAMPLE);
    assertEquals(semLegenda.history.length, 1);
    assertEquals(semLegenda.audio, undefined);
  }

  const comLegenda = validateBinoBody({
    role: "chat",
    message: "  Que luz é essa no painel?  ",
    image: { data: PNG_SAMPLE, mimeType: "image/png" },
  });
  assert(comLegenda.ok);
  if (comLegenda.ok) assertEquals(comLegenda.text, "Que luz é essa no painel?");

  const webp = validateBinoBody({
    role: "chat",
    image: { data: WEBP_SAMPLE, mimeType: "image/webp" },
  });
  assert(webp.ok);

  // Nome não oficial do Android e parâmetro depois do ";" normalizam,
  // igual ao áudio com codecs.
  const jpg = validateBinoBody({
    role: "chat",
    image: { data: JPEG_SAMPLE, mimeType: "image/jpg" },
  });
  assert(jpg.ok);
  if (jpg.ok) assertEquals(jpg.image?.mimeType, "image/jpeg");
  const comParametro = validateBinoBody({
    role: "chat",
    image: { data: JPEG_SAMPLE, mimeType: "Image/JPEG; charset=binary" },
  });
  assert(comParametro.ok);
  if (comParametro.ok) assertEquals(comParametro.image?.mimeType, "image/jpeg");
});

Deno.test("foto: fora do chat é imagem_so_no_chat", () => {
  for (const role of ["moderator", "feed", "admin"]) {
    const result = validateBinoBody({
      role,
      message: "olha isso",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    });
    assert(!result.ok, role);
    if (!result.ok) assertEquals(result.reasonCode, "imagem_so_no_chat");
  }
});

Deno.test("foto: formato fora do contrato é imagem_formato_nao_suportado", () => {
  for (const mimeType of ["image/gif", "image/heic", "application/pdf", "", 42, undefined]) {
    const result = validateBinoBody({
      role: "chat",
      image: { data: GIF_SAMPLE, mimeType },
    });
    assert(!result.ok, String(mimeType));
    if (!result.ok) {
      assertEquals(result.reasonCode, "imagem_formato_nao_suportado");
    }
  }
});

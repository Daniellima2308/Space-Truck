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
  SKILL_KEY,
  SKILL_VEHICLE_1,
  SKILL_VEHICLE_2,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  BINO_SKILLS,
  analyzeImage,
  handleRequest,
  isOpenTripIntent,
  isTripSummaryIntent,
  matchVehicleAnswer,
  openTripFlow,
  parseVehicleChoiceQuestion,
  resetRateLimits,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("foto: JSON escalar nunca vaza cru pro motorista", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste" });
  let texto = "null";
  const { restore } = stubFetch({
    "generativelanguage.googleapis.com": () => geminiOk(texto),
  });
  try {
    let result = await analyzeImage({
      data: JPEG_SAMPLE,
      mimeType: "image/jpeg",
    });
    assertEquals(result.ok, true);
    assert(!result.text?.includes("null"));
    assertEquals(result.receipt, null);

    texto = '"É a luz do óleo."';
    result = await analyzeImage({ data: JPEG_SAMPLE, mimeType: "image/jpeg" });
    assertEquals(result.ok, true);
    assertEquals(result.text, "É a luz do óleo.");
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("notinha handler: nome do posto com palavra de categoria não troca o tipo", async () => {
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
    const response = await handleRequest(binoChatRequest("usuario-notinha-19", {
      role: "chat",
      message: "no posto Café da Estrada",
      image: { data: JPEG_SAMPLE, mimeType: "image/jpeg" },
    }));
    const body = await response.json() as {
      proposal?: Record<string, unknown>;
    };
    assertEquals(body.proposal?.kind, "abastecimento");
    assertEquals(body.proposal?.liters, 150);
    assertEquals(body.proposal?.station, "Posto Café da Estrada");
  } finally {
    restore();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("habilidades: catálogo cobre agora e depois, com risco e confirmação", () => {
  const byName = new Map(BINO_SKILLS.map((skill) => [skill.name, skill]));
  for (
    const name of [
      "lancar_despesa",
      "lancar_abastecimento",
      "lancar_frete",
      "abrir_viagem",
      "fechar_viagem",
      "resumo_viagem",
    ]
  ) {
    assertEquals(byName.get(name)?.status, "ativa", name);
  }
  for (
    const name of [
      "consultar_media_nivel",
      "manutencao",
      "veiculos",
      "space_px",
    ]
  ) {
    assertEquals(byName.get(name)?.status, "depois", name);
  }
  for (const skill of BINO_SKILLS) {
    assert(skill.description.length > 10, skill.name);
    assert(["baixo", "medio", "alto"].includes(skill.risk), skill.name);
    // Escrita sempre confirma no cartão; leitura nunca pede confirmação.
    assertEquals(
      skill.requiresConfirmation,
      skill.kind === "escrita",
      skill.name,
    );
  }
  assertEquals(byName.get("abrir_viagem")?.params, ["vehicleId"]);
  assertEquals(byName.get("fechar_viagem")?.params, [
    "tripId",
    "arrivalKm",
    "plannedFreightIds",
  ]);
});

Deno.test("abrir viagem: intenções da fala real disparam, como e negação não", () => {
  for (
    const fala of [
      "abre uma viagem",
      "inicia uma viagem pra mim",
      "quero abrir viagem",
      "começa uma viagem nova",
      "Abre viagem aí pra mim",
      "preciso de uma viagem nova",
      "cria uma viagem",
      "pode abrir uma viagem pra mim?",
      "quero que tu abra uma viagem",
    ]
  ) {
    assert(isOpenTripIntent(fala), fala);
  }
  for (
    const fala of [
      "como abro uma viagem?",
      "como faço pra abrir uma viagem?",
      "onde abre uma viagem?",
      "não quero abrir viagem agora",
      "não abre viagem ainda",
      "abri uma viagem ontem",
      "abre o aplicativo pra mim",
      "a viagem tá aberta?",
    ]
  ) {
    assert(!isOpenTripIntent(fala), fala);
  }
});

Deno.test("resumo: intenções disparam, pergunta específica não é resumo", () => {
  for (
    const fala of [
      "como tá indo",
      "como está a viagem?",
      "resumo da viagem",
      "quanto já gastei",
      "quanto já ganhei nessa viagem?",
      "saldo da viagem",
      "me mostra o resumo",
      "quanto eu já gastei?",
      "quanto gastei na viagem?",
      "quanto já gastei no total?",
    ]
  ) {
    assert(isTripSummaryIntent(fala), fala);
  }
  for (
    const fala of [
      "quanto gastei de pedágio ontem?",
      "quanto gastei com pedágio?",
      "quanto gastei com o pedágio?",
      "quanto gastei no posto?",
      "quanto gastei na comida?",
      "quanto gastei em comida?",
      "quanto gastei em pedágio?",
      "quanto gastei pra comida?",
    "quanto gastei nos pedágios?",
    "quanto gastei nas despesas?",
    "quanto gastei do pedágio?",
    "quanto gastei pro posto?",
      "quanto gastei para comida?",
      "quanto já ganhei com frete?",
      "como vejo o resumo da viagem?",
      "onde fica o resumo?",
      "não quero o resumo da viagem",
      "como tá o tempo na estrada?",
    ]
  ) {
    assert(!isTripSummaryIntent(fala), fala);
  }
});

Deno.test("abrir viagem: sem caminhão orienta cadastrar, sem cartão", () => {
  const flow = openTripFlow("abre uma viagem", [], [], [], SKILL_KEY);
  assertEquals(flow.kind, "info");
  if (flow.kind === "info") assert(flow.reply.includes("Veículos"));
});

Deno.test("abrir viagem: um caminhão livre monta o cartão direto", () => {
  const flow = openTripFlow(
    "inicia uma viagem pra mim",
    [],
    [SKILL_VEHICLE_1],
    [],
    SKILL_KEY,
  );
  assertEquals(flow.kind, "proposal");
  if (flow.kind === "proposal") {
    assertEquals(flow.skillProposal, {
      name: "abrir_viagem",
      idempotencyKey: SKILL_KEY,
      version: 1,
      vehicleId: SKILL_VEHICLE_1.id,
      vehicleLabel: "Scania R450 2021",
    });
  }
});

Deno.test("abrir viagem: único caminhão já com viagem aberta não monta cartão", () => {
  const flow = openTripFlow(
    "abre uma viagem",
    [],
    [SKILL_VEHICLE_1],
    [{ id: PROPOSAL_CTX.tripId, vehicle_id: SKILL_VEHICLE_1.id, status: "open" }],
    SKILL_KEY,
  );
  assertEquals(flow.kind, "info");
  if (flow.kind === "info") {
    assert(flow.reply.includes("já tem uma viagem aberta"));
    assert(flow.reply.includes("Scania R450 2021"));
  }
});

Deno.test("abrir viagem: vários livres pergunta com lista numerada", () => {
  const flow = openTripFlow(
    "quero abrir viagem",
    [],
    [SKILL_VEHICLE_1, SKILL_VEHICLE_2],
    [],
    SKILL_KEY,
  );
  assertEquals(flow.kind, "question");
  if (flow.kind === "question") {
    assert(flow.reply.includes("1) Scania R450 2021"));
    assert(flow.reply.includes("2) Volvo FH 2020"));
    const parsed = parseVehicleChoiceQuestion(flow.reply);
    assertEquals(parsed?.labels, ["Scania R450 2021", "Volvo FH 2020"]);
    assertEquals(parsed?.repeat, false);
  }
});

Deno.test("abrir viagem: escolha por número, ordinal e nome monta o cartão", () => {
  const question = openTripFlow(
    "abre uma viagem",
    [],
    [SKILL_VEHICLE_1, SKILL_VEHICLE_2],
    [],
    SKILL_KEY,
  );
  assertEquals(question.kind, "question");
  if (question.kind !== "question") return;
  const history = [
    { role: "user" as const, text: "abre uma viagem" },
    { role: "bino" as const, text: question.reply },
  ];
  for (
    const [resposta, vehicle] of [
      ["2", SKILL_VEHICLE_2],
      ["o segundo", SKILL_VEHICLE_2],
      ["o Volvo", SKILL_VEHICLE_2],
      ["FH", SKILL_VEHICLE_2],
      ["1", SKILL_VEHICLE_1],
      ["Scania", SKILL_VEHICLE_1],
      ["R450", SKILL_VEHICLE_1],
    ] as const
  ) {
    const flow = openTripFlow(
      resposta,
      history,
      [SKILL_VEHICLE_1, SKILL_VEHICLE_2],
      [],
      SKILL_KEY,
    );
    assertEquals(flow.kind, "proposal", resposta);
    if (flow.kind === "proposal") {
      assertEquals(flow.skillProposal.vehicleId, vehicle.id, resposta);
    }
  }
  // Nome ambíguo entre dois do mesmo modelo nunca chuta.
  assertEquals(
    matchVehicleAnswer("Scania", ["Scania R450 2021", "Scania P360 2019"]),
    null,
  );
  assertEquals(matchVehicleAnswer("3", ["Scania R450 2021", "Volvo FH 2020"]), null);
});

// Testes do Bino — lote simulacao (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  BATCH_ID,
  BATCH_ITEM_1,
  BATCH_ITEM_2,
  BATCH_TRIP_ID,
  batchIntent,
  structuredLaunch,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  batchFromStructuredIntent,
  proposalFromStructuredIntent,
  proposalsFromStructuredIntent,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("lote: um item é cartão simples, vários viram batchProposal", () => {
  const context = {
    tripId: BATCH_TRIP_ID,
    tripLabel: "Viagem aberta",
    today: "2026-12-24",
    batchIdempotencyKey: BATCH_ID,
    idempotencyKeys: [BATCH_ITEM_1, BATCH_ITEM_2],
  };
  const single = batchIntent([structuredLaunch()]);
  assertEquals(proposalsFromStructuredIntent(single, context)?.length, 1);
  assertEquals(batchFromStructuredIntent(single, context), null);
  assertEquals(
    proposalFromStructuredIntent(single, context)?.idempotencyKey,
    BATCH_ITEM_1,
  );

  const batch = batchFromStructuredIntent(
    batchIntent([
      structuredLaunch(),
      structuredLaunch({ value: 80, category: "alimentacao" }),
    ]),
    context,
  );
  assert(batch !== null);
  assertEquals(batch.idempotencyKey, BATCH_ID);
  assertEquals(batch.tripId, BATCH_TRIP_ID);
  assertEquals(batch.version, 1);
  assertEquals(batch.items.length, 2);
  assertEquals(batch.items[0].idempotencyKey, BATCH_ITEM_1);
  assertEquals(batch.items[1].idempotencyKey, BATCH_ITEM_2);
  assert(batch.items.every((item) => item.tripId === BATCH_TRIP_ID));
  // Lote nunca vira cartão simples.
  assertEquals(
    proposalFromStructuredIntent(
      batchIntent([
        structuredLaunch(),
        structuredLaunch({ value: 80, category: "alimentacao" }),
      ]),
      context,
    ),
    null,
  );
});

Deno.test("data determinística: reemissão preserva ontem da fala original e lote sem marcador nasce hoje", () => {
  const intent = {
    kind: "montar_lancamento" as const,
    launch: {
      kind: "despesa" as const,
      value: 45,
      category: "alimentacao",
      description: null,
      station: null,
      liters: null,
      fullTank: null,
      kmCurrent: null,
      origin: null,
      destination: null,
      date: "2026-12-26",
    },
    launches: [],
    simulation: null,
    question: null,
  };
  const proposal = proposalFromStructuredIntent(intent, {
    tripId: "11111111-1111-4111-8111-111111111111",
    tripLabel: "Viagem aberta",
    today: "2026-12-26",
    messageText: "alimentação",
    history: [
      { role: "user", text: "gastei 45 reais ontem" },
      {
        role: "bino",
        text: "Anotado o valor de R$ 45,00. Foi gasto com o quê? Pedágio, comida, hotel, manutenção...?",
      },
    ],
  });
  assertEquals(proposal?.date, "2026-12-25");

  const batch = batchFromStructuredIntent(
    batchIntent([
      structuredLaunch({ date: "2026-12-20" }),
      structuredLaunch({ value: 80, category: "alimentacao", date: "2026-12-27" }),
    ]),
    {
      tripId: BATCH_TRIP_ID,
      tripLabel: "Viagem aberta",
      today: "2026-12-26",
      messageText: "lança 50 de pedágio e 80 de almoço",
      batchIdempotencyKey: BATCH_ID,
      idempotencyKeys: [BATCH_ITEM_1, BATCH_ITEM_2],
    },
  );
  assert(batch !== null);
  assertEquals(batch.items.map((item) => item.date), [
    "2026-12-26",
    "2026-12-26",
  ]);
});

Deno.test("data determinística: revisor — lote ontem, dia da semana qualificado, data falada e reemissão", () => {
  const ctx = (messageText: string) => ({
    tripId: BATCH_TRIP_ID,
    tripLabel: "Viagem aberta",
    today: "2026-12-26",
    messageText,
    batchIdempotencyKey: BATCH_ID,
    idempotencyKeys: [BATCH_ITEM_1, BATCH_ITEM_2],
  });
  // Lote com ontem nos dois itens: segunda passada da trava não
  // pode voltar para hoje.
  const batch = batchFromStructuredIntent(
    batchIntent([
      structuredLaunch({ date: "2026-12-25" }),
      structuredLaunch({ value: 80, category: "alimentacao", date: "2026-12-25" }),
    ]),
    ctx("lança 50 de pedágio ontem e 80 de almoço ontem"),
  );
  assertEquals(batch?.items.map((item) => item.date), [
    "2026-12-25",
    "2026-12-25",
  ]);

  const single = (launch: Record<string, unknown>, messageText: string) =>
    proposalFromStructuredIntent(
      {
        kind: "montar_lancamento" as const,
        launch: structuredLaunch(launch),
        launches: [],
        simulation: null,
        question: null,
      },
      ctx(messageText),
    );
  // Sábado 2026-12-26: segunda passada é 21/12, próxima é 28/12.
  assertEquals(
    single(
      { kind: "frete", category: null, origin: "Osório", destination: "São Paulo", date: "2026-12-28" },
      "frete de 50 de Osório pra São Paulo na segunda passada",
    )?.date,
    "2026-12-21",
  );
  assertEquals(
    single({ date: "2026-12-21" }, "gastei 50 de pedágio na próxima segunda"),
    null,
  );
  // Data falada por extenso não vira hoje.
  assertEquals(
    single({ date: "2026-12-26" }, "gastei 50 de pedágio em 20 de dezembro")
      ?.date,
    "2026-12-20",
  );
  // Pergunta de lote incompleto preserva o marcador original.
  const followUp = proposalFromStructuredIntent(
    {
      kind: "montar_lancamento" as const,
      launch: structuredLaunch({ date: "2026-12-26" }),
      launches: [],
      simulation: null,
      question: null,
    },
    {
      ...ctx("gastei 50 de pedágio no item 1"),
      history: [
        { role: "user" as const, text: "lança 50 ontem e 80 de almoço ontem" },
        {
          role: "bino" as const,
          text: "Anotei os lançamentos: item 1: lançamento de R$ 50,00; item 2: despesa de alimentação de R$ 80,00. Pra montar o lote inteiro sem descartar item nenhum, me fala o tipo do item 1 (despesa, abastecimento ou frete).",
        },
      ],
    },
  );
  assertEquals(followUp?.date, "2026-12-25");
  // Pedido novo depois da pergunta não herda a data velha.
  const fresh = proposalFromStructuredIntent(
    {
      kind: "montar_lancamento" as const,
      launch: structuredLaunch({
        value: 90,
        category: "hospedagem",
        date: "2026-12-25",
      }),
      launches: [],
      simulation: null,
      question: null,
    },
    {
      ...ctx("90 de hotel"),
      history: [
        { role: "user" as const, text: "gastei 45 reais ontem" },
        {
          role: "bino" as const,
          text: "Anotado o valor de R$ 45,00. Foi gasto com o quê? Pedágio, comida, hotel, manutenção...?",
        },
      ],
    },
  );
  assertEquals(fresh?.date, "2026-12-26");
});

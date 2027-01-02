// Testes do Bino — lote simulacao (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  BATCH_ID,
  BATCH_ITEM_1,
  BATCH_ITEM_2,
  BATCH_ITEM_3,
  BATCH_TRIP_ID,
  batchIntent,
  structuredLaunch,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  batchFromStructuredIntent,
  correctedBatchProposal,
  preserveFuelingFieldsFromHistory,
  proposalsFromStructuredIntent,
  structuredExpenseCategoryQuestion,
  structuredLaunchQuestion,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("lote: reemissão preserva km e tanque da mensagem original", () => {
  const intent = batchIntent([
    structuredLaunch({ value: 45, category: "alimentacao" }),
    structuredLaunch({
      kind: "abastecimento",
      value: 300,
      category: null,
      station: "Posto Ipiranga da 116",
    }),
  ]);
  preserveFuelingFieldsFromHistory(intent, [
    {
      role: "user",
      text: "lança 45 de almoço e 300 de diesel no Posto Ipiranga da 116, tanque cheio, km 201900",
    },
    {
      role: "bino",
      text: "Anotei os lançamentos. O item 1 foi gasto com o quê? Não montei o lote incompleto.",
    },
  ]);
  assertEquals(intent.launches[1].kmCurrent, 201900);
  assertEquals(intent.launches[1].fullTank, true);
  // Sem a pergunta anterior, nada é completado por histórico solto.
  const solto = batchIntent([
    structuredLaunch({ kind: "abastecimento", value: 300, category: null }),
  ]);
  preserveFuelingFieldsFromHistory(solto, [
    { role: "user", text: "km 201900 tanque cheio" },
    { role: "bino", text: "Beleza." },
  ]);
  assertEquals(solto.launches[0].kmCurrent, null);
  assertEquals(solto.launches[0].fullTank, null);
  // Dois abastecimentos: ambíguo, não herda km do outro item.
  const dois = batchIntent([
    structuredLaunch({
      kind: "abastecimento", value: 300, category: null, kmCurrent: 201900,
    }),
    structuredLaunch({ kind: "abastecimento", value: 200, category: null }),
  ]);
  preserveFuelingFieldsFromHistory(dois, [
    { role: "user", text: "300 de diesel tanque cheio km 201900 e 200 de diesel" },
    { role: "bino", text: "Anotei os lançamentos: item 1. Pra montar o lote inteiro sem descartar item nenhum, me fala o tipo do item 2." },
  ], "despesa");
  assertEquals(dois.launches[1].kmCurrent, null);
  assertEquals(dois.launches[1].fullTank, null);
  // Pedido novo não herda do lote abandonado.
  const novo = batchIntent([
    structuredLaunch({ kind: "abastecimento", value: 200, category: null }),
  ]);
  preserveFuelingFieldsFromHistory(novo, [
    { role: "user", text: "300 de diesel tanque cheio km 201900" },
    { role: "bino", text: "Não montei o lote incompleto." },
  ], "lança 200 reais de diesel");
  assertEquals(novo.launches[0].kmCurrent, null);
  assertEquals(novo.launches[0].fullTank, null);
  // Segunda pergunta da cadeia ainda lê a mensagem original.
  const cadeia = batchIntent([
    structuredLaunch({ kind: "abastecimento", value: 300, category: null }),
  ]);
  preserveFuelingFieldsFromHistory(cadeia, [
    { role: "user", text: "45 e 30 e 300 de diesel tanque cheio km 201900" },
    { role: "bino", text: "Anotei os lançamentos: itens. Os itens 1 e 2 foram gastos com o quê? Não montei o lote incompleto." },
    { role: "user", text: "almoço" },
    { role: "bino", text: "Anotei os lançamentos: itens. O item 2 foi gasto com o quê? Não montei o lote incompleto." },
  ], "pedágio");
  assertEquals(cadeia.launches[0].kmCurrent, 201900);
  // Correção de odômetro na mesma resposta que cita km de rodovia:
  // só o trecho da rodovia sai, a correção vale.
  const mista = batchIntent([
    structuredLaunch({ kind: "abastecimento", value: 300, category: null }),
  ]);
  preserveFuelingFieldsFromHistory(mista, [
    { role: "user", text: "45 e 300 de diesel tanque cheio km 201900" },
    { role: "bino", text: "Anotei os lançamentos: itens. O item 1 foi gasto com o quê? Não montei o lote incompleto." },
    { role: "user", text: "corrige o diesel pra km 202000, tanque parcial; item 2 foi pedágio no km 150 da BR-101" },
    { role: "bino", text: "Anotei os lançamentos: itens. O item 1 foi gasto com o quê? Não montei o lote incompleto." },
  ], "almoço");
  assertEquals(mista.launches[0].kmCurrent, 202000);
  assertEquals(mista.launches[0].fullTank, false);
  assertEquals(cadeia.launches[0].fullTank, true);
  // Resposta intermediária sobre outro item citando km de rodovia
  // não substitui o km original do abastecimento.
  const rodovia = batchIntent([
    structuredLaunch({ kind: "abastecimento", value: 300, category: null }),
    structuredLaunch({ value: 45, category: null }),
  ]);
  preserveFuelingFieldsFromHistory(rodovia, [
    {
      role: "user",
      text: "lança 300 de diesel tanque cheio km 201900 e 45 do item 2",
    },
    {
      role: "bino",
      text: "Anotei os lançamentos: itens. O item 2 foi gasto com o quê? Não montei o lote incompleto.",
    },
    { role: "user", text: "item 2 foi pedágio no km 150 da BR-101" },
    {
      role: "bino",
      text: "Anotei os lançamentos: itens. O item 2 foi gasto com o quê? Não montei o lote incompleto.",
    },
  ], "pedágio");
  assertEquals(rodovia.launches[0].kmCurrent, 201900);
  assertEquals(rodovia.launches[0].fullTank, true);
  // Correção explícita do abastecimento na cadeia vence o original.
  const correcao = batchIntent([
    structuredLaunch({ kind: "abastecimento", value: 300, category: null }),
    structuredLaunch({ value: 45, category: null }),
  ]);
  preserveFuelingFieldsFromHistory(correcao, [
    {
      role: "user",
      text: "lança 300 de diesel tanque cheio km 201900 e 45 do item 2",
    },
    {
      role: "bino",
      text: "Anotei os lançamentos: itens. O item 2 foi gasto com o quê? Não montei o lote incompleto.",
    },
    { role: "user", text: "corrige o diesel pra km 202000, tanque parcial" },
    {
      role: "bino",
      text: "Anotei os lançamentos: itens. O item 2 foi gasto com o quê? Não montei o lote incompleto.",
    },
  ], "pedágio");
  assertEquals(correcao.launches[0].kmCurrent, 202000);
  assertEquals(correcao.launches[0].fullTank, false);
});

Deno.test("lote: despesa sem categoria pergunta preservando os valores", () => {
  const intent = batchIntent([
    structuredLaunch(),
    structuredLaunch({ value: 80, category: null }),
    structuredLaunch({
      kind: "abastecimento",
      value: 650,
      category: null,
      station: "Posto Graal",
    }),
  ]);
  const context = {
    tripId: BATCH_TRIP_ID,
    tripLabel: "Viagem aberta",
    today: "2026-12-24",
  };
  assertEquals(proposalsFromStructuredIntent(intent, context), null);
  assertEquals(batchFromStructuredIntent(intent, context), null);
  const question = structuredExpenseCategoryQuestion(intent);
  assert(question !== null);
  assert(question.includes("R$ 50,00"));
  assert(question.includes("R$ 80,00"));
  assert(question.includes("R$ 650,00"));
  assert(question.includes("item 2 foi gasto com o quê?"));
  assert(question.includes("Não montei o lote incompleto."));
  assertEquals(structuredLaunchQuestion(intent), question);
});

Deno.test("lote: excesso e campo inválido perguntam sem montar parcial", () => {
  const context = {
    tripId: BATCH_TRIP_ID,
    tripLabel: "Viagem aberta",
    today: "2026-12-24",
  };
  const excess = batchIntent(
    Array.from({ length: 6 }, (_, index) =>
      structuredLaunch({ value: 10 + index * 10 })
    ),
  );
  assertEquals(proposalsFromStructuredIntent(excess, context), null);
  assert(structuredLaunchQuestion(excess)?.includes("6 lançamentos"));
  assert(structuredLaunchQuestion(excess)?.includes("máximo 5"));

  const invalid = batchIntent([
    structuredLaunch(),
    structuredLaunch({
      kind: "abastecimento",
      value: 650,
      category: null,
      liters: null,
      invalidFields: ["liters", "date"],
      date: null,
    }),
  ]);
  assertEquals(proposalsFromStructuredIntent(invalid, context), null);
  const question = structuredLaunchQuestion(invalid);
  assert(question?.includes("a quantidade de litros do item 2"));
  assert(question?.includes("a data do item 2"));
});

Deno.test("lote: correção conversacional substitui o cartão pendente", () => {
  const pending = {
    action_type: "montar_lancamentos",
    payload: {
      idempotencyKey: BATCH_ID,
      tripId: BATCH_TRIP_ID,
      tripLabel: "Viagem aberta",
      version: 1,
      items: [
        {
          kind: "abastecimento",
          idempotencyKey: BATCH_ITEM_1,
          tripId: BATCH_TRIP_ID,
          tripLabel: "Viagem aberta",
          value: 650,
          station: "Posto Graal",
          date: "2026-12-24",
        },
        {
          kind: "despesa",
          idempotencyKey: BATCH_ITEM_2,
          tripId: BATCH_TRIP_ID,
          tripLabel: "Viagem aberta",
          value: 80,
          category: "alimentacao",
          description: "Alimentação",
          date: "2026-12-24",
        },
      ],
    },
  };
  const corrected = correctedBatchProposal(
    pending,
    "corrige o item 2 para 95",
    BATCH_ITEM_3,
  );
  assert(corrected !== null);
  assertEquals(corrected.idempotencyKey, BATCH_ITEM_3);
  assertEquals(corrected.version, 2);
  assertEquals(corrected.items[0].value, 650);
  assertEquals(corrected.items[0].idempotencyKey, BATCH_ITEM_1);
  assertEquals(corrected.items[0].fullTank, undefined);
  assertEquals(corrected.items[1].value, 95);
  assertEquals(corrected.items[1].idempotencyKey, BATCH_ITEM_2);
  assertEquals(correctedBatchProposal(pending, "item 9 é 10"), null);
  assertEquals(
    correctedBatchProposal(
      { ...pending, action_type: "montar_lancamento" },
      "corrige o item 2 para 95",
    ),
    null,
  );
});

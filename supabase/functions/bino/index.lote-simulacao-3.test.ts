// Testes do Bino — lote simulacao (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import { buildLiveContextSnapshot } from "../_shared/bino/context.ts";
import {
  BATCH_ID,
  BATCH_ITEM_1,
  BATCH_ITEM_2,
  BATCH_TRIP_ID,
  confirmBatchWithOutcome,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  isFreightSimulationIntent,
  isLikelyBatchLaunch,
  simulationReplyFromIntent,
  validateBatchProposalInput,
  validateBatchRecordsInput,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("lote: validação exige mesma viagem, chaves únicas e versão", () => {
  const item = (idempotencyKey: string, tripId = BATCH_TRIP_ID) => ({
    kind: "despesa",
    idempotencyKey,
    tripId,
    tripLabel: "Viagem aberta",
    value: 50,
    category: "pedagio",
    description: "Pedágio",
    date: "2026-12-24",
  });
  const valid = {
    idempotencyKey: BATCH_ID,
    tripId: BATCH_TRIP_ID,
    tripLabel: "Viagem aberta",
    version: 1,
    items: [item(BATCH_ITEM_1), item(BATCH_ITEM_2)],
  };
  assertEquals(validateBatchProposalInput(valid).ok, true);
  assertEquals(
    validateBatchProposalInput({ ...valid, version: 0 }).ok,
    false,
  );
  assertEquals(
    validateBatchProposalInput({ ...valid, items: [item(BATCH_ITEM_1)] }).ok,
    false,
  );
  assertEquals(
    validateBatchProposalInput({
      ...valid,
      items: [item(BATCH_ITEM_1), item(BATCH_ITEM_1)],
    }).ok,
    false,
  );
  assertEquals(
    validateBatchProposalInput({
      ...valid,
      items: [item(BATCH_ID), item(BATCH_ITEM_2)],
    }).ok,
    false,
  );
  assertEquals(
    validateBatchProposalInput({
      ...valid,
      items: [
        item(BATCH_ITEM_1),
        item(BATCH_ITEM_2, "99999999-9999-4999-8999-999999999999"),
      ],
    }).ok,
    false,
  );
  assertEquals(
    validateBatchProposalInput({
      ...valid,
      items: [
        item(BATCH_ITEM_1),
        { ...item(BATCH_ITEM_2), category: undefined },
      ],
    }).ok,
    false,
  );
  const upperBatch = validateBatchProposalInput({
    ...valid,
    idempotencyKey: BATCH_ID.toUpperCase(),
    tripId: BATCH_TRIP_ID.toUpperCase(),
    items: [
      item(BATCH_ITEM_1.toUpperCase(), BATCH_TRIP_ID.toUpperCase()),
      item(BATCH_ITEM_2),
    ],
  });
  assert(upperBatch.ok);
  if (upperBatch.ok) {
    assertEquals(upperBatch.batchProposal.idempotencyKey, BATCH_ID);
    assertEquals(upperBatch.batchProposal.tripId, BATCH_TRIP_ID);
    assertEquals(upperBatch.batchProposal.items[0].idempotencyKey, BATCH_ITEM_1);
  }
  assertEquals(
    validateBatchProposalInput({
      ...valid,
      items: [item(BATCH_ITEM_1), item(BATCH_ITEM_1.toUpperCase())],
    }).ok,
    false,
  );
  // Abastecimento sem tanque/km não confirma: o cartão pergunta antes.
  assertEquals(
    validateBatchProposalInput({
      ...valid,
      items: [
        item(BATCH_ITEM_1),
        {
          kind: "abastecimento",
          idempotencyKey: BATCH_ITEM_2,
          tripId: BATCH_TRIP_ID,
          tripLabel: "Viagem aberta",
          value: 650,
          date: "2026-12-24",
        },
      ],
    }).ok,
    false,
  );
});

Deno.test("lote: registros para desfazer são validados sem repetição", () => {
  assertEquals(
    validateBatchRecordsInput([
      { table: "expenses", id: BATCH_ITEM_1 },
      { table: "fuelings", id: BATCH_ITEM_2 },
    ]).ok,
    true,
  );
  assertEquals(
    validateBatchRecordsInput([
      { table: "expenses", id: BATCH_ITEM_1 },
      { table: "expenses", id: BATCH_ITEM_1 },
    ]).ok,
    false,
  );
  assertEquals(
    validateBatchRecordsInput([{ table: "trips", id: BATCH_ITEM_1 }]).ok,
    false,
  );
  assertEquals(validateBatchRecordsInput([]).ok, false);
});

Deno.test("lote e simulação não são interceptados pela coleta única", () => {
  assertEquals(isLikelyBatchLaunch("lança 50 de pedágio e 80 de almoço"), true);
  assertEquals(
    isLikelyBatchLaunch("registra pedágio 50, alimentação 80 e hotel 200"),
    true,
  );
  assertEquals(isLikelyBatchLaunch("lança 50 de pedágio"), false);
  assertEquals(
    isLikelyBatchLaunch("abasteci 650 reais, 100 litros, km 100900"),
    false,
  );
  assertEquals(isLikelyBatchLaunch("não foi 700, foi 650 de diesel"), false);
  assertEquals(
    isFreightSimulationIntent("simula um frete de 10000 em 1000 km"),
    true,
  );
  assertEquals(isFreightSimulationIntent("quanto sobra nesse frete?"), true);
  assertEquals(isLikelyBatchLaunch("simula frete de 10000 e pedágio de 300"), false);
});

Deno.test("simulação: conta por código com média e comissão reais", () => {
  const context = buildLiveContextSnapshot({
    vehicle: {
      brand: "Mercedes-Benz",
      model: "Atego 2425",
      default_commission_percent: 17,
    },
    trip: { id: BATCH_TRIP_ID, status: "open" },
    fuelings: [{
      station: "Posto Graal",
      total_value: 1200,
      liters: 200,
      average: 2.5,
      full_tank: true,
      km_current: 100000,
    }],
  });
  const reply = simulationReplyFromIntent(
    {
      kind: "simular_frete",
      launch: null,
      launches: [],
      simulation: {
        freightValue: 10000,
        distanceKm: 1000,
        tollValue: 300,
        dieselPrice: 6,
        averageKmPerLiter: null,
        commissionPercent: null,
      },
      question: null,
    },
    context,
  );
  assert(reply !== null);
  assert(reply.includes("400,00 litros"));
  assert(reply.includes("sua média real calculada"));
  assert(reply.includes("sua comissão padrão cadastrada"));
  assert(reply.includes("pedágio informado por você"));
  assert(reply.includes("Sobram R$ 5.600,00"));
  assert(reply.includes("nada foi lançado"));

  const semViagem = buildLiveContextSnapshot({
    vehicle: {
      brand: "Mercedes-Benz",
      model: "Atego 2425",
      default_commission_percent: 17,
    },
    trip: null,
    vehicleFuelings: [{
      total_value: 1200,
      liters: 200,
      average: 2.5,
      full_tank: true,
      km_current: 100000,
    }],
  });
  assertEquals(semViagem.trip, null);
  assertEquals(semViagem.vehicle?.averageKmPerLiter, 2.5);
  const replySemViagem = simulationReplyFromIntent(
    {
      kind: "simular_frete",
      launch: null,
      launches: [],
      simulation: {
        freightValue: 10000,
        distanceKm: 1000,
        tollValue: 300,
        dieselPrice: 6,
        averageKmPerLiter: null,
        commissionPercent: null,
      },
      question: null,
    },
    semViagem,
  );
  assert(replySemViagem?.includes("sua média real calculada"));
  assert(replySemViagem?.includes("Sobram R$ 5.600,00"));

  const missing = simulationReplyFromIntent(
    {
      kind: "simular_frete",
      launch: null,
      launches: [],
      simulation: {
        freightValue: 10000,
        distanceKm: null,
        tollValue: null,
        dieselPrice: null,
        averageKmPerLiter: null,
        commissionPercent: null,
      },
      question: null,
    },
    null,
  );
  assert(missing !== null);
  assert(missing.includes("a distância em km"));
  assert(missing.includes("o preço do diesel por litro"));
  assert(missing.includes("a média do caminhão em km/L"));
});

Deno.test("confirmar lote: uma chamada atômica com as linhas dos itens", async () => {
  const { response, calls } = await confirmBatchWithOutcome("inserted");
  assertEquals(response.status, 200);
  assertEquals(await response.json(), {
    ok: true,
    records: [
      { table: "expenses", id: BATCH_ITEM_1 },
      { table: "freights", id: BATCH_ITEM_2 },
    ],
  });
  const rpcCalls = calls.filter((call) =>
    call.url.endsWith("/rest/v1/rpc/bino_confirm_batch")
  );
  assertEquals(rpcCalls.length, 1);
  assertEquals(rpcCalls[0].body.p_batch_id, BATCH_ID);
  assertEquals(rpcCalls[0].body.p_trip_id, BATCH_TRIP_ID);
  const items = rpcCalls[0].body.p_items as Array<Record<string, unknown>>;
  assertEquals(items.length, 2);
  assertEquals(items[0].table, "expenses");
  const freightRow = items[1].row as Record<string, unknown>;
  assertEquals(freightRow.commission_percent, 17);
  assertEquals(freightRow.commission_value, 850);
  assertEquals(freightRow.km_initial, 100000);
});

Deno.test("confirmar lote repetido devolve alreadySaved sem duplicar", async () => {
  const { response } = await confirmBatchWithOutcome("already_saved");
  assertEquals(response.status, 200);
  const body = await response.json() as Record<string, unknown>;
  assertEquals(body.ok, true);
  assertEquals(body.alreadySaved, true);
  assertEquals((body.records as unknown[]).length, 2);
});

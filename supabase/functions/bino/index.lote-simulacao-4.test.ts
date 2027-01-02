// Testes do Bino — lote simulacao (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import { closeTripData } from "./index.test-helpers-close-receipt.ts";
import {
  jsonOk,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  BATCH_ID,
  BATCH_ITEM_1,
  BATCH_ITEM_2,
  BATCH_TRIP_ID,
  CLOSE_KEY,
  CLOSE_PLANNED,
  CLOSE_TRIP,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  closeTripFlow,
  extractArrivalKm,
  handleConfirmBatch,
  handleUndoBatch,
  isCloseTripIntent,
  validateSkillProposalInput,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("confirmar lote substituído só recupera se já estava gravado", async () => {
  const restoreEnv = setSupabaseEnv();
  const previousServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "chave-servico-teste");
  const { calls, restore } = stubFetch({
    "bino_pending_actions": () =>
      jsonOk({
        id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        user_id: "11111111-2222-4333-8444-555555555555",
        conversation_id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
        action_type: "montar_lancamentos",
        status: "cancelled",
        idempotency_key: BATCH_ID,
        payload: {},
        expires_at: "2026-12-24T23:59:59.000Z",
        created_at: "2026-12-24T12:00:00.000Z",
      }),
    "rpc/bino_confirm_batch": () => jsonOk({ outcome: "conflict" }),
    "trips?": () =>
      jsonOk([{
        id: BATCH_TRIP_ID,
        vehicle_id: "33333333-3333-4333-8333-333333333333",
        status: "open",
      }]),
    "vehicles?": () =>
      jsonOk([{
        id: "33333333-3333-4333-8333-333333333333",
        current_km: 100000,
        default_commission_percent: 17,
      }]),
  });
  try {
    const response = await handleConfirmBatch("token-de-teste", "11111111-2222-4333-8444-555555555555", {
      batchProposal: {
        idempotencyKey: BATCH_ID,
        tripId: BATCH_TRIP_ID,
        tripLabel: "Viagem aberta",
        version: 1,
        items: [
          {
            kind: "despesa",
            idempotencyKey: BATCH_ITEM_1,
            tripId: BATCH_TRIP_ID,
            tripLabel: "Viagem aberta",
            value: 50,
            category: "pedagio",
            description: "Pedágio",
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
    });
    assertEquals(response.status, 409);
    const body = await response.json() as Record<string, unknown>;
    assertEquals(body.reasonCode, "conflito_lote");
    const rpcCall = calls.find((call) =>
      call.url.includes("/rpc/bino_confirm_batch")
    );
    assertEquals(rpcCall?.body.p_require_existing, true);
  } finally {
    restore();
    if (previousServiceKey === undefined) {
      Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY");
    } else {
      Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", previousServiceKey);
    }
    restoreEnv();
  }
});

Deno.test("desfazer lote: resiliente, com recálculo e viagem do lote", async () => {
  const restoreEnv = setSupabaseEnv();
  const { calls, restore } = stubFetch({
    "bino_action_log": () => jsonOk([]),
    "rpc/bino_undo_batch": () =>
      jsonOk({
        outcome: "undone",
        removed: 1,
        already_undone: false,
        removed_records: [{ table: "fuelings", id: BATCH_ITEM_1 }],
        needs_reprocess: true,
        trip_id: BATCH_TRIP_ID,
        vehicle_id: "33333333-3333-4333-8333-333333333333",
        trip_ids: [BATCH_TRIP_ID],
        vehicle_ids: ["33333333-3333-4333-8333-333333333333"],
      }),
  });
  try {
    const response = await handleUndoBatch("token-de-teste", "usuario-1", {
      records: [
        { table: "fuelings", id: BATCH_ITEM_1 },
        { table: "expenses", id: BATCH_ITEM_2 },
      ],
    });
    assertEquals(response.status, 200);
    assertEquals(await response.json(), {
      ok: true,
      removed: 1,
      needsReprocess: true,
      tripId: BATCH_TRIP_ID,
      vehicleId: "33333333-3333-4333-8333-333333333333",
    });
    assertEquals(
      calls.filter((call) => call.url.includes("rpc/bino_undo_batch")).length,
      1,
    );
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("fechar viagem: intenção dispara, negação e como-fazer não", () => {
  for (
    const text of [
      "fecha a viagem",
      "encerra essa viagem pra mim",
      "quero finalizar a viagem",
      "pode concluir a viagem, km de chegada 202000",
      "termina minha viagem",
    ]
  ) {
    assertEquals(isCloseTripIntent(text), true, text);
  }
  for (
    const text of [
      "não fecha a viagem ainda",
      "não quero fechar a viagem",
      "como fecho a viagem?",
      "dá pra fechar a viagem pelo app?",
      "posso fechar a viagem depois?",
      "quando fechar a viagem eu te falo",
      "se eu fechar a viagem, o que acontece?",
      "fecha a conta do posto",
    ]
  ) {
    assertEquals(isCloseTripIntent(text), false, text);
  }
});

Deno.test("fechar viagem: km de chegada só com marca explícita", () => {
  assertEquals(extractArrivalKm("fecha a viagem, km de chegada 202000"), {
    km: 202000,
  });
  assertEquals(extractArrivalKm("fecha a viagem, cheguei com 202.000 km"), {
    km: 202000,
  });
  assertEquals(extractArrivalKm("encerra a viagem, painel marcando 202000"), {
    km: 202000,
  });
  // Distância rodada e dinheiro nunca viram km de chegada.
  assertEquals(extractArrivalKm("fecha a viagem, rodei 800 km"), {});
  assertEquals(extractArrivalKm("fecha a viagem, gastei 202000 centavos"), {});
  assertEquals(
    extractArrivalKm("fecha a viagem, km de chegada 202000, painel marcando 201000"),
    { ambiguous: true },
  );
});

Deno.test("fechar viagem: validação do cartão é estrita", () => {
  const valid = {
    name: "fechar_viagem" as const,
    idempotencyKey: CLOSE_KEY,
    tripId: CLOSE_TRIP,
    tripLabel: "Osório → São Paulo",
    vehicleLabel: "Scania R450 2021",
    arrivalKm: 202000,
    plannedFreights: [{ id: CLOSE_PLANNED, label: "São Paulo → Curitiba" }],
    activeFreightLabel: "Osório → São Paulo",
  };
  const ok = validateSkillProposalInput(valid);
  assert(ok.ok);
  if (ok.ok) assertEquals(ok.skillProposal, { ...valid, version: 1 });
  for (
    const torto of [
      { ...valid, tripId: "não-é-uuid" },
      { ...valid, arrivalKm: 202000.5 },
      { ...valid, arrivalKm: -1 },
      { ...valid, plannedFreights: [{ id: CLOSE_PLANNED }] },
      {
        ...valid,
        plannedFreights: [
          { id: CLOSE_PLANNED, label: "A" },
          { id: CLOSE_PLANNED, label: "B" },
        ],
      },
      { ...valid, campoExtra: true },
      { ...valid, name: "apagar_viagem" },
    ]
  ) {
    assertEquals(validateSkillProposalInput(torto).ok, false);
  }
});

Deno.test("fechar viagem: fluxo monta resumo e cartão com planejados nomeados", () => {
  const data = closeTripData();
  const flow = closeTripFlow(
    "fecha a viagem, km de chegada 202000",
    data,
    data.vehicle,
    CLOSE_KEY,
  );
  assertEquals(flow.kind, "proposal");
  if (flow.kind === "proposal") {
    assertEquals(flow.skillProposal.name, "fechar_viagem");
    assertEquals(flow.skillProposal.arrivalKm, 202000);
    assertEquals(flow.skillProposal.plannedFreights, [{
      id: CLOSE_PLANNED,
      label: "São Paulo → Curitiba",
    }]);
    assertEquals(flow.skillProposal.activeFreightLabel, "Osório → São Paulo");
    assert(flow.reply.includes("fora do consolidado final"));
    assert(flow.reply.includes("sem apagar nada"));
    assert(flow.summary.balance > 0);
  }
  // Com km de chegada, o resumo mostra a distância que será salva
  // (chegada − km inicial = 900), não a rodada até o odômetro velho
  // (201.500 − 201.100 = 400).
  const odometroVelho = closeTripData();
  odometroVelho.vehicle = { ...odometroVelho.vehicle, current_km: 201500 };
  odometroVelho.fuelings = [{ ...odometroVelho.fuelings[0], km_current: 201500 }];
  const comChegada = closeTripFlow(
    "fecha a viagem, km de chegada 202000",
    odometroVelho,
    odometroVelho.vehicle,
    CLOSE_KEY,
  );
  assertEquals(comChegada.kind, "proposal");
  if (comChegada.kind === "proposal") {
    assertEquals(comChegada.summary.distanceKm, 900);
    assertEquals(comChegada.summary.distanceSource, "rodada");
  }
  // Sem frete não monta cartão; chegada menor que o maior km também não.
  const semFrete = { ...closeTripData(), freights: [] };
  assertEquals(
    closeTripFlow("fecha a viagem", semFrete, semFrete.vehicle).kind,
    "info",
  );
  const chegadaMenor = closeTripFlow(
    "fecha a viagem, km de chegada 201000",
    data,
    data.vehicle,
  );
  assertEquals(chegadaMenor.kind, "info");
  if (chegadaMenor.kind === "info") {
    assert(chegadaMenor.reply.includes("201.900"));
  }
});

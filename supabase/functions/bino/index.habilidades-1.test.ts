// Testes do Bino — habilidades (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import { PROPOSAL_CTX } from "./index.test-helpers-fetch.ts";
import {
  SKILL_KEY,
  SKILL_VEHICLE_1,
  SKILL_VEHICLE_2,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  buildTripSummary,
  openTripFlow,
  parseVehicleChoiceQuestion,
  validateSkillProposalInput,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("abrir viagem: cancelar a escolha encerra sem cartão", () => {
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
  for (const resposta of ["cancela", "deixa pra lá"]) {
    const flow = openTripFlow(
      resposta,
      history,
      [SKILL_VEHICLE_1, SKILL_VEHICLE_2],
      [],
      SKILL_KEY,
    );
    assertEquals(flow.kind, "cancelled", resposta);
  }
});

Deno.test("abrir viagem: resposta que não casa repete uma vez e depois desiste", () => {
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
    { role: "user" as const, text: "o azul" },
  ];
  const repeat = openTripFlow(
    "o azul",
    history.slice(0, 2),
    [SKILL_VEHICLE_1, SKILL_VEHICLE_2],
    [],
    SKILL_KEY,
  );
  assertEquals(repeat.kind, "question");
  if (repeat.kind !== "question") return;
  assertEquals(parseVehicleChoiceQuestion(repeat.reply)?.repeat, true);
  const desiste = openTripFlow(
    "sei lá",
    [...history, { role: "bino" as const, text: repeat.reply }],
    [SKILL_VEHICLE_1, SKILL_VEHICLE_2],
    [],
    SKILL_KEY,
  );
  assertEquals(desiste.kind, "info");
});

Deno.test("abrir viagem: caminhão citado pelo nome dispensa a pergunta", () => {
  const flow = openTripFlow(
    "abre uma viagem no Volvo",
    [],
    [SKILL_VEHICLE_1, SKILL_VEHICLE_2],
    [],
    SKILL_KEY,
  );
  assertEquals(flow.kind, "proposal");
  if (flow.kind === "proposal") {
    assertEquals(flow.skillProposal.vehicleId, SKILL_VEHICLE_2.id);
  }
  // Citado mas já com viagem aberta: avisa, sem cartão.
  const ocupado = openTripFlow(
    "abre uma viagem no Volvo",
    [],
    [SKILL_VEHICLE_1, SKILL_VEHICLE_2],
    [{ id: PROPOSAL_CTX.tripId, vehicle_id: SKILL_VEHICLE_2.id, status: "open" }],
    SKILL_KEY,
  );
  assertEquals(ocupado.kind, "info");
});

Deno.test("resumo: totais, saldo com rateio e média ponderada das médias gravadas", () => {
  const summary = buildTripSummary({
    trip: {
      id: PROPOSAL_CTX.tripId,
      status: "open",
      estimated_distance: 900,
      created_at: "2026-12-14T10:00:00Z",
    },
    freights: [{
      origin: "Osório",
      destination: "São Paulo",
      km_initial: 100000,
      km_final: 101000,
      gross_value: 5000,
      commission_value: 850,
    }],
    expenses: [{ category: "pedagio", value: 200 }],
    personalExpenses: [{ value: 45 }],
    fuelings: [
      {
        station: "Graal",
        km_current: 101000,
        total_value: 800,
        allocated_value: 300,
        liters: 100,
        average: 4,
        full_tank: true,
      },
      {
        station: "Outro",
        total_value: 200,
        allocated_value: null,
        liters: 100,
        average: 6,
        full_tank: true,
      },
    ],
    vehicle: null,
    maintenance: [],
  });
  assert(summary !== null);
  assertEquals(summary.tripLabel, "Osório → São Paulo");
  assertEquals(summary.freightsTotal, 5000);
  assertEquals(summary.commissionsTotal, 850);
  assertEquals(summary.expensesTotal, 200);
  // Rateio manda: 300 + 200, nunca os 800 inteiros.
  assertEquals(summary.fuelingsTotal, 500);
  assertEquals(summary.litersTotal, 200);
  assertEquals(summary.balance, 3450);
  // Odômetro lançado (101000 − 100000) manda sobre a rota estimada.
  assertEquals(summary.distanceKm, 1000);
  assertEquals(summary.distanceSource, "rodada");
  // Diário de Gastos fora do saldo, em linha separada.
  assertEquals(summary.personalExpensesTotal, 45);
  // Média ponderada das médias gravadas: (4×100 + 6×100) / 200 = 5.
  assertEquals(summary.averageKmPerLiter, 5);
});

Deno.test("resumo: média pondera litros do trecho inteiro, com parcial", () => {
  const summary = buildTripSummary({
    trip: { id: PROPOSAL_CTX.tripId, status: "open", estimated_distance: null, created_at: "2026-12-14T10:00:00Z" },
    freights: [],
    expenses: [],
    fuelings: [
      { total_value: 500, liters: 100, full_tank: false, average: 0 },
      { total_value: 500, liters: 100, full_tank: true, average: 4 },
      { total_value: 500, liters: 100, full_tank: true, average: 6 },
    ],
    vehicle: null,
    maintenance: [],
  });
  // (4 x 200 + 6 x 100) / 300 = 4,67 — igual ao app.
  assertEquals(summary?.averageKmPerLiter, 4.67);
});

Deno.test("resumo: parcial cadastrado por último, mas anterior no km, pesa no trecho dele", () => {
  // Ordem do array = ordem de cadastro (created_at): o parcial de
  // km 100.500 foi lançado por último, depois dos dois fechamentos.
  // Na sequência real (km, data, id) ele vem antes do fechamento de
  // km 101.000, então os litros dele pesam na média 4 — igual ao
  // app (sortFuelingsByTimeline). Pela ordem de cadastro daria 5.
  const summary = buildTripSummary({
    trip: { id: PROPOSAL_CTX.tripId, status: "open", estimated_distance: null, created_at: "2026-12-14T10:00:00Z" },
    freights: [],
    expenses: [],
    fuelings: [
      { id: "b", total_value: 500, liters: 100, full_tank: true, average: 4, km_current: 101000, date: "2026-12-14" },
      { id: "c", total_value: 500, liters: 100, full_tank: true, average: 6, km_current: 102000, date: "2026-12-15" },
      { id: "a", total_value: 500, liters: 100, full_tank: false, average: 0, km_current: 100500, date: "2026-12-13" },
    ],
    vehicle: null,
    maintenance: [],
  });
  // (4 x 200 + 6 x 100) / 300 = 4,67 — igual ao app.
  assertEquals(summary?.averageKmPerLiter, 4.67);
});

Deno.test("resumo: sem média gravada válida a média é null, nunca inventada", () => {
  const base = {
    trip: {
      id: PROPOSAL_CTX.tripId,
      status: "open",
      estimated_distance: 800,
      created_at: "2026-12-14T10:00:00Z",
    },
    freights: [{ gross_value: 1000, commission_value: 0 }],
    expenses: [],
    vehicle: null,
    maintenance: [],
  };
  // Distância estimada + litros comprados NÃO viram média (800/50
  // seria média inventada): sem average gravado, null.
  const semMediaGravada = buildTripSummary({
    ...base,
    fuelings: [{ total_value: 300, liters: 50, average: 0, full_tank: true }],
  });
  assertEquals(semMediaGravada?.distanceKm, 800);
  assertEquals(semMediaGravada?.distanceSource, "estimada");
  assertEquals(semMediaGravada?.averageKmPerLiter, null);

  // Média gravada sem tanque cheio não entra (regra do app).
  const semTanqueCheio = buildTripSummary({
    ...base,
    fuelings: [{ total_value: 300, liters: 50, average: 3.2, full_tank: false }],
  });
  assertEquals(semTanqueCheio?.averageKmPerLiter, null);

  // Com média válida gravada, ela manda mesmo sem distância nenhuma:
  // 3,2 km/litro, nunca distância/litros.
  const comMedia = buildTripSummary({
    ...base,
    trip: { ...base.trip, estimated_distance: null },
    fuelings: [{ total_value: 300, liters: 50, average: 3.2, full_tank: true }],
  });
  assertEquals(comMedia?.distanceKm, null);
  assertEquals(comMedia?.averageKmPerLiter, 3.2);

  assertEquals(
    buildTripSummary({
      trip: null,
      freights: [],
      expenses: [],
      fuelings: [],
      vehicle: null,
      maintenance: [],
    }),
    null,
  );
});

Deno.test("resumo: frete planejado fora do saldo e km_final conta na distância", () => {
  const summary = buildTripSummary({
    trip: { id: PROPOSAL_CTX.tripId, status: "open", estimated_distance: 900, created_at: "2026-12-14T10:00:00Z" },
    freights: [
      { status: "completed", origin: "Osório", destination: "São Paulo", km_initial: 100000, km_final: 101000, gross_value: 1000, commission_value: 170 },
      { status: "planned", origin: "São Paulo", destination: "Curitiba", km_initial: 101000, km_final: 0, gross_value: 2000, commission_value: 340 },
    ],
    expenses: [],
    fuelings: [],
    vehicle: null,
    maintenance: [],
  });
  assertEquals(summary?.freightsCount, 1);
  assertEquals(summary?.freightsTotal, 1000);
  assertEquals(summary?.balance, 830);
  // Sem abastecimento nem km do veículo: km_final sustenta o rodado.
  assertEquals(summary?.distanceKm, 1000);
  assertEquals(summary?.distanceSource, "rodada");
});

Deno.test("confirmar habilidade: validação estrita recusa uuid torto e nome errado", () => {
  const valid = {
    name: "abrir_viagem",
    idempotencyKey: SKILL_KEY,
    vehicleId: SKILL_VEHICLE_1.id,
    vehicleLabel: "Scania R450 2021",
  };
  assert(validateSkillProposalInput(valid).ok);
  for (
    const bad of [
      { ...valid, name: "fechar_viagem" },
      { ...valid, name: "pix" },
      { ...valid, idempotencyKey: "nao-e-uuid" },
      { ...valid, vehicleId: "123" },
      { ...valid, vehicleLabel: "" },
      { ...valid, vehicleLabel: "x".repeat(121) },
      { ...valid, vehicleLabel: "ABC1D23" },
      { ...valid, placa: "ABC1D23" },
      null,
      "abrir_viagem",
    ]
  ) {
    const result = validateSkillProposalInput(bad);
    assertEquals(result.ok, false, JSON.stringify(bad));
    if (!result.ok) assertEquals(result.reasonCode, "habilidade_invalida");
  }
});

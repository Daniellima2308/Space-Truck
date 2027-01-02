// Testes do Bino — dados lancamento (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  PROPOSAL_CTX,
  jsonOk,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  buildTripLabel,
  buildUserDataSummary,
  fetchUserData,
  freightStatusForInsert,
  handleUndoLaunch,
  parseMoneyValue,
  todaySaoPaulo,
  validateProposalInput,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("valor: formatos aceitos e unidade não vira valor", () => {
  assertEquals(parseMoneyValue("R$ 300"), 300);
  assertEquals(parseMoneyValue("300 reais"), 300);
  assertEquals(parseMoneyValue("300,50"), 300.5);
  assertEquals(parseMoneyValue("1.240"), 1240);
  assertEquals(parseMoneyValue("1.240,50"), 1240.5);
  assertEquals(parseMoneyValue("200 litros de diesel"), null);
  // "120 L" é volume, não valor — com ou sem espaço.
  assertEquals(parseMoneyValue("120 L"), null);
  assertEquals(parseMoneyValue("120L"), null);
  assertEquals(parseMoneyValue("rodei 800 km hoje"), null);
  // Valor explícito impossível não é trocado pela rodovia da frase.
  assertEquals(parseMoneyValue("paguei -50 reais na BR 116"), null);
  assertEquals(parseMoneyValue("paguei R$ -50 na BR 116"), null);
  assertEquals(parseMoneyValue("paguei 50,555 reais na BR 116"), null);
  assertEquals(parseMoneyValue("paguei 1.2345 reais na BR 116"), null);
  assertEquals(parseMoneyValue("foi R$ 650, não 700"), 650);
});

Deno.test("resumo: sem dados diz que não há viagem e orienta abrir", () => {
  const summary = buildUserDataSummary({
    trip: null,
    freights: [],
    expenses: [],
    fuelings: [],
    vehicle: null,
    maintenance: [],
  });
  // Sem viagem aberta nos recortes consultados — nunca afirmar
  // histórico vazio (viagens encerradas não foram consultadas).
  assert(summary.includes("não achei viagem aberta nos recortes consultados"));
  assert(summary.includes("NÃO quer dizer que o histórico esteja vazio"));
  assert(!summary.includes("nem dados lançados"));
  assert(summary.includes("abrir uma viagem primeiro"));
  assert(summary.includes("nunca invente número"));
});

Deno.test("resumo: com dados traz totais, saldo, custo por km e manutenção", () => {
  const summary = buildUserDataSummary({
    trip: {
      id: PROPOSAL_CTX.tripId,
      vehicle_id: "33333333-3333-4333-8333-333333333333",
      status: "open",
      estimated_distance: 1000,
      created_at: "2026-12-14T10:00:00Z",
    },
    freights: [
      {
        origin: "Osório",
        destination: "São Paulo",
        km_initial: 100000,
        km_final: 101000,
        gross_value: 5000,
        commission_value: 850,
      },
    ],
    expenses: [{ category: "pedagio", description: "Pedágio", value: 200 }],
    fuelings: [{ station: "Graal", total_value: 800, liters: 130 }],
    vehicle: { brand: "Scania", model: "R450", year: 2021, current_km: 101000 },
    maintenance: [
      { service_name: "Óleo do motor", last_change_km: 95000, interval_km: 10000 },
    ],
  });
  assert(summary.includes("Osório → São Paulo"));
  assert(summary.includes("5.000"));
  assert(summary.includes("Saldo da viagem"));
  assert(summary.includes("4.000"));
  assert(summary.includes("Custo por km"));
  assert(summary.includes("Scania R450 2021"));
  assert(summary.includes("faltam 4.000 km"));
  assert(summary.includes("Use SOMENTE os números deste bloco"));
});

Deno.test("resumo: sanitização tira placa que venha em campo de texto", () => {
  const summary = buildUserDataSummary({
    trip: {
      id: PROPOSAL_CTX.tripId,
      status: "open",
      created_at: "2026-12-14T10:00:00Z",
    },
    freights: [
      {
        origin: "Osório",
        destination: "São Paulo",
        gross_value: 1000,
        commission_value: 0,
      },
    ],
    expenses: [],
    fuelings: [],
    vehicle: { brand: "Scania", model: "ABC1D23", year: 2021, current_km: 50000 },
    maintenance: [],
  });
  assert(!summary.includes("ABC1D23"));
  assert(summary.includes("[placa removida]"));
});

Deno.test("tripLabel: rota do último frete ou data de abertura", () => {
  assertEquals(
    buildTripLabel({ id: "x", created_at: "2026-12-14T10:00:00Z" }, []),
    "Viagem aberta desde 14/12",
  );
  assertEquals(
    buildTripLabel({ id: "x", created_at: "2026-12-14T10:00:00Z" }, [
      { origin: "Osório", destination: "São Paulo" },
    ]),
    "Osório → São Paulo",
  );
});

Deno.test("confirmação: proposta válida passa e categoria ganha rótulo", () => {
  const result = validateProposalInput({
    kind: "despesa",
    idempotencyKey: PROPOSAL_CTX.idempotencyKey,
    tripId: PROPOSAL_CTX.tripId,
    tripLabel: "Viagem aberta desde 14/12",
    value: 45.9,
    category: "pedagio",
    date: "2026-12-15",
  });
  assert(result.ok);
  if (result.ok) {
    assertEquals(result.proposal.category, "pedagio");
    assertEquals(result.proposal.categoryLabel, "Pedágio");
    // Sem descrição na proposta, o registro usa o rótulo da categoria.
    assertEquals(result.proposal.description, "Pedágio");
  }
});

Deno.test("confirmação: categoria inválida e valor negativo são recusados", () => {
  const badCategory = validateProposalInput({
    kind: "despesa",
    idempotencyKey: PROPOSAL_CTX.idempotencyKey,
    tripId: PROPOSAL_CTX.tripId,
    value: 45.9,
    category: "cerveja",
    date: "2026-12-15",
  });
  assertEquals(badCategory.ok, false);
  if (!badCategory.ok) assertEquals(badCategory.reasonCode, "categoria_invalida");

  const negative = validateProposalInput({
    kind: "despesa",
    idempotencyKey: PROPOSAL_CTX.idempotencyKey,
    tripId: PROPOSAL_CTX.tripId,
    value: -10,
    category: "pedagio",
    date: "2026-12-15",
  });
  assertEquals(negative.ok, false);
  if (!negative.ok) assertEquals(negative.reasonCode, "valor_invalido");

  const absurd = validateProposalInput({
    kind: "abastecimento",
    idempotencyKey: PROPOSAL_CTX.idempotencyKey,
    tripId: PROPOSAL_CTX.tripId,
    value: 2_000_000,
    date: "2026-12-15",
  });
  assertEquals(absurd.ok, false);

  const badKind = validateProposalInput({
    kind: "pix",
    idempotencyKey: PROPOSAL_CTX.idempotencyKey,
    tripId: PROPOSAL_CTX.tripId,
    value: 10,
    date: "2026-12-15",
  });
  assertEquals(badKind.ok, false);

  const freightNoRoute = validateProposalInput({
    kind: "frete",
    idempotencyKey: PROPOSAL_CTX.idempotencyKey,
    tripId: PROPOSAL_CTX.tripId,
    value: 5000,
    date: "2026-12-15",
  });
  assertEquals(freightNoRoute.ok, false);
});

Deno.test("hoje em São Paulo usa o fuso certo", () => {
  // 2026-12-15T02:30Z ainda é 14/12 em America/Sao_Paulo (UTC-3).
  assertEquals(todaySaoPaulo(new Date("2026-12-15T02:30:00Z")), "2026-12-14");
  assertEquals(todaySaoPaulo(new Date("2026-12-15T12:00:00Z")), "2026-12-15");
});

Deno.test("desfazer: registro já apagado devolve ok (idempotente)", async () => {
  const restoreEnv = setSupabaseEnv();
  const { restore } = stubFetch({
    "expenses?": () => jsonOk([]),
    "bino_attachments?": () => jsonOk([]),
  });
  try {
    const response = await handleUndoLaunch("token-de-teste", "usuario-1", {
      record: { table: "expenses", id: PROPOSAL_CTX.idempotencyKey },
    });
    assertEquals(response.status, 200);
    assertEquals(await response.json(), { ok: true, alreadyUndone: true });
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("manutenção: consulta filtra pelo veículo da viagem", async () => {
  const restoreEnv = setSupabaseEnv();
  const vehicleId = "33333333-3333-4333-8333-333333333333";
  const { calls, restore } = stubFetch({
    "maintenance_services?": () =>
      jsonOk([{ service_name: "Óleo", last_change_km: 95000, interval_km: 10000 }]),
    "trips?": () =>
      jsonOk([{
        id: PROPOSAL_CTX.tripId,
        vehicle_id: vehicleId,
        status: "open",
        estimated_distance: 1000,
        created_at: "2026-12-14T10:00:00Z",
      }]),
    "vehicles?": () =>
      jsonOk([{ id: vehicleId, brand: "Scania", model: "R450", current_km: 101000 }]),
    "freights?": () => jsonOk([]),
    "expenses?": () => jsonOk([]),
    "fuelings?": () => jsonOk([]),
  });
  try {
    const data = await fetchUserData("token-de-teste", "usuario-1");
    assertEquals(data.maintenance.length, 1);
    const maintenanceCall = calls.find((call) =>
      call.url.includes("maintenance_services?")
    );
    assert(maintenanceCall !== undefined);
    assert(maintenanceCall.url.includes(`vehicle_id=eq.${vehicleId}`));
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("frete: status de inserção segue a regra do app", () => {
  assertEquals(freightStatusForInsert([]), "in_progress");
  assertEquals(
    freightStatusForInsert([{ status: "completed" }]),
    "in_progress",
  );
  assertEquals(
    freightStatusForInsert([{ status: "in_progress" }]),
    "planned",
  );
  assertEquals(freightStatusForInsert([{ status: "planned" }]), "planned");
});

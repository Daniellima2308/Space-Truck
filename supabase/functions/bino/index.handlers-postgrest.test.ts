// Testes do Bino — handlers postgrest (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  PROPOSAL_CTX,
  confirmFreightWithExisting,
  jsonOk,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  buildUserDataSummary,
  fetchUserData,
  handleConfirmLaunch,
  parseProposal,
  validateProposalInput,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("frete: confirmação grava pelo RPC transacional", async () => {
  const first = await confirmFreightWithExisting([]);
  assertEquals(first.origin, "Osório");
  assertEquals(first.destination, "São Paulo");
  assertEquals(first.gross_value, 5000);
});

Deno.test("confirmar: RPC recusa viagem encerrada sem gravar", async () => {
  const restoreEnv = setSupabaseEnv();
  const { restore } = stubFetch({
    "expenses?select=id": () => jsonOk([]),
    "trips?": () =>
      jsonOk([{ id: PROPOSAL_CTX.tripId, vehicle_id: null, status: "open" }]),
    // A viagem fechou entre a leitura e a gravação: o RPC, com a
    // linha travada, é quem decide — e recusa.
    "rpc/bino_confirm_launch": () => jsonOk({ outcome: "trip_closed" }),
  });
  try {
    const response = await handleConfirmLaunch("token-de-teste", "usuario-1", {
      proposal: {
        kind: "despesa",
        idempotencyKey: PROPOSAL_CTX.idempotencyKey,
        tripId: PROPOSAL_CTX.tripId,
        tripLabel: "Osório → São Paulo",
        value: 85,
        category: "alimentacao",
        date: "2026-12-15",
      },
    });
    assertEquals(response.status, 409);
    const body = await response.json() as Record<string, unknown>;
    assertEquals(body.reasonCode, "viagem_encerrada");
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("sem viagem e com 2 caminhões, nenhum é escolhido no chute", async () => {
  const restoreEnv = setSupabaseEnv();
  const { calls, restore } = stubFetch({
    "trips?": () => jsonOk([]),
    "vehicles?": () =>
      jsonOk([
        { id: "11111111-1111-4111-8111-111111111111", brand: "Scania", model: "R450", current_km: 101000 },
        { id: "22222222-2222-4222-8222-222222222222", brand: "Volvo", model: "FH", current_km: 202000 },
      ]),
  });
  try {
    const data = await fetchUserData("token-de-teste", "usuario-1");
    assertEquals(data.vehicle, null);
    assertEquals(data.multipleVehicles, true);
    assertEquals(data.maintenance.length, 0);
    // Nem consulta manutenção de caminhão nenhum.
    assert(!calls.some((call) => call.url.includes("maintenance_services?")));
    const summary = buildUserDataSummary(data);
    assert(summary.includes("mais de um caminhão"));
    assert(!summary.includes("101.000"));
    assert(!summary.includes("202.000"));
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("proposta: \"120 L\" é volume; valor é o preço, sem preço não inventa", () => {
  const proposal = parseProposal(
    "registra abastecimento de 120 L de diesel por 600 reais, tanque cheio, km 100900",
    PROPOSAL_CTX,
  );
  assert(proposal !== null);
  assertEquals(proposal.kind, "abastecimento");
  assertEquals(proposal.value, 600);
  assertEquals(proposal.liters, 120);

  const colado = parseProposal(
    "abasteci 120L de diesel, paguei 600 reais, tanque cheio, km 100900",
    PROPOSAL_CTX,
  );
  assert(colado !== null);
  assertEquals(colado.value, 600);
  assertEquals(colado.liters, 120);

  // Só volume, sem preço: nenhum valor inventado, nenhum cartão.
  assertEquals(
    parseProposal("registra abastecimento de 120 L de diesel", PROPOSAL_CTX),
    null,
  );

  // Ponto decimal não é milhar: "1.5 L" é 1,5 litro, nunca 15.
  const decimal = parseProposal(
    "abasteci 1.5 litros de diesel, paguei 10 reais, foi parcial, km 100900",
    PROPOSAL_CTX,
  );
  assert(decimal !== null);
  assertEquals(decimal.liters, 1.5);
});

Deno.test("proposta: frete com valor antes da rota propõe a rota certa", () => {
  const proposal = parseProposal(
    "lança um frete de 5000 de Osório pra São Paulo",
    PROPOSAL_CTX,
  );
  assert(proposal !== null);
  assertEquals(proposal.kind, "frete");
  assertEquals(proposal.origin, "Osório");
  assertEquals(proposal.destination, "São Paulo");
  assertEquals(proposal.value, 5000);

  const comReais = parseProposal(
    "lança um frete de R$ 5.000 reais de Osório pra São Paulo",
    PROPOSAL_CTX,
  );
  assert(comReais !== null);
  assertEquals(comReais.origin, "Osório");
  assertEquals(comReais.destination, "São Paulo");
  assertEquals(comReais.value, 5000);
});

Deno.test("proposta: ontem na frase vira a data de ontem; sem data, hoje", () => {
  const ontem = parseProposal("lança 45,90 de pedágio ontem", PROPOSAL_CTX);
  assert(ontem !== null);
  assertEquals(ontem.date, "2026-12-14");

  const hoje = parseProposal("lança 45,90 de pedágio", PROPOSAL_CTX);
  assert(hoje !== null);
  assertEquals(hoje.date, "2026-12-15");

  // Virada de mês: 01/03 menos um dia é 28/02.
  const virada = parseProposal("lança 45,90 de pedágio ontem", {
    ...PROPOSAL_CTX,
    today: "2026-03-01",
  });
  assert(virada !== null);
  assertEquals(virada.date, "2026-02-28");

  const anteontem = parseProposal(
    "registra abastecimento de 300 reais de diesel anteontem, tanque cheio, km 100900",
    PROPOSAL_CTX,
  );
  assert(anteontem !== null);
  assertEquals(anteontem.date, "2026-12-13");
});

Deno.test("resumo: abastecimento rateado usa allocated_value nos totais", () => {
  const summary = buildUserDataSummary({
    trip: {
      id: PROPOSAL_CTX.tripId,
      status: "open",
      estimated_distance: 1000,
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
    expenses: [],
    fuelings: [
      // Inteiro 800, mas só 300 são desta viagem.
      { station: "Graal", total_value: 800, allocated_value: 300, liters: 130 },
      { station: "Outro", total_value: 200, allocated_value: null, liters: 30 },
    ],
    vehicle: null,
    maintenance: [],
  });
  assert(summary.includes("Abastecimentos da viagem: 2, total R$\u00a0500,00") ||
    summary.includes("total R$ 500,00"));
  // Saldo usa o rateado e desconta comissão: 5000 - 850 - 500 = 3650.
  assert(summary.includes("3.650"));
  assert(summary.includes("R$\u00a00,50 por km") || summary.includes("R$ 0,50 por km"));
});

Deno.test("leitura: corpo GET inválido/não-array é falha, não lista vazia", async () => {
  const restoreEnv = setSupabaseEnv();
  const { restore } = stubFetch({
    // 200 com objeto em vez de lista.
    "trips?": () => jsonOk({ erro: "corpo torto" }),
  });
  try {
    let threw = false;
    try {
      await fetchUserData("token-de-teste", "usuario-1");
    } catch {
      threw = true;
    }
    assert(threw);
  } finally {
    restore();
    restoreEnv();
  }

  // JSON inválido (corpo que não parseia) idem.
  const restoreEnv2 = setSupabaseEnv();
  const stub2 = stubFetch({
    "trips?": () =>
      new Response("não é json", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
  });
  try {
    let threw = false;
    try {
      await fetchUserData("token-de-teste", "usuario-1");
    } catch {
      threw = true;
    }
    assert(threw);
  } finally {
    stub2.restore();
    restoreEnv2();
  }
});

Deno.test("confirmação: data inexistente e valor que arredonda pra zero são recusados", () => {
  const base = {
    kind: "despesa",
    idempotencyKey: PROPOSAL_CTX.idempotencyKey,
    tripId: PROPOSAL_CTX.tripId,
    category: "pedagio",
  };
  assertEquals(
    validateProposalInput({ ...base, value: 45.9, date: "2026-02-30" }).ok,
    false,
  );
  assertEquals(
    validateProposalInput({ ...base, value: 0.001, date: "2026-12-15" }).ok,
    false,
  );
  const centavo = validateProposalInput({
    ...base,
    value: 0.01,
    date: "2026-12-15",
  });
  assert(centavo.ok);
  if (centavo.ok) assertEquals(centavo.proposal.value, 0.01);

  const fuelBase = {
    kind: "abastecimento",
    fullTank: true,
    kmCurrent: 100900,
    idempotencyKey: PROPOSAL_CTX.idempotencyKey,
    tripId: PROPOSAL_CTX.tripId,
    value: 600,
    date: "2026-12-15",
  };
  assertEquals(
    validateProposalInput({ ...fuelBase, liters: 0.001 }).ok,
    false,
  );
  assert(validateProposalInput({ ...fuelBase, liters: 0.01 }).ok);
});

Deno.test("confirmar repetido devolve alreadySaved antes de exigir viagem aberta", async () => {
  const restoreEnv = setSupabaseEnv();
  // Só a consulta do registro existe no stub: se o handler for
  // conferir a viagem (já encerrada/fechada depois), o fetch não
  // esperado derruba e o teste falha.
  const { calls, restore } = stubFetch({
    "expenses?select=id": () => jsonOk([{ id: PROPOSAL_CTX.idempotencyKey }]),
  });
  try {
    const response = await handleConfirmLaunch("token-de-teste", "usuario-1", {
      proposal: {
        kind: "despesa",
        idempotencyKey: PROPOSAL_CTX.idempotencyKey,
        tripId: PROPOSAL_CTX.tripId,
        tripLabel: "Osório → São Paulo",
        value: 85,
        category: "alimentacao",
        date: "2026-12-15",
      },
    });
    assertEquals(response.status, 200);
    assertEquals(await response.json(), {
      ok: true,
      record: { table: "expenses", id: PROPOSAL_CTX.idempotencyKey },
      alreadySaved: true,
    });
    assertEquals(calls.length, 1);
    assert(calls[0].url.includes("user_id=eq.usuario-1"));
  } finally {
    restore();
    restoreEnv();
  }
});

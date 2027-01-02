// Testes do Bino — fechar viagem (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  closeCard,
  closeConfirmHandlers,
} from "./index.test-helpers-close-receipt.ts";
import {
  binoChatRequest,
  jsonOk,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  CLOSE_ACTIVE,
  CLOSE_KEY,
  CLOSE_PLANNED,
  CLOSE_TRIP,
  CLOSE_USER,
  CLOSE_VEHICLE,
  canonicalHandlers,
  setServiceEnv,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  handleConfirmSkill,
  handleRequest,
  handleUndoSkill,
  resetExpireStaleThrottleForTests,
  resetRateLimits,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("fechar viagem: confirmar grava snapshot e chama finish_trip do servidor", async () => {
  const restoreEnv = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const snapshotState: { row: Record<string, unknown> | null } = { row: null };
  const { calls, restore } = stubFetch(closeConfirmHandlers(snapshotState));
  try {
    const response = await handleConfirmSkill(
      "token-de-teste",
      CLOSE_USER,
      closeCard(),
    );
    assertEquals(response.status, 200);
    assertEquals(await response.json(), {
      ok: true,
      record: { table: "trips", id: CLOSE_KEY },
      tripId: CLOSE_TRIP,
    });
    // Snapshot com o estado anterior completo, para o desfazer.
    assertEquals(snapshotState.row?.previous_vehicle_km, 201900);
    assertEquals(snapshotState.row?.arrival_km, 202000);
    assertEquals(snapshotState.row?.previous_trip_distance, 900);
    assertEquals(snapshotState.row?.final_trip_distance, 900);
    assertEquals(snapshotState.row?.active_freight_id, CLOSE_ACTIVE);
    assertEquals(snapshotState.row?.planned_freight_ids, [CLOSE_PLANNED]);
    assertEquals(snapshotState.row?.expected_trip_revision, 7);
    assertEquals(snapshotState.row?.expected_vehicle_revision, 3);
    assertEquals(snapshotState.row?.expected_start_km, 201100);
    assertEquals(snapshotState.row?.expected_max_km, 201900);
    const finish = calls.find((call) => call.url.includes("rpc/finish_trip"));
    assert(finish !== undefined);
    assertEquals(finish.body.p_operation_id, CLOSE_KEY);
    assertEquals(finish.body.p_arrival_km, 202000);
    assertEquals(finish.body.p_planned_freight_ids, [CLOSE_PLANNED]);
    assertEquals(finish.body.p_active_freight_id, CLOSE_ACTIVE);
  } finally {
    restore();
    restoreService();
    restoreEnv();
  }
});

Deno.test("fechar viagem: planejados mudados recusam sem chamar finish_trip", async () => {
  const restoreEnv = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const snapshotState: { row: Record<string, unknown> | null } = { row: null };
  const { calls, restore } = stubFetch(closeConfirmHandlers(snapshotState));
  try {
    const response = await handleConfirmSkill(
      "token-de-teste",
      CLOSE_USER,
      closeCard([]),
    );
    assertEquals(response.status, 409);
    const body = await response.json() as Record<string, unknown>;
    assertEquals(body.reasonCode, "planejados_mudaram");
    assert(!calls.some((call) => call.url.includes("rpc/finish_trip")));
    assertEquals(snapshotState.row, null);
  } finally {
    restore();
    restoreService();
    restoreEnv();
  }
});

Deno.test("fechar viagem: repetição reaproveita snapshot e erro definitivo limpa", async () => {
  const restoreEnv = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const snapshotState: { row: Record<string, unknown> | null } = {
    row: {
      user_id: CLOSE_USER,
      operation_id: CLOSE_KEY,
      trip_id: CLOSE_TRIP,
      vehicle_id: CLOSE_VEHICLE,
      previous_vehicle_km: 201900,
      arrival_km: 202000,
      previous_trip_distance: 900,
      final_trip_distance: 900,
      active_freight_id: CLOSE_ACTIVE,
      planned_freight_ids: [CLOSE_PLANNED],
      expected_trip_revision: 7,
      expected_vehicle_revision: 3,
      expected_start_km: 201100,
      expected_max_km: 201900,
      finished_at: "2026-12-24T20:00:00.000Z",
      reopened_at: null,
    },
  };
  let finishCalls = 0;
  const { restore } = stubFetch(closeConfirmHandlers(snapshotState, () => {
    finishCalls += 1;
    return finishCalls === 1
      ? jsonOk({ status: "applied" })
      : new Response(
        JSON.stringify({ message: "revision_conflict" }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
  }));
  try {
    const first = await handleConfirmSkill(
      "token-de-teste",
      CLOSE_USER,
      closeCard(),
    );
    assertEquals(first.status, 200);
    // Snapshot continua para o desfazer; a repetição usa a mesma entrada.
    assert(snapshotState.row !== null);
    const second = await handleConfirmSkill(
      "token-de-teste",
      CLOSE_USER,
      closeCard(),
    );
    assertEquals(second.status, 409);
    const body = await second.json() as Record<string, unknown>;
    assertEquals(body.reasonCode, "viagem_mudou");
    // Recusa definitiva apaga o snapshot para cartão novo reler o real.
    assertEquals(snapshotState.row, null);
  } finally {
    restore();
    restoreService();
    restoreEnv();
  }
});

Deno.test("fechar viagem: desfazer mapeia outcomes do bino_reopen_trip", async () => {
  const cases: Array<[string, number, string?]> = [
    ["undone", 200],
    ["already_undone", 200],
    ["snapshot_not_found", 409, "fechamento_sem_snapshot"],
    ["vehicle_busy", 409, "veiculo_com_viagem_aberta"],
    ["conflict", 409, "desfazer_fechamento_conflito"],
  ];
  for (const [outcome, status, reasonCode] of cases) {
    const restoreEnv = setSupabaseEnv();
    const { calls, restore } = stubFetch({
      "rpc/bino_reopen_trip": () =>
        jsonOk({ outcome, trip_id: CLOSE_TRIP }),
      "bino_action_log": () => jsonOk([]),
    });
    try {
      const response = await handleUndoSkill("token-de-teste", CLOSE_USER, {
        record: { table: "trips", id: CLOSE_KEY },
        skill: "fechar_viagem",
      });
      assertEquals(response.status, status, outcome);
      const body = await response.json() as Record<string, unknown>;
      if (reasonCode) assertEquals(body.reasonCode, reasonCode, outcome);
      else assertEquals(body.ok, true, outcome);
      const rpc = calls.find((call) =>
        call.url.includes("rpc/bino_reopen_trip")
      );
      assertEquals(rpc?.body.p_operation_id, CLOSE_KEY, outcome);
    } finally {
      restore();
      restoreEnv();
    }
  }
});

Deno.test("fechar viagem: handler devolve cartão e resumo juntos", async () => {
  resetRateLimits();
  const restoreEnv = setSupabaseEnv();
  const { restore } = stubFetch({
    "trips?": () =>
      jsonOk([{
        id: CLOSE_TRIP,
        vehicle_id: CLOSE_VEHICLE,
        status: "open",
        estimated_distance: 900,
        created_at: "2026-12-20T10:00:00Z",
      }]),
    "vehicles?": () =>
      jsonOk([{
        id: CLOSE_VEHICLE,
        brand: "Scania",
        model: "R450",
        year: 2021,
        current_km: 201900,
      }]),
    "freights?": () =>
      jsonOk([
        {
          id: CLOSE_ACTIVE,
          status: "in_progress",
          origin: "Osório",
          destination: "São Paulo",
          km_initial: 201100,
          gross_value: 5000,
          commission_value: 850,
        },
        {
          id: CLOSE_PLANNED,
          status: "planned",
          origin: "São Paulo",
          destination: "Curitiba",
          gross_value: 2000,
          commission_value: 340,
        },
      ]),
    "expenses?": () => jsonOk([{ category: "pedagio", value: 85 }]),
    "fuelings?": () =>
      jsonOk([{
        id: CLOSE_KEY,
        station: "Posto Graal",
        total_value: 600,
        liters: 100,
        km_current: 201900,
      }]),
    "personal_expenses?": () => jsonOk([]),
  });
  try {
    const response = await handleRequest(binoChatRequest(CLOSE_USER, {
      role: "chat",
      message: "fecha a viagem, km de chegada 202000",
    }));
    assertEquals(response.status, 200);
    const body = await response.json() as Record<string, unknown>;
    const skill = body.skillProposal as Record<string, unknown>;
    assertEquals(skill.name, "fechar_viagem");
    assertEquals(skill.arrivalKm, 202000);
    assertEquals(
      (skill.plannedFreights as Array<Record<string, unknown>>)[0].label,
      "São Paulo → Curitiba",
    );
    assert(body.summary !== undefined);
    assert(String(body.reply).includes("fora do consolidado final"));
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("preservado: lançamento sem viagem aberta fica guardado e oferece abrir", async () => {
  resetRateLimits();
  resetExpireStaleThrottleForTests();
  const restoreEnv = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const { calls, restore } = stubFetch(canonicalHandlers(CLOSE_USER, {
    "profiles?": () => jsonOk([]),
    "maintenance_services?": () => jsonOk([]),
    "trips?": () => jsonOk([]),
    "vehicles?": () =>
      jsonOk([{
        id: CLOSE_VEHICLE,
        brand: "Scania",
        model: "R450",
        year: 2021,
        current_km: 201900,
      }]),
  }));
  try {
    const response = await handleRequest(binoChatRequest(CLOSE_USER, {
      role: "chat",
      message: "lança 85 de almoço",
    }));
    assertEquals(response.status, 200);
    const body = await response.json() as Record<string, unknown>;
    const skill = body.skillProposal as Record<string, unknown>;
    assertEquals(skill.name, "abrir_viagem");
    assertEquals(skill.vehicleId, CLOSE_VEHICLE);
    assertEquals(body.proposal, undefined);
    assert(String(body.reply).includes("Segurei esse lançamento aqui pra você"));
    const pendingInsert = calls.find((call) =>
      call.url.includes("bino_pending_actions") && call.method === "POST"
    );
    assert(pendingInsert !== undefined);
    const payload = pendingInsert.body.payload as Record<string, unknown>;
    const preserved = payload.preservedLaunch as Record<string, unknown>;
    const proposal = preserved.proposal as Record<string, unknown>;
    assertEquals(proposal.kind, "despesa");
    assertEquals(proposal.value, 85);
    assertEquals(proposal.category, "alimentacao");
    assertEquals(
      proposal.tripId,
      "00000000-0000-4000-8000-000000000000",
    );
  } finally {
    restore();
    restoreService();
    restoreEnv();
  }
});

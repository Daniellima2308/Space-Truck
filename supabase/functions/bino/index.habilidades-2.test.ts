// Testes do Bino — habilidades (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  binoChatRequest,
  jsonOk,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  SKILL_KEY,
  SKILL_VEHICLE_1,
  SKILL_VEHICLE_2,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  handleConfirmSkill,
  handleRequest,
  handleUndoSkill,
  resetRateLimits,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("confirmar habilidade: abre a viagem via RPC transacional e loga", async () => {
  const restoreEnv = setSupabaseEnv();
  const { calls, restore } = stubFetch({
    "bino_action_log": () => jsonOk([]),
    "rpc/bino_open_trip": () => jsonOk({ outcome: "inserted" }),
    "vehicles?": () => jsonOk([SKILL_VEHICLE_1]),
  });
  try {
    const response = await handleConfirmSkill("token-de-teste", "usuario-1", {
      skillProposal: {
        name: "abrir_viagem",
        idempotencyKey: SKILL_KEY,
        vehicleId: SKILL_VEHICLE_1.id,
        vehicleLabel: "Scania R450 2021",
      },
    });
    assertEquals(response.status, 200);
    assertEquals(await response.json(), {
      ok: true,
      record: { table: "trips", id: SKILL_KEY },
    });
    // A gravação é o RPC (conferência + inserção na mesma transação),
    // nunca check-then-insert direto em trips.
    const rpc = calls.find((call) =>
      call.url.endsWith("/rest/v1/rpc/bino_open_trip")
    );
    assert(rpc !== undefined);
    assertEquals(rpc.body, {
      p_id: SKILL_KEY,
      p_vehicle_id: SKILL_VEHICLE_1.id,
    });
    assertEquals(
      calls.filter((call) => call.url.endsWith("/rest/v1/trips")).length,
      0,
    );
    const log = calls.find((call) => call.url.includes("bino_action_log"));
    assert(log !== undefined);
    assertEquals(log.body.action, "abrir_viagem");
    assertEquals(log.body.record_table, "trips");
    assertEquals(log.body.record_id, SKILL_KEY);
    // A consulta de veículos nunca pede a placa.
    const vehicleCall = calls.find((call) => call.url.includes("vehicles?"));
    assert(vehicleCall !== undefined && !vehicleCall.url.includes("plate"));
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("confirmar habilidade: outcomes do RPC mapeiam pros reasonCodes atuais", async () => {
  const proposal = {
    skillProposal: {
      name: "abrir_viagem",
      idempotencyKey: SKILL_KEY,
      vehicleId: SKILL_VEHICLE_1.id,
      vehicleLabel: "Scania R450 2021",
    },
  };
  const cases: Array<{
    outcome: string;
    status: number;
    reasonCode?: string;
    alreadySaved?: boolean;
  }> = [
    { outcome: "already_saved", status: 200, alreadySaved: true },
    { outcome: "vehicle_not_found", status: 404, reasonCode: "veiculo_nao_encontrado" },
    { outcome: "vehicle_busy", status: 409, reasonCode: "veiculo_com_viagem_aberta" },
    { outcome: "conflict", status: 409, reasonCode: "conflito_habilidade" },
  ];
  for (const testCase of cases) {
    const restoreEnv = setSupabaseEnv();
    const { calls, restore } = stubFetch({
      "rpc/bino_open_trip": () => jsonOk({ outcome: testCase.outcome }),
    });
    try {
      const response = await handleConfirmSkill(
        "token-de-teste",
        "usuario-1",
        proposal,
      );
      assertEquals(response.status, testCase.status, testCase.outcome);
      const body = await response.json() as Record<string, unknown>;
      if (testCase.alreadySaved) {
        assertEquals(body, {
          ok: true,
          record: { table: "trips", id: SKILL_KEY },
          alreadySaved: true,
        });
      } else {
        assertEquals(body.ok, false, testCase.outcome);
        assertEquals(body.reasonCode, testCase.reasonCode, testCase.outcome);
      }
      // Escrita só pelo RPC; a única leitura fora dele é o rótulo
      // real do veículo para o log e para o cartão preservado.
      assertEquals(
        calls.filter((call) => call.url.includes("rpc/bino_open_trip")).length,
        1,
        testCase.outcome,
      );
      assert(
        calls.every((call) =>
          call.url.includes("rpc/bino_open_trip") ||
          call.url.includes("vehicles?select=")
        ),
        testCase.outcome,
      );
    } finally {
      restore();
      restoreEnv();
    }
  }
});

Deno.test("confirmar habilidade: RPC ausente é 502 honesto, sem fallback inseguro", async () => {
  const restoreEnv = setSupabaseEnv();
  const { calls, restore } = stubFetch({
    // PostgREST sem a função (migration ainda não aplicada): 404.
    "rpc/bino_open_trip": () =>
      new Response(JSON.stringify({ code: "PGRST202" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      }),
  });
  try {
    const response = await handleConfirmSkill("token-de-teste", "usuario-1", {
      skillProposal: {
        name: "abrir_viagem",
        idempotencyKey: SKILL_KEY,
        vehicleId: SKILL_VEHICLE_1.id,
        vehicleLabel: "Scania R450 2021",
      },
    });
    assertEquals(response.status, 502);
    const body = await response.json() as Record<string, unknown>;
    assertEquals(body.reasonCode, "falha_ao_salvar");
    assertEquals(calls.length, 1);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("desfazer habilidade: outcomes do RPC mapeiam pros reasonCodes atuais", async () => {
  const cases: Array<{
    outcome: string;
    status: number;
    reasonCode?: string;
    alreadyUndone?: boolean;
  }> = [
    { outcome: "has_launches", status: 409, reasonCode: "viagem_com_lancamentos" },
    { outcome: "trip_not_open", status: 409, reasonCode: "viagem_encerrada" },
    { outcome: "already_undone", status: 200, alreadyUndone: true },
  ];
  for (const testCase of cases) {
    const restoreEnv = setSupabaseEnv();
    const { calls, restore } = stubFetch({
      "rpc/bino_undo_open_trip": () => jsonOk({ outcome: testCase.outcome }),
    });
    try {
      const response = await handleUndoSkill("token-de-teste", "usuario-1", {
        record: { table: "trips", id: SKILL_KEY },
      });
      assertEquals(response.status, testCase.status, testCase.outcome);
      const body = await response.json() as Record<string, unknown>;
      if (testCase.alreadyUndone) {
        assertEquals(body, { ok: true, alreadyUndone: true });
      } else {
        assertEquals(body.ok, false, testCase.outcome);
        assertEquals(body.reasonCode, testCase.reasonCode, testCase.outcome);
      }
      // Só o RPC: conferir lançamentos e apagar é uma transação só,
      // sem leitura solta nem DELETE direto em trips.
      assertEquals(calls.length, 1, testCase.outcome);
      assertEquals(calls[0].body, { p_id: SKILL_KEY });
    } finally {
      restore();
      restoreEnv();
    }
  }
});

Deno.test("desfazer habilidade: sem lançamentos apaga via RPC e loga", async () => {
  const restoreEnv = setSupabaseEnv();
  const { calls, restore } = stubFetch({
    "bino_action_log": () => jsonOk([]),
    "rpc/bino_undo_open_trip": () => jsonOk({ outcome: "undone" }),
  });
  try {
    const response = await handleUndoSkill("token-de-teste", "usuario-1", {
      record: { table: "trips", id: SKILL_KEY },
    });
    assertEquals(response.status, 200);
    assertEquals(await response.json(), { ok: true });
    const log = calls.find((call) => call.url.includes("bino_action_log"));
    assert(log !== undefined);
    assertEquals(log.body.action, "desfazer_habilidade");
    assertEquals(log.body.record_table, "trips");
    // Tabela errada nem consulta: registro inválido.
    const bad = await handleUndoSkill("token-de-teste", "usuario-1", {
      record: { table: "expenses", id: SKILL_KEY },
    });
    assertEquals(bad.status, 400);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("desfazer habilidade: RPC ausente é 502 honesto, sem fallback inseguro", async () => {
  const restoreEnv = setSupabaseEnv();
  const { calls, restore } = stubFetch({
    "rpc/bino_undo_open_trip": () =>
      new Response(JSON.stringify({ code: "PGRST202" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      }),
  });
  try {
    const response = await handleUndoSkill("token-de-teste", "usuario-1", {
      record: { table: "trips", id: SKILL_KEY },
    });
    assertEquals(response.status, 502);
    const body = await response.json() as Record<string, unknown>;
    assertEquals(body.reasonCode, "falha_ao_desfazer");
    assertEquals(calls.length, 1);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("habilidades handler: 'abre uma viagem' devolve skillProposal no chat", async () => {
  resetRateLimits();
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({
    "vehicles?": () => jsonOk([SKILL_VEHICLE_1]),
    "trips?": () => jsonOk([]),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-hab-1", {
      role: "chat",
      message: "abre uma viagem pra mim",
    }));
    assertEquals(response.status, 200);
    const body = await response.json() as {
      reply: string;
      skillProposal?: Record<string, unknown>;
    };
    assertEquals(body.skillProposal?.name, "abrir_viagem");
    assertEquals(body.skillProposal?.vehicleId, SKILL_VEHICLE_1.id);
    assertEquals(body.skillProposal?.vehicleLabel, "Scania R450 2021");
    assert(body.reply.includes("nada abre antes do seu toque"));
  } finally {
    restore();
    restoreSupabase();
  }
});

Deno.test("habilidades handler: resposta da escolha monta o cartão do segundo", async () => {
  resetRateLimits();
  const restoreSupabase = setSupabaseEnv();
  const { restore } = stubFetch({
    "vehicles?": () => jsonOk([SKILL_VEHICLE_1, SKILL_VEHICLE_2]),
    "trips?": () => jsonOk([]),
  });
  try {
    const response = await handleRequest(binoChatRequest("usuario-hab-2", {
      role: "chat",
      message: "o segundo",
      history: [
        { role: "user", text: "abre uma viagem" },
        {
          role: "bino",
          text:
            "Qual caminhão vai nessa viagem?\n1) Scania R450 2021\n2) Volvo FH 2020\nMe fala o número ou o nome dele.",
        },
      ],
    }));
    const body = await response.json() as {
      skillProposal?: Record<string, unknown>;
    };
    assertEquals(body.skillProposal?.vehicleId, SKILL_VEHICLE_2.id);
  } finally {
    restore();
    restoreSupabase();
  }
});

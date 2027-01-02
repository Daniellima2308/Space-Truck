// Testes do Bino — cancelamento (quebra de index.test.ts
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
  chat50,
  pendingAction50,
} from "./index.test-helpers-receipt-motor.ts";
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
  handleConfirmBatch,
  handleConfirmLaunch,
  handleConfirmSkill,
  handleRequest,
  launchFlow,
  validateProposalInput,
  validateSkillProposalInput,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("5.0 texto puro encerra coleta, escolhas e pergunta estruturada", async () => {
  const scenarios: Array<[string, string, string]> = [
    ["coleta", "Bora lançar essa despesa. Quanto foi?", "cancelei. Não lancei nada"],
    [
      "caminhão",
      "Qual caminhão vai nessa viagem?\n1) Scania R450 2021\n2) Volvo FH 2020\nMe fala o número ou o nome dele.",
      "não abri viagem",
    ],
    [
      "fechamento",
      "Você tem 2 viagens abertas e eu não vou fechar a errada. Qual caminhão é o da viagem que você quer fechar? Me fala o número ou o nome dele:\n1) Volvo FH540 2022\n2) Scania R450 2021",
      "não fechei viagem",
    ],
    [
      "estruturada",
      "Anotado o valor de R$ 45,00. Foi gasto com o quê? Pedágio, comida, hotel, manutenção...?",
      "cancelei. Não lancei nada",
    ],
  ];
  for (const [name, question, expected] of scenarios) {
    const { response, body, calls } = await chat50("esquece isso", null, [
      { role: "user", text: "lança aí" },
      { role: "bino", text: question },
    ]);
    assertEquals(response.status, 200, name);
    assert(String(body.reply).includes(expected), `${name}: ${body.reply}`);
    assert(!String(body.reply).includes("Qual caminhão"), name);
    assert(
      !calls.some((call) =>
        call.url.includes("rpc/bino_resolve_pending_action")
      ),
      name,
    );
  }
});

Deno.test("5.0 assinatura e não cancela preservam o pendente", async () => {
  const pending = pendingAction50("montar_lancamento", {
    kind: "despesa",
    idempotencyKey: CLOSE_KEY,
    version: 1,
    tripId: CLOSE_TRIP,
    value: 50,
    date: "2026-12-28",
  });
  for (const text of ["quero cancelar minha assinatura", "não cancela isso"]) {
    const { body, calls } = await chat50(text, pending);
    assert(
      !calls.some((call) =>
        call.url.includes("rpc/bino_resolve_pending_action")
      ),
      text,
    );
    assert(String(body.reply).includes("Não cancelei nada") ||
      String(body.reply).includes("não cancelei nada"), text);
  }
});

Deno.test("5.0 frase mista edita lote e lançamento novo não é cancelamento", async () => {
  const item = (key: string, value: number) => ({
    kind: "despesa",
    idempotencyKey: key,
    version: 1,
    tripId: CLOSE_TRIP,
    tripLabel: "Osório → São Paulo",
    value,
    category: "pedagio",
    categoryLabel: "Pedágio",
    date: "2026-12-28",
  });
  const pending = pendingAction50("montar_lancamentos", {
    idempotencyKey: CLOSE_KEY,
    tripId: CLOSE_TRIP,
    tripLabel: "Osório → São Paulo",
    version: 1,
    items: [item(CLOSE_PLANNED, 30), item(CLOSE_ACTIVE, 40)],
  });
  const { body, calls } = await chat50(
    "cancela e corrige o item 2 para 50",
    pending,
  );
  const batch = body.batchProposal as Record<string, unknown>;
  assertEquals(batch.version, 2);
  assertEquals(
    (batch.items as Array<Record<string, unknown>>)[1].value,
    50,
  );
  assert(batch.idempotencyKey !== CLOSE_KEY);
  assert(
    calls.some((call) =>
      call.url.includes("rpc/bino_resolve_pending_action") &&
      (call.body.p_result as Record<string, unknown>).superseded_by ===
        batch.idempotencyKey
    ),
  );

  const flow = launchFlow("esquece isso, gastei 45 de almoço", [
    { role: "user", text: "lança uma despesa" },
    { role: "bino", text: "Bora lançar essa despesa. Quanto foi?" },
  ]);
  assert(flow.kind !== "cancelled");
});

Deno.test("5.0 botão cancelar confere versão e legado sem versão é 1", async () => {
  for (
    const [name, payload, version, expectedCancelled] of [
      ["versão antiga", { version: 2 }, 1, false],
      ["versão atual", { version: 2 }, 2, true],
      ["legado", {}, undefined, true],
    ] as const
  ) {
    const restoreEnv = setSupabaseEnv();
    const restoreService = setServiceEnv();
    const { calls, restore } = stubFetch(canonicalHandlers(CLOSE_USER, {
      "bino_pending_actions": () =>
        jsonOk(pendingAction50("montar_lancamento", { ...payload })),
    }));
    try {
      const response = await handleRequest(binoChatRequest(CLOSE_USER, {
        action: "cancelar_proposta",
        idempotencyKey: CLOSE_KEY,
        ...(version === undefined ? {} : { version }),
      }));
      assertEquals(response.status, 200, name);
      const body = await response.json() as Record<string, unknown>;
      assertEquals(body.cancelled, expectedCancelled, name);
      assertEquals(
        calls.some((call) =>
          call.url.includes("rpc/bino_resolve_pending_action")
        ),
        expectedCancelled,
        name,
      );
    } finally {
      restore();
      restoreService();
      restoreEnv();
    }
  }
});

Deno.test("5.0 confirmar cartão antigo responde curto e não grava", async () => {
  const proposal = {
    kind: "despesa",
    idempotencyKey: CLOSE_KEY,
    version: 1,
    tripId: CLOSE_TRIP,
    tripLabel: "Osório → São Paulo",
    value: 50,
    category: "pedagio",
    date: "2026-12-28",
  };
  for (
    const pending of [
      pendingAction50("montar_lancamento", proposal, "cancelled"),
      pendingAction50("montar_lancamento", { ...proposal, version: 2 }),
    ]
  ) {
    const restoreEnv = setSupabaseEnv();
    const restoreService = setServiceEnv();
    const { calls, restore } = stubFetch(canonicalHandlers(CLOSE_USER, {
      "expenses?select=id": () => jsonOk([]),
      "bino_pending_actions": () => jsonOk(pending),
    }));
    try {
      const response = await handleConfirmLaunch("token", CLOSE_USER, {
        proposal,
      });
      assertEquals(response.status, 409);
      const body = await response.json() as Record<string, unknown>;
      assertEquals(body.reasonCode, "cartao_antigo");
      assert(
        !calls.some((call) => call.url.includes("rpc/bino_confirm_launch")),
      );
    } finally {
      restore();
      restoreService();
      restoreEnv();
    }
  }
});

Deno.test("5.0 lote antigo só recupera já gravado e habilidade antiga não abre", async () => {
  const item = (key: string) => ({
    kind: "despesa",
    idempotencyKey: key,
    version: 1,
    tripId: CLOSE_TRIP,
    tripLabel: "Osório → São Paulo",
    value: 50,
    category: "pedagio",
    date: "2026-12-28",
  });
  const batch = {
    idempotencyKey: CLOSE_KEY,
    tripId: CLOSE_TRIP,
    tripLabel: "Osório → São Paulo",
    version: 1,
    items: [item(CLOSE_PLANNED), item(CLOSE_ACTIVE)],
  };
  for (const outcome of ["conflict", "already_saved"]) {
    const restoreEnv = setSupabaseEnv();
    const restoreService = setServiceEnv();
    const { calls, restore } = stubFetch(canonicalHandlers(CLOSE_USER, {
      "bino_pending_actions": () =>
        jsonOk(pendingAction50("montar_lancamentos", batch, "cancelled")),
      "trips?": () =>
        jsonOk([{ id: CLOSE_TRIP, vehicle_id: CLOSE_VEHICLE, status: "open" }]),
      "vehicles?": () =>
        jsonOk([{ id: CLOSE_VEHICLE, current_km: 1, default_commission_percent: 17 }]),
      "rpc/bino_confirm_batch": () => jsonOk({ outcome }),
    }));
    try {
      const response = await handleConfirmBatch("token", CLOSE_USER, {
        batchProposal: batch,
      });
      const rpc = calls.find((call) =>
        call.url.includes("rpc/bino_confirm_batch")
      );
      assertEquals(rpc?.body.p_require_existing, true);
      assertEquals(response.status, outcome === "already_saved" ? 200 : 409);
    } finally {
      restore();
      restoreService();
      restoreEnv();
    }
  }

  const restoreEnv = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const { calls, restore } = stubFetch(canonicalHandlers(CLOSE_USER, {
    "bino_pending_actions": () =>
      jsonOk(pendingAction50("gerir_viagem", {
        name: "abrir_viagem",
        idempotencyKey: CLOSE_KEY,
        version: 1,
        vehicleId: CLOSE_VEHICLE,
        vehicleLabel: "Scania R450 2021",
      }, "cancelled")),
    "trips?": () => jsonOk([]),
  }));
  try {
    const response = await handleConfirmSkill("token", CLOSE_USER, {
      skillProposal: {
        name: "abrir_viagem",
        idempotencyKey: CLOSE_KEY,
        version: 1,
        vehicleId: CLOSE_VEHICLE,
        vehicleLabel: "Scania R450 2021",
      },
    });
    assertEquals(response.status, 409);
    const body = await response.json() as Record<string, unknown>;
    assertEquals(body.reasonCode, "cartao_antigo");
    assert(!calls.some((call) => call.url.includes("rpc/bino_open_trip")));
  } finally {
    restore();
    restoreService();
    restoreEnv();
  }
});

Deno.test("5.0 versão torta não passa e legado vira versão 1", () => {
  const proposal = {
    kind: "despesa",
    idempotencyKey: CLOSE_KEY,
    tripId: CLOSE_TRIP,
    value: 50,
    category: "pedagio",
    date: "2026-12-28",
  };
  const legacy = validateProposalInput(proposal);
  assert(legacy.ok);
  if (legacy.ok) assertEquals(legacy.proposal.version, 1);
  assertEquals(validateProposalInput({ ...proposal, version: 0 }).ok, false);
  const skill = validateSkillProposalInput({
    name: "abrir_viagem",
    idempotencyKey: CLOSE_KEY,
    vehicleId: CLOSE_VEHICLE,
    vehicleLabel: "Scania R450 2021",
  });
  assert(skill.ok);
  if (skill.ok) assertEquals(skill.skillProposal.version, 1);
});

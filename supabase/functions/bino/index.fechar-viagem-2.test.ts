// Testes do Bino — fechar viagem (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  receiptHandlers,
  receiptProposal,
} from "./index.test-helpers-close-receipt.ts";
import {
  PNG_SAMPLE,
  binoChatRequest,
  jsonOk,
  setFallbackEnv,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  CLOSE_ATTACHMENT,
  CLOSE_CONVERSATION,
  CLOSE_KEY,
  CLOSE_TRIP,
  CLOSE_USER,
  CLOSE_VEHICLE,
  canonicalHandlers,
  setServiceEnv,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  handleConfirmLaunch,
  handleConfirmSkill,
  handleRequest,
  resetExpireStaleThrottleForTests,
  resetRateLimits,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("preservado: confirmar abertura devolve o cartão já na viagem nova", async () => {
  const restoreEnv = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const launchKey = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const pendingRow = {
    id: "99999999-9999-4999-8999-999999999999",
    user_id: CLOSE_USER,
    conversation_id: CLOSE_CONVERSATION,
    channel: "app",
    action_type: "gerir_viagem",
    status: "pending",
    idempotency_key: CLOSE_KEY,
    payload: {
      skillProposal: {
        name: "abrir_viagem",
        idempotencyKey: CLOSE_KEY,
        vehicleId: CLOSE_VEHICLE,
        vehicleLabel: "Scania R450 2021",
      },
      preservedLaunch: {
        proposal: {
          kind: "despesa",
          idempotencyKey: launchKey,
          tripId: "00000000-0000-4000-8000-000000000000",
          tripLabel: "Viagem nova",
          value: 85,
          category: "alimentacao",
          date: "2026-12-24",
        },
      },
    },
    attachment_id: null,
    expires_at: "2999-01-01T00:00:00.000Z",
    created_at: "2026-12-24T12:00:00.000Z",
  };
  const { restore } = stubFetch(canonicalHandlers(CLOSE_USER, {
    "bino_pending_actions": (call) =>
      call.method === "POST"
        ? jsonOk({ ...pendingRow, idempotency_key: call.body.idempotency_key })
        : jsonOk(pendingRow),
    "rpc/bino_open_trip": () => jsonOk({ outcome: "inserted" }),
    "bino_action_log": () => jsonOk([]),
    "vehicles?": () =>
      jsonOk([{
        id: CLOSE_VEHICLE,
        brand: "Scania",
        model: "R450",
        year: 2021,
      }]),
  }));
  try {
    const response = await handleConfirmSkill("token-de-teste", CLOSE_USER, {
      skillProposal: {
        name: "abrir_viagem",
        idempotencyKey: CLOSE_KEY,
        vehicleId: CLOSE_VEHICLE,
        vehicleLabel: "Scania R450 2021",
      },
    });
    assertEquals(response.status, 200);
    const body = await response.json() as Record<string, unknown>;
    assertEquals(body.record, { table: "trips", id: CLOSE_KEY });
    const proposal = body.proposal as Record<string, unknown>;
    assertEquals(proposal.idempotencyKey, launchKey);
    assertEquals(proposal.tripId, CLOSE_KEY);
    assertEquals(proposal.value, 85);
  } finally {
    restore();
    restoreService();
    restoreEnv();
  }
});

Deno.test("comprovante: foto que gera cartão sobe privada e liga à proposta", async () => {
  resetRateLimits();
  resetExpireStaleThrottleForTests();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste" });
  const restoreSupabase = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const { calls, restore } = stubFetch(receiptHandlers(true));
  try {
    const response = await handleRequest(binoChatRequest(CLOSE_USER, {
      role: "chat",
      message: "lança 85 de almoço",
      image: { data: PNG_SAMPLE, mimeType: "image/png" },
    }));
    assertEquals(response.status, 200);
    const body = await response.json() as Record<string, unknown>;
    const proposal = body.proposal as Record<string, unknown>;
    assertEquals(proposal.attachmentId, CLOSE_ATTACHMENT);
    assert(!String(body.reply).includes("comprovante temporário"));
    const upload = calls.find((call) =>
      call.url.includes("storage/v1/object/receipts/")
    );
    assert(upload !== undefined);
    // Caminho na pasta do próprio usuário, sem URL pública.
    assert(upload.url.includes(`/receipts/${CLOSE_USER}/`));
    assert(upload.url.endsWith(".png"));
    assert((upload.rawBodyBytes ?? 0) > 0);
    const pendingInsert = calls.find((call) =>
      call.url.includes("bino_pending_actions") && call.method === "POST"
    );
    assertEquals(pendingInsert?.body.attachment_id, CLOSE_ATTACHMENT);
  } finally {
    restore();
    restoreService();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("comprovante: falha ao guardar não afirma que guardou", async () => {
  resetRateLimits();
  resetExpireStaleThrottleForTests();
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste" });
  const restoreSupabase = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const { restore } = stubFetch(receiptHandlers(false));
  try {
    const response = await handleRequest(binoChatRequest(CLOSE_USER, {
      role: "chat",
      message: "lança 85 de almoço",
      image: { data: PNG_SAMPLE, mimeType: "image/png" },
    }));
    assertEquals(response.status, 200);
    const body = await response.json() as Record<string, unknown>;
    const proposal = body.proposal as Record<string, unknown>;
    assertEquals(proposal.attachmentId, undefined);
    assert(
      String(body.reply).includes(
        "Só a foto não ficou guardada",
      ),
    );
  } finally {
    restore();
    restoreService();
    restoreSupabase();
    restoreEnv();
  }
});

Deno.test("comprovante: confirmar vincula ao lançamento salvo", async () => {
  const restoreEnv = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const { calls, restore } = stubFetch(canonicalHandlers(CLOSE_USER, {
    "expenses?select=id": () => jsonOk([]),
    "trips?": () =>
      jsonOk([{ id: CLOSE_TRIP, vehicle_id: CLOSE_VEHICLE, status: "open" }]),
    "vehicles?": () =>
      jsonOk([{ id: CLOSE_VEHICLE, current_km: 201900, default_commission_percent: 17 }]),
    "rpc/bino_confirm_launch": () => jsonOk({ outcome: "inserted" }),
    "bino_action_log": () => jsonOk([]),
    "bino_attachments": (call) => {
      if (call.method === "PATCH") return jsonOk([{ id: CLOSE_ATTACHMENT }]);
      return jsonOk({
        id: CLOSE_ATTACHMENT,
        user_id: CLOSE_USER,
        status: "temporary",
        linked_table: null,
        linked_id: null,
        expires_at: "2999-01-01T00:00:00.000Z",
      });
    },
  }));
  try {
    const response = await handleConfirmLaunch(
      "token-de-teste",
      CLOSE_USER,
      receiptProposal(),
    );
    const body = await response.json() as Record<string, unknown>;
    assertEquals(response.status, 200, JSON.stringify(body));
    assertEquals(body.attachmentLinked, true);
    const link = calls.find((call) =>
      call.url.includes("bino_attachments") && call.method === "PATCH"
    );
    assertEquals(link?.body.status, "linked");
    assertEquals(link?.body.linked_table, "expenses");
    assertEquals(link?.body.linked_id, CLOSE_KEY);
  } finally {
    restore();
    restoreService();
    restoreEnv();
  }
});

Deno.test("comprovante: indisponível recusa sem lançar sem a foto", async () => {
  const restoreEnv = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const { calls, restore } = stubFetch(canonicalHandlers(CLOSE_USER, {
    "expenses?select=id": () => jsonOk([]),
    "bino_attachments": () => jsonOk(null),
  }));
  try {
    const response = await handleConfirmLaunch(
      "token-de-teste",
      CLOSE_USER,
      receiptProposal(),
    );
    assertEquals(response.status, 409);
    const body = await response.json() as Record<string, unknown>;
    assertEquals(body.reasonCode, "comprovante_indisponivel");
    assert(!calls.some((call) => call.url.includes("rpc/bino_confirm_launch")));
  } finally {
    restore();
    restoreService();
    restoreEnv();
  }
});

Deno.test("comprovante: cancelar a proposta remove o objeto guardado", async () => {
  resetExpireStaleThrottleForTests();
  const restoreEnv = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const storagePath = `${CLOSE_USER}/foto.png`;
  const { calls, restore } = stubFetch(canonicalHandlers(CLOSE_USER, {
    "bino_pending_actions": () =>
      jsonOk({
        id: "99999999-9999-4999-8999-999999999999",
        user_id: CLOSE_USER,
        conversation_id: CLOSE_CONVERSATION,
        channel: "app",
        action_type: "montar_lancamento",
        status: "pending",
        idempotency_key: CLOSE_KEY,
        payload: {},
        attachment_id: CLOSE_ATTACHMENT,
        expires_at: "2026-12-24T23:59:59.000Z",
        created_at: "2026-12-24T12:00:00.000Z",
      }),
    "rpc/bino_expire_stale": () =>
      jsonOk([{
        attachment_id: CLOSE_ATTACHMENT,
        storage_bucket: "receipts",
        storage_path: storagePath,
      }]),
    "storage/v1/object/receipts": () => jsonOk([]),
    "bino_attachments": () => jsonOk([{ id: CLOSE_ATTACHMENT }]),
  }));
  try {
    const response = await handleRequest(binoChatRequest(CLOSE_USER, {
      action: "cancelar_proposta",
      idempotencyKey: CLOSE_KEY,
    }));
    assertEquals(response.status, 200);
    const removal = calls.find((call) =>
      call.url.includes("storage/v1/object/receipts") &&
      call.method === "DELETE"
    );
    assert(removal !== undefined);
    assertEquals(removal.body.prefixes, [storagePath]);
  } finally {
    restore();
    restoreService();
    restoreEnv();
  }
});

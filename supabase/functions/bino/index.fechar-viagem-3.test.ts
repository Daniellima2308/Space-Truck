// Testes do Bino — fechar viagem (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  confirmOpenWithPreserved,
  preservedOpenRow,
} from "./index.test-helpers-close-receipt.ts";
import {
  binoChatRequest,
  jsonOk,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  CLOSE_ACTIVE,
  CLOSE_ATTACHMENT,
  CLOSE_KEY,
  CLOSE_PLANNED,
  CLOSE_TRIP,
  CLOSE_USER,
  CLOSE_VEHICLE,
  canonicalHandlers,
  setServiceEnv,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  handleRequest,
  handleUndoLaunch,
  parseCloseTripChoiceQuestion,
  resetRateLimits,
  todaySaoPaulo,
  validateProposalInput,
  validateReceipt,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("fechar viagem: duas abertas perguntam e a resposta monta o cartão da escolhida", async () => {
  resetRateLimits();
  const restoreEnv = setSupabaseEnv();
  const volvoVehicle = "99999999-8888-4888-8888-888888888888";
  const volvoTrip = "aaaaaaaa-8888-4888-8888-888888888888";
  const { restore } = stubFetch({
    "trips?": () =>
      jsonOk([
        {
          id: volvoTrip,
          vehicle_id: volvoVehicle,
          status: "open",
          estimated_distance: 700,
          created_at: "2026-12-21T10:00:00Z",
        },
        {
          id: CLOSE_TRIP,
          vehicle_id: CLOSE_VEHICLE,
          status: "open",
          estimated_distance: 900,
          created_at: "2026-12-20T10:00:00Z",
        },
      ]),
    "vehicles?": () =>
      jsonOk([
        {
          id: CLOSE_VEHICLE,
          brand: "Scania",
          model: "R450",
          year: 2021,
          current_km: 201900,
        },
        {
          id: volvoVehicle,
          brand: "Volvo",
          model: "FH540",
          year: 2022,
          current_km: 150000,
        },
      ]),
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
    const pergunta = await handleRequest(binoChatRequest(CLOSE_USER, {
      role: "chat",
      message: "fecha a viagem, km de chegada 202000",
    }));
    assertEquals(pergunta.status, 200);
    const perguntaBody = await pergunta.json() as Record<string, unknown>;
    assertEquals(perguntaBody.skillProposal, undefined);
    const reply = String(perguntaBody.reply);
    assert(reply.includes("Qual caminhão é o da viagem que você quer fechar?"));
    assert(reply.includes("1) Volvo FH540 2022"));
    assert(reply.includes("2) Scania R450 2021"));
    const pending = parseCloseTripChoiceQuestion(reply);
    assertEquals(pending?.labels, ["Volvo FH540 2022", "Scania R450 2021"]);
    assertEquals(pending?.repeat, false);

    // "Scania" sozinho não é intenção de fechar: é a resposta da
    // escolha, e o km de chegada do pedido original atravessa.
    const resposta = await handleRequest(binoChatRequest(CLOSE_USER, {
      role: "chat",
      message: "Scania",
      history: [
        { role: "user", text: "fecha a viagem, km de chegada 202000" },
        { role: "bino", text: reply },
      ],
    }));
    assertEquals(resposta.status, 200);
    const body = await resposta.json() as Record<string, unknown>;
    const skill = body.skillProposal as Record<string, unknown>;
    assertEquals(skill.name, "fechar_viagem");
    assertEquals(skill.tripId, CLOSE_TRIP);
    assertEquals(skill.arrivalKm, 202000);
    assert(body.summary !== undefined);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("preservado: pendente vencido não ressuscita em abertura nova", async () => {
  const body = await confirmOpenWithPreserved(
    preservedOpenRow({ expires_at: "2020-01-01T00:00:00.000Z" }),
    "inserted",
  );
  // A viagem abre, mas o lançamento guardado vencido não volta e a
  // perda é avisada, nunca silenciosa.
  assertEquals(body.ok, true);
  assertEquals(body.proposal, undefined);
  assertEquals(body.preservedLost, true);
});

Deno.test("preservado: already_saved recupera mesmo com prazo vencido", async () => {
  // A abertura já tinha gravado e a resposta se perdeu; o prazo
  // venceu entre confirmar e repetir. A recuperação não perde o
  // preservado.
  const vencido = await confirmOpenWithPreserved(
    preservedOpenRow({ expires_at: "2020-01-01T00:00:00.000Z" }),
    "already_saved",
  );
  assertEquals(vencido.alreadySaved, true);
  assertEquals(
    (vencido.proposal as Record<string, unknown>).tripId,
    CLOSE_KEY,
  );
  assertEquals(vencido.preservedLost, undefined);

  // Cartão já confirmed também atravessa o vencimento na repetição.
  const confirmado = await confirmOpenWithPreserved(
    preservedOpenRow({
      status: "confirmed",
      expires_at: "2020-01-01T00:00:00.000Z",
    }),
    "already_saved",
  );
  assertEquals(
    (confirmado.proposal as Record<string, unknown>).tripId,
    CLOSE_KEY,
  );
});

Deno.test("comprovante: desfazer só reporta sucesso com o anexo vencido", async () => {
  const restoreEnv = setSupabaseEnv();
  const restoreService = setServiceEnv();
  let patchAttempts = 0;
  let deleteCalls = 0;
  const { calls, restore } = stubFetch(canonicalHandlers(CLOSE_USER, {
    "expenses?": () => {
      deleteCalls += 1;
      return jsonOk(deleteCalls === 1 ? [{ id: CLOSE_KEY }] : []);
    },
    "bino_attachments": () => {
      patchAttempts += 1;
      // As duas tentativas do primeiro desfazer falham; o vinculado
      // com expires_at NULL não pode ficar invisível ao expireStale
      // atrás de um sucesso fingido.
      return patchAttempts <= 2
        ? new Response(JSON.stringify({ message: "update falhou" }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        })
        : jsonOk([{ id: CLOSE_ATTACHMENT }]);
    },
    "bino_action_log": () => jsonOk([]),
  }));
  try {
    const primeiro = await handleUndoLaunch("token-de-teste", CLOSE_USER, {
      record: { table: "expenses", id: CLOSE_KEY },
    });
    assertEquals(primeiro.status, 502);
    assertEquals(patchAttempts, 2);

    // Tentar de novo cai no caminho idempotente e vence o anexo
    // antes de reportar o desfazer.
    const segundo = await handleUndoLaunch("token-de-teste", CLOSE_USER, {
      record: { table: "expenses", id: CLOSE_KEY },
    });
    assertEquals(segundo.status, 200);
    assertEquals(await segundo.json(), { ok: true, alreadyUndone: true });
    assertEquals(patchAttempts, 3);
    const patch = calls.filter((call) =>
      call.url.includes("bino_attachments") && call.method === "PATCH"
    ).at(-1);
    assertEquals(patch?.body.status, "expired");
    assert(typeof patch?.body.expires_at === "string");
  } finally {
    restore();
    restoreService();
    restoreEnv();
  }
});

// ---------------------------------------------------------------------------
// Passo 3: identidade do posto (CNPJ + GPS) na proposta
// ---------------------------------------------------------------------------

Deno.test("posto: comprovante guarda CNPJ, emissão e combustível", () => {
  const receipt = validateReceipt({
    kind: "abastecimento",
    value: 500,
    liters: 80,
    stationCnpj: "11222333000181",
    receiptIssuedAt: "2026-12-20T11:50:00-03:00",
    fuelType: "diesel_s10",
    uncertainFields: [],
  });
  assertEquals(receipt?.stationCnpj, "11222333000181");
  assertEquals(receipt?.cnpjSource, "receipt_image");
  assertEquals(receipt?.receiptIssuedAt, "2026-12-20T14:50:00.000Z");
  assertEquals(receipt?.fuelType, "diesel_s10");
});

Deno.test("posto: CNPJ inválido cai em silêncio sem travar a leitura", () => {
  const receipt = validateReceipt({
    kind: "abastecimento",
    value: 500,
    stationCnpj: "11111111111111",
    uncertainFields: [],
  });
  assertEquals(receipt?.value, 500);
  assertEquals(receipt?.stationCnpj, undefined);
});

Deno.test("posto: proposta limpa metadado torto sem recusar o cartão", () => {
  const validated = validateProposalInput({
    kind: "abastecimento",
    idempotencyKey: "22222222-2222-4222-8222-222222222222",
    tripId: "11111111-1111-4111-8111-111111111111",
    tripLabel: "Viagem",
    value: 500,
    liters: 80,
    fullTank: true,
    kmCurrent: 100000,
    date: todaySaoPaulo(),
    stationCnpj: "11111111111111",
    cnpjSource: "inventado",
    stationLocation: { latitude: 999 },
  });
  assert(validated.ok);
  if (validated.ok) {
    assertEquals(validated.proposal.stationCnpj, undefined);
    assertEquals(validated.proposal.stationLocation, undefined);
  }
});

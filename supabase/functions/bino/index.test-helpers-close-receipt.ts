// Helpers compartilhados dos testes do Bino (extraídos de index.test.ts
// na quebra por responsabilidade, quality/max-lines=350). Sem rede real:
// fetch e ambiente são simulados dentro de cada teste.
import {
  FetchHandler,
  geminiOk,
  jsonOk,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  CLOSE_ACTIVE,
  CLOSE_ATTACHMENT,
  CLOSE_CONVERSATION,
  CLOSE_KEY,
  CLOSE_PLANNED,
  CLOSE_TRIP,
  CLOSE_USER,
  CLOSE_VEHICLE,
  canonicalHandlers,
  setServiceEnv,
} from "./index.test-helpers-skill-voice-batch.ts";
import { handleConfirmSkill } from "./index.ts";
import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";

export function closeTripData() {
  return {
    trip: {
      id: CLOSE_TRIP,
      vehicle_id: CLOSE_VEHICLE,
      status: "open",
      estimated_distance: 900,
      created_at: "2026-12-20T10:00:00Z",
    },
    freights: [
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
    ],
    expenses: [{ category: "pedagio", value: 85 }],
    fuelings: [{
      station: "Posto Graal",
      total_value: 600,
      liters: 100,
      km_current: 201900,
    }],
    vehicle: {
      id: CLOSE_VEHICLE,
      brand: "Scania",
      model: "R450",
      year: 2021,
      current_km: 201900,
    },
    maintenance: [],
  };
}

export function closeCard(plannedIds: string[] = [CLOSE_PLANNED]) {
  return {
    skillProposal: {
      name: "fechar_viagem",
      idempotencyKey: CLOSE_KEY,
      tripId: CLOSE_TRIP,
      tripLabel: "Osório → São Paulo",
      vehicleLabel: "Scania R450 2021",
      arrivalKm: 202000,
      plannedFreights: plannedIds.map((id) => ({
        id,
        label: "São Paulo → Curitiba",
      })),
      activeFreightLabel: "Osório → São Paulo",
    },
  };
}

export function closeConfirmHandlers(
  snapshotState: { row: Record<string, unknown> | null },
  finish: FetchHandler = () => jsonOk({ status: "applied" }),
): Record<string, FetchHandler> {
  return canonicalHandlers(CLOSE_USER, {
    "bino_trip_close_snapshots": (call) => {
      if (call.method === "POST") {
        snapshotState.row = { ...call.body };
        return jsonOk(snapshotState.row);
      }
      if (call.method === "DELETE") {
        snapshotState.row = null;
        return jsonOk([]);
      }
      return jsonOk(snapshotState.row);
    },
    "rpc/finish_trip": finish,
    "bino_action_log": () => jsonOk([]),
    "trips?": () =>
      jsonOk([{
        id: CLOSE_TRIP,
        vehicle_id: CLOSE_VEHICLE,
        status: "open",
        estimated_distance: 900,
        finished_at: null,
        st245_revision: 7,
      }]),
    "vehicles?": () =>
      jsonOk([{
        id: CLOSE_VEHICLE,
        brand: "Scania",
        model: "R450",
        year: 2021,
        current_km: 201900,
        st245_revision: 3,
      }]),
    "freights?": () =>
      jsonOk([
        { id: CLOSE_ACTIVE, status: "in_progress", km_initial: 201100 },
        { id: CLOSE_PLANNED, status: "planned", km_initial: null },
      ]),
    "fuelings?": () => jsonOk([{ id: CLOSE_KEY, km_current: 201900 }]),
  });
}

export function receiptHandlers(uploadOk: boolean): Record<string, FetchHandler> {
  return canonicalHandlers(CLOSE_USER, {
    "profiles?": () => jsonOk([]),
    "maintenance_services?": () => jsonOk([]),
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
    "freights?": () => jsonOk([]),
    "expenses?": () => jsonOk([]),
    "fuelings?": () => jsonOk([]),
    "personal_expenses?": () => jsonOk([]),
    "generativelanguage.googleapis.com": () =>
      geminiOk("Vi o recibo. Confere o cartão e confirma pra eu lançar."),
    "storage/v1/object/receipts/": (call) =>
      uploadOk
        ? jsonOk({ Key: `receipts/${CLOSE_USER}/foto.png` })
        : new Response(
          JSON.stringify({ message: "storage fora do ar" }),
          { status: 500, headers: { "Content-Type": "application/json" } },
        ),
    "storage/v1/object/receipts": () => jsonOk([]),
    "bino_attachments": (call) => {
      if (call.method === "POST") {
        return jsonOk({
          id: CLOSE_ATTACHMENT,
          user_id: CLOSE_USER,
          conversation_id: CLOSE_CONVERSATION,
          kind: "receipt_image",
          storage_bucket: "receipts",
          storage_path: call.body.storage_path,
          mime_type: call.body.mime_type,
          size_bytes: call.body.size_bytes,
          sha256: call.body.sha256,
          status: "temporary",
          linked_table: null,
          linked_id: null,
          expires_at: call.body.expires_at,
          created_at: "2026-12-24T12:00:00.000Z",
          updated_at: "2026-12-24T12:00:00.000Z",
        });
      }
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
  });
}

export function receiptProposal() {
  return {
    proposal: {
      kind: "despesa",
      idempotencyKey: CLOSE_KEY,
      tripId: CLOSE_TRIP,
      tripLabel: "Osório → São Paulo",
      value: 85,
      category: "alimentacao",
      date: "2026-12-24",
      attachmentId: CLOSE_ATTACHMENT,
    },
  };
}

export function preservedOpenRow(
  overrides: Record<string, unknown>,
): Record<string, unknown> {
  const launchKey = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  return {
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
    ...overrides,
  };
}

export async function confirmOpenWithPreserved(
  pendingRow: Record<string, unknown>,
  outcome: string,
): Promise<Record<string, unknown>> {
  const restoreEnv = setSupabaseEnv();
  const restoreService = setServiceEnv();
  const { restore } = stubFetch(canonicalHandlers(CLOSE_USER, {
    "bino_pending_actions": (call) =>
      call.method === "POST"
        ? jsonOk({ ...pendingRow, idempotency_key: call.body.idempotency_key })
        : jsonOk(pendingRow),
    "rpc/bino_open_trip": () => jsonOk({ outcome }),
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
    return await response.json() as Record<string, unknown>;
  } finally {
    restore();
    restoreService();
    restoreEnv();
  }
}

// ---------------------------------------------------------------------------
// Motor 1 PR 4.2: busca web sob demanda só na rota técnica
// ---------------------------------------------------------------------------

export function geminiGroundingOk(text: string): Response {
  return new Response(
    JSON.stringify({
      candidates: [{
        content: { parts: [{ text }] },
        groundingMetadata: {
          groundingChunks: [
            { web: { uri: "https://www.gov.br/antt", title: "ANTT oficial" } },
          ],
          webSearchQueries: ["multa tacografo valor atual"],
        },
      }],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 40 },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

export const KB_ARLA_ROW = {
  slug: "arla-32",
  tema: "Arla 32 e luz no painel",
  body: "Luz do Arla acesa pede conferir nível e qualidade do produto.",
  tags: ["arla", "painel"],
  fonte: "Biblioteca técnica Space-Truck v1",
  versao: 1,
  vigencia_inicio: "2026-12-27",
  vigencia_fim: null,
};

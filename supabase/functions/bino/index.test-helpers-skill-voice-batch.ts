// Helpers compartilhados dos testes do Bino (extraídos de index.test.ts
// na quebra por responsabilidade, quality/max-lines=350). Sem rede real:
// fetch e ambiente são simulados dentro de cada teste.
import {
  CapturedCall,
  FetchHandler,
  jsonOk,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import { handleConfirmBatch } from "./index.ts";

// ---------------------------------------------------------------------------
// Habilidades do Bino (abrir viagem + resumo, docs/bino-habilidades.md)
// ---------------------------------------------------------------------------

export const SKILL_VEHICLE_1 = {
  id: "33333333-3333-4333-8333-333333333333",
  brand: "Scania",
  model: "R450",
  year: 2021,
};

export const SKILL_VEHICLE_2 = {
  id: "44444444-4444-4444-8444-444444444444",
  brand: "Volvo",
  model: "FH",
  year: 2020,
};

export const SKILL_KEY = "55555555-5555-4555-8555-555555555555";

// Voz do Bino por plano (faber/Qwen)
// ---------------------------------------------------------------------------

export const VOICE_ENV = {
  BINO_FABER_TTS_URL: "https://faber.exemplo.run.app",
  BINO_FABER_TTS_TOKEN: "token-faber-teste",
  BINO_QWEN_TTS_URL: "https://qwen.exemplo.modal.run",
  BINO_QWEN_TTS_TOKEN: "token-qwen-teste",
};

export function wavDeTeste(pcm: Uint8Array): Uint8Array {
  const wav = new Uint8Array(44 + pcm.length);
  const view = new DataView(wav.buffer);
  const writeText = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };
  writeText(0, "RIFF");
  view.setUint32(4, wav.length - 8, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24_000, true);
  view.setUint32(28, 48_000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, pcm.length, true);
  wav.set(pcm, 44);
  return wav;
}

export function voiceServiceOk(): Response {
  const pcm = new Uint8Array(24_000);
  const view = new DataView(pcm.buffer);
  for (let i = 0; i < 12_000; i += 1) {
    view.setInt16(i * 2, i % 2 === 0 ? 8_000 : -8_000, true);
  }
  return new Response(wavDeTeste(pcm).buffer as ArrayBuffer, {
    status: 200,
    headers: { "Content-Type": "audio/wav" },
  });
}

// WAV do jeito que o Gemini devolve: fala no chunk data e um chunk
// C2PA de proveniência depois. Tratado como PCM cru, o C2PA vira um
// estouro de ruído no final — era o ruído da prova da voz.
export function wavComC2pa(pcm: Uint8Array): Uint8Array {
  const c2paPayload = new TextEncoder().encode("proveniencia-de-teste");
  const wav = new Uint8Array(44 + pcm.length + 8 + c2paPayload.length);
  const view = new DataView(wav.buffer);
  const writeText = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };
  writeText(0, "RIFF");
  view.setUint32(4, wav.length - 8, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24_000, true);
  view.setUint32(28, 48_000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, pcm.length, true);
  wav.set(pcm, 44);
  writeText(44 + pcm.length, "C2PA");
  view.setUint32(48 + pcm.length, c2paPayload.length, true);
  wav.set(c2paPayload, 52 + pcm.length);
  return wav;
}

export function pcmDeTeste(seconds: number, amplitude: number): Uint8Array {
  const samples = Math.round(24_000 * seconds);
  const pcm = new Uint8Array(samples * 2);
  const view = new DataView(pcm.buffer);
  for (let i = 0; i < samples; i += 1) {
    view.setInt16(i * 2, i % 2 === 0 ? amplitude : -amplitude, true);
  }
  return pcm;
}

// ---------------------------------------------------------------------------
// Lote de lançamentos e simulação de frete (PR4A)
// ---------------------------------------------------------------------------

export const BATCH_TRIP_ID = "11111111-1111-4111-8111-111111111111";

export const BATCH_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

export const BATCH_ITEM_1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

export const BATCH_ITEM_2 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

export const BATCH_ITEM_3 = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

export function structuredLaunch(
  overrides: Record<string, unknown> = {},
) {
  return {
    kind: "despesa" as const,
    value: 50,
    category: "pedagio",
    description: null,
    station: null,
    liters: null,
    fullTank: null,
    kmCurrent: null,
    origin: null,
    destination: null,
    date: null,
    ...overrides,
  };
}

export function batchIntent(launches: ReturnType<typeof structuredLaunch>[]) {
  return {
    kind: "montar_lancamento" as const,
    launch: launches[0] ?? null,
    launches,
    simulation: null,
    question: null,
  };
}

export async function confirmBatchWithOutcome(
  outcome: string,
): Promise<{ response: Response; calls: CapturedCall[] }> {
  const restoreEnv = setSupabaseEnv();
  const { calls, restore } = stubFetch({
    "bino_action_log": () => jsonOk([]),
    "rpc/bino_confirm_batch": () => jsonOk({ outcome }),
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
    const response = await handleConfirmBatch("token-de-teste", "usuario-1", {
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
            kind: "frete",
            idempotencyKey: BATCH_ITEM_2,
            tripId: BATCH_TRIP_ID,
            tripLabel: "Viagem aberta",
            value: 5000,
            origin: "Osório",
            destination: "São Paulo",
            date: "2026-12-24",
          },
        ],
      },
    });
    return { response, calls };
  } finally {
    restore();
    restoreEnv();
  }
}

// ---------------------------------------------------------------------------
// PR 4B: fechar viagem, lançamento preservado e comprovante privado
// ---------------------------------------------------------------------------

export const CLOSE_USER = "11111111-2222-4333-8444-555555555555";

export const CLOSE_TRIP = "22222222-2222-4222-8222-222222222222";

export const CLOSE_VEHICLE = "33333333-3333-4333-8333-333333333333";

export const CLOSE_ACTIVE = "44444444-4444-4444-8444-444444444444";

export const CLOSE_PLANNED = "55555555-5555-4555-8555-555555555555";

export const CLOSE_KEY = "66666666-6666-4666-8666-666666666666";

export const CLOSE_CONVERSATION = "77777777-7777-4777-8777-777777777777";

export const CLOSE_ATTACHMENT = "88888888-8888-4888-8888-888888888888";

export function setServiceEnv(): () => void {
  const previous = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "chave-servico-teste");
  return () => {
    if (previous === undefined) Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY");
    else Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", previous);
  };
}

export function canonicalHandlers(
  userId: string,
  overrides: Record<string, FetchHandler> = {},
): Record<string, FetchHandler> {
  return {
    "auth/v1/user": () => jsonOk({ id: userId }),
    "rpc/bino_consume_ai_turn": () =>
      jsonOk([{
        allowed: true,
        ai_turns: 1,
        audio_turns: 0,
        image_turns: 0,
        usage_date: "2026-12-24",
      }]),
    "rpc/bino_expire_stale": () => jsonOk([]),
    "rpc/bino_append_message": () => jsonOk({ id: CLOSE_CONVERSATION }),
    "rpc/bino_resolve_pending_action": () => jsonOk(null),
    "bino_conversations": () =>
      jsonOk({
        id: CLOSE_CONVERSATION,
        user_id: userId,
        channel: "app",
        status: "active",
        created_at: "2026-12-24T12:00:00.000Z",
        updated_at: "2026-12-24T12:00:00.000Z",
        last_message_at: "2026-12-24T12:00:00.000Z",
      }),
    "bino_messages": () => jsonOk([]),
    "bino_pending_actions": (call) =>
      call.method === "POST"
        ? jsonOk({
          id: "99999999-9999-4999-8999-999999999999",
          user_id: userId,
          conversation_id: CLOSE_CONVERSATION,
          channel: "app",
          action_type: call.body.action_type,
          status: "pending",
          idempotency_key: call.body.idempotency_key,
          payload: call.body.payload,
          attachment_id: call.body.attachment_id ?? null,
          expires_at: call.body.expires_at,
          created_at: "2026-12-24T12:00:00.000Z",
        })
        : jsonOk(null),
    ...overrides,
  };
}

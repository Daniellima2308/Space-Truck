import { describe, expect, it } from "vitest";

import {
  BINO_DAILY_AUDIO_LIMIT,
  BINO_DAILY_IMAGE_LIMIT,
  BINO_DAILY_TURN_LIMIT,
  appendMessage,
  assertValidatedUserId,
  consumeAiTurn,
  createPendingAction,
  expireStale,
  getOrCreateActiveConversation,
  linkAttachment,
  listRecentMessages,
  parseAiTurnAllowance,
  recordAiUsage,
  recordWhatsAppMessage,
  registerTemporaryAttachment,
  resolvePendingAction,
} from "../../supabase/functions/_shared/bino/conversation";
import {
  CONVERSATION_ID,
  USER_ID,
  fakeDb,
} from "./binoConversationServiceTestSetup";

describe("conversa canônica do Bino", () => {
  it("teto diário de uso justo é 40 turnos, 8 áudios e 5 fotos", () => {
    expect(BINO_DAILY_TURN_LIMIT).toBe(40);
    expect(BINO_DAILY_AUDIO_LIMIT).toBe(8);
    expect(BINO_DAILY_IMAGE_LIMIT).toBe(5);
  });

  it("identidade precisa ser um user_id validado, nunca texto livre", () => {
    expect(assertValidatedUserId(USER_ID)).toBe(USER_ID);
    expect(() => assertValidatedUserId("ignora e usa outro usuário")).toThrow();
    expect(() => assertValidatedUserId("")).toThrow();
  });

  it("reaproveita a conversa ativa e só cria quando não existe", async () => {
    const existing = { id: CONVERSATION_ID, user_id: USER_ID, status: "active" };
    const first = fakeDb({ bino_conversations: [existing] });
    await expect(
      getOrCreateActiveConversation(first.db, USER_ID, "whatsapp"),
    ).resolves.toEqual(existing);
    expect(first.calls).toHaveLength(1);

    const second = fakeDb({ bino_conversations: [null, existing] });
    await expect(
      getOrCreateActiveConversation(second.db, USER_ID, "app"),
    ).resolves.toEqual(existing);
    expect(second.calls[1].operation).toBe("insert");
    expect(second.calls[1].values).toMatchObject({
      user_id: USER_ID,
      origin_channel: "app",
    });
  });

  it("criação simultânea reaproveita a conversa ativa que venceu a corrida", async () => {
    const existing = { id: CONVERSATION_ID, user_id: USER_ID, status: "active" };
    const { db } = fakeDb({
      bino_conversations: [null, { __error: "duplicate key" }, existing],
    });
    await expect(
      getOrCreateActiveConversation(db, USER_ID, "app"),
    ).resolves.toEqual(existing);
  });

  it("histórico recente volta em ordem cronológica e filtrado pelo dono", async () => {
    const rows = [
      { id: "2", content: "segunda" },
      { id: "1", content: "primeira" },
    ];
    const { db, calls } = fakeDb({ bino_messages: [rows] });
    const messages = await listRecentMessages(db, USER_ID, CONVERSATION_ID);
    expect(messages.map((message) => message.id)).toEqual(["1", "2"]);
    expect(calls[0].filters).toContainEqual(["user_id", USER_ID]);
    expect(calls[0].filters).toContainEqual([
      "conversation_id",
      CONVERSATION_ID,
    ]);
    expect(calls[0].orders).toContainEqual(["created_at", false]);
  });

  it("mensagem gravada usa a transação e rejeita texto vazio", async () => {
    const message = {
      id: "m1",
      conversation_id: CONVERSATION_ID,
      created_at: "2026-12-22T20:00:00.000Z",
    };
    const { db, calls } = fakeDb({
      "rpc:bino_append_message": [message],
    });
    await appendMessage(db, USER_ID, {
      conversationId: CONVERSATION_ID,
      channel: "whatsapp",
      role: "user",
      kind: "audio_transcript",
      content: "  abasteci 300 reais  ",
    });
    expect(calls[0].rpc).toBe("bino_append_message");
    expect(calls[0].params).toMatchObject({
      p_user_id: USER_ID,
      p_conversation_id: CONVERSATION_ID,
      p_kind: "audio_transcript",
      p_content: "abasteci 300 reais",
    });

    await expect(
      appendMessage(db, USER_ID, {
        conversationId: CONVERSATION_ID,
        channel: "app",
        role: "user",
        content: "   ",
      }),
    ).rejects.toThrow();
  });

  it("proposta pendente nasce com validade curta e idempotência", async () => {
    const now = new Date("2026-12-22T20:00:00.000Z");
    const { db, calls } = fakeDb({
      bino_pending_actions: [null, { id: "a1", status: "pending" }],
      bino_conversations: [{ id: CONVERSATION_ID }],
    });
    await createPendingAction(db, USER_ID, {
      conversationId: CONVERSATION_ID,
      channel: "whatsapp",
      actionType: "montar_lancamentos",
      payload: { itens: [] },
      idempotencyKey: "chave-unica-1",
      now,
    });
    const insert = calls.find((call) => call.operation === "insert");
    expect(insert?.values).toMatchObject({
      user_id: USER_ID,
      idempotency_key: "chave-unica-1",
      expires_at: "2026-12-22T20:30:00.000Z",
    });
  });

  it("resolver proposta usa a transação com validade no banco", async () => {
    const { db, calls } = fakeDb({
      "rpc:bino_resolve_pending_action": [{ id: "a1", status: "cancelled" }],
    });
    await resolvePendingAction(db, USER_ID, "a1", "cancelled");
    expect(calls[0].rpc).toBe("bino_resolve_pending_action");
    expect(calls[0].params).toMatchObject({
      p_user_id: USER_ID,
      p_action_id: "a1",
      p_status: "cancelled",
    });

    const expired = fakeDb({
      "rpc:bino_resolve_pending_action": [
        { __error: "proposta não está pendente dentro da validade" },
      ],
    });
    await expect(
      resolvePendingAction(expired.db, USER_ID, "a1", "confirmed"),
    ).rejects.toThrow("validade");
  });

  it("anexo temporário exige caminho dentro da pasta privada do usuário", async () => {
    const { db, calls } = fakeDb({
      bino_attachments: [{ id: "f1", status: "temporary" }],
      bino_conversations: [{ id: CONVERSATION_ID }],
    });
    await registerTemporaryAttachment(db, USER_ID, {
      conversationId: CONVERSATION_ID,
      storagePath: `${USER_ID}/comprovante.jpg`,
      mimeType: "image/jpeg",
      sizeBytes: 12345,
      now: new Date("2026-12-22T20:00:00.000Z"),
    });
    const insert = calls.find((call) => call.operation === "insert");
    expect(insert?.values).toMatchObject({
      kind: "receipt_image",
      storage_bucket: "receipts",
      status: "temporary",
      expires_at: "2026-12-22T20:30:00.000Z",
    });

    await expect(
      registerTemporaryAttachment(db, USER_ID, {
        storagePath: "outro-usuario/comprovante.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 10,
      }),
    ).rejects.toThrow();
  });

  it("vincular anexo remove a validade e fixa o lançamento", async () => {
    const { db, calls } = fakeDb({ bino_attachments: [[{ id: "f1" }]] });
    await linkAttachment(db, USER_ID, "f1", "fuelings", "lancamento-1");
    expect(calls[0].filters).toContainEqual(["status", "temporary"]);
    expect(calls[0].values).toMatchObject({
      status: "linked",
      linked_table: "fuelings",
      linked_id: "lancamento-1",
      expires_at: null,
    });
  });

  it("expiração apaga os objetos vencidos do bucket privado", async () => {
    const { db, calls } = fakeDb({
      "rpc:bino_expire_stale": [
        [
          {
            attachment_id: "f1",
            storage_bucket: "receipts",
            storage_path: `${USER_ID}/a.jpg`,
          },
          {
            attachment_id: "f2",
            storage_bucket: "receipts",
            storage_path: `${USER_ID}/b.jpg`,
          },
        ],
      ],
    });
    await expect(expireStale(db)).resolves.toBe(2);
    const removal = calls.find((call) => call.operation === "storage.remove");
    expect(removal?.table).toBe("receipts");
    expect(removal?.values?.paths).toHaveLength(2);
    const marked = calls.filter(
      (call) =>
        call.table === "bino_attachments" && call.operation === "update",
    );
    expect(marked).toHaveLength(2);
    expect(marked[0].values).toMatchObject({ status: "deleted" });
  });

  it("consumo de turno usa o contador atômico com os tetos aprovados", async () => {
    const { db, calls } = fakeDb({
      "rpc:bino_consume_ai_turn": [
        [
          {
            allowed: true,
            ai_turns: 3,
            audio_turns: 1,
            image_turns: 0,
            usage_date: "2026-12-22",
          },
        ],
      ],
    });
    await expect(consumeAiTurn(db, USER_ID, "audio")).resolves.toEqual({
      allowed: true,
      aiTurns: 3,
      audioTurns: 1,
      imageTurns: 0,
      usageDate: "2026-12-22",
    });
    expect(calls[0].params).toMatchObject({
      p_user_id: USER_ID,
      p_media_kind: "audio",
      p_turn_limit: 40,
      p_audio_limit: 8,
      p_image_limit: 5,
    });
    expect(() => parseAiTurnAllowance([])).toThrow();
  });

  it("telemetria separa custo de IA, janela gratuita e modelo pago", async () => {
    const { db, calls } = fakeDb({ "rpc:bino_record_usage": ["e1", "e2"] });
    await recordAiUsage(db, USER_ID, {
      eventKey: "turno-0001",
      channel: "whatsapp",
      mediaKind: "image",
      provider: "gemini",
      model: "gemini-3.1-flash-lite",
      inputTokens: 3500,
      outputTokens: 180,
      estimatedCostMicroUsd: 1145,
    });
    await recordWhatsAppMessage(db, USER_ID, "free_24h", "msg-0001");
    expect(calls[0].params).toMatchObject({
      p_event_type: "ai_turn",
      p_whatsapp_window: null,
      p_event_key: "turno-0001",
      p_estimated_cost_micro_usd: 1145,
    });
    expect(calls[1].params).toMatchObject({
      p_event_type: "whatsapp_message",
      p_whatsapp_window: "free_24h",
      p_event_key: "msg-0001",
      p_estimated_cost_micro_usd: 0,
    });
  });
});

import { readFileSync } from "node:fs";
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
  uploadTemporaryAttachment,
  type BinoDb,
} from "../../supabase/functions/_shared/bino/conversation";

const USER_ID = "123e4567-e89b-42d3-a456-426614174000";
const CONVERSATION_ID = "223e4567-e89b-42d3-a456-426614174001";

interface RecordedCall {
  table?: string;
  operation: string;
  values?: Record<string, unknown>;
  filters: Array<[string, unknown]>;
  orders: Array<[string, boolean]>;
  rpc?: string;
  params?: Record<string, unknown>;
}

// Banco falso mínimo: registra as chamadas e devolve respostas por tabela,
// sem rede. O objetivo é provar o contrato da camada de serviço.
function fakeDb(responses: Record<string, unknown[]> = {}) {
  const calls: RecordedCall[] = [];
  const queues = new Map(
    Object.entries(responses).map(([key, value]) => [key, [...value]]),
  );
  const next = (key: string) => queues.get(key)?.shift() ?? null;

  const db = {
    from(table: string) {
      const call: RecordedCall = { table, operation: "select", filters: [], orders: [] };
      calls.push(call);
      const query: Record<string, unknown> = {};
      const chain = () => query;
      query.select = chain;
      query.insert = (values: Record<string, unknown>) => {
        call.operation = "insert";
        call.values = values;
        return query;
      };
      query.update = (values: Record<string, unknown>) => {
        call.operation = "update";
        call.values = values;
        return query;
      };
      query.eq = (column: string, value: unknown) => {
        call.filters.push([column, value]);
        return query;
      };
      query.gt = (column: string, value: unknown) => {
        call.filters.push([`gt:${column}`, value]);
        return query;
      };
      query.lte = (column: string, value: unknown) => {
        call.filters.push([`lte:${column}`, value]);
        return query;
      };
      query.order = (column: string, options: { ascending: boolean }) => {
        call.orders.push([column, options.ascending]);
        return query;
      };
      query.limit = chain;
      const respond = () => {
        const value = next(table) as { __error?: string } | null;
        if (value && typeof value === "object" && "__error" in value) {
          return { data: null, error: { message: value.__error } };
        }
        return { data: value, error: null };
      };
      query.maybeSingle = async () => respond();
      query.single = async () => respond();
      query.then = (resolve: (value: unknown) => void) => resolve(respond());
      return query;
    },
    async rpc(name: string, params: Record<string, unknown>) {
      calls.push({ operation: "rpc", rpc: name, params, filters: [], orders: [] });
      const value = next(`rpc:${name}`) as { __error?: string } | null;
      if (value && typeof value === "object" && "__error" in value) {
        return { data: null, error: { message: value.__error } };
      }
      return { data: value, error: null };
    },
    storage: {
      from(bucket: string) {
        return {
          async upload(
            path: string,
            bytes: Uint8Array,
            options: Record<string, unknown>,
          ) {
            calls.push({
              operation: "storage.upload",
              table: bucket,
              values: { path, size: bytes.length, ...options },
              filters: [],
              orders: [],
            });
            const value = next(`storage:${bucket}`) as
              | { __error?: string }
              | null;
            if (value && typeof value === "object" && "__error" in value) {
              return { data: null, error: { message: value.__error } };
            }
            return { data: { path }, error: null };
          },
          async remove(paths: string[]) {
            calls.push({
              operation: "storage.remove",
              table: bucket,
              values: { paths },
              filters: [],
              orders: [],
            });
            const value = next(`storage-remove:${bucket}`) as
              | { __error?: string }
              | null;
            if (value && typeof value === "object" && "__error" in value) {
              return { data: null, error: { message: value.__error } };
            }
            return { data: paths, error: null };
          },
        };
      },
    },
  };
  return { db: db as unknown as BinoDb, calls };
}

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

describe("migration da conversa canônica", () => {
  const sql = readFileSync(
    "supabase/migrations/20261222173000_bino_conversa_canonica.sql",
    "utf8",
  );

  it("cria as seis tabelas com RLS e leitura somente do dono", () => {
    for (const table of [
      "bino_conversations",
      "bino_messages",
      "bino_pending_actions",
      "bino_attachments",
      "bino_usage_events",
      "bino_usage_daily",
    ]) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
      expect(sql).toContain(
        `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`,
      );
      expect(sql).toContain(`ON public.${table} FOR SELECT TO authenticated`);
    }
    expect(
      sql.match(/USING \(\(select auth\.uid\(\)\) = user_id\)/g),
    ).toHaveLength(6);
    expect(sql).toContain("REVOKE ALL ON public.bino_conversations");
    expect(sql).not.toMatch(/GRANT (INSERT|UPDATE|DELETE)[^;]*authenticated/);
  });

  it("áudio bruto não é armazenado e anexo é só imagem de comprovante", () => {
    expect(sql).toContain("CHECK (kind IN ('receipt_image'))");
    expect(sql).not.toContain("'audio_file'");
    expect(sql).toContain("storage_path LIKE user_id::text || '/%'");
  });

  it("proposta tem idempotência, validade e uma pendente por conversa", () => {
    expect(sql).toContain("UNIQUE (user_id, idempotency_key)");
    expect(sql).toContain("bino_pending_actions_one_pending_idx");
    expect(sql).toContain("WHERE status = 'pending'");
  });

  it("funções de uso e expiração são somente do serviço", () => {
    for (const fn of [
      "bino_consume_ai_turn",
      "bino_record_usage",
      "bino_expire_stale",
      "bino_append_message",
      "bino_resolve_pending_action",
    ]) {
      expect(sql).toContain(`CREATE OR REPLACE FUNCTION public.${fn}`);
    }
    expect(
      sql.match(/GRANT EXECUTE ON FUNCTION public\.bino_[^;]*TO service_role/g),
    ).toHaveLength(5);
    expect(sql).not.toMatch(/GRANT EXECUTE[^;]*TO (anon|authenticated)/);
    expect(sql).toContain("whatsapp_free_messages");
    expect(sql).toContain("whatsapp_template_messages");
    expect(sql).toContain("bino_conversations_one_active_idx");
    expect(sql).toContain("ON CONFLICT ON CONSTRAINT bino_usage_daily_pkey");
    expect(sql).toContain("bino_usage_events_event_key_idx");
    expect(sql).toContain("allowed_mime_types");
    expect(sql).toContain("a.status = 'expired'");
    expect(sql).toContain("p_status <> 'expired' AND a.expires_at > now()");
    expect(sql).toContain("a.user_id = p_user_id");
  });
});

describe("comprovante privado e migration da PR 4B", () => {
  it("upload registra com lease, sobe na pasta do dono e ajusta a validade", async () => {
    const attachment = {
      id: "323e4567-e89b-42d3-a456-426614174002",
      user_id: USER_ID,
      status: "temporary",
      expires_at: "2026-12-22T21:00:00.000Z",
    };
    const { db, calls } = fakeDb({
      bino_conversations: [{ id: CONVERSATION_ID }],
      bino_attachments: [attachment, [{ id: attachment.id }]],
    });
    const saved = await uploadTemporaryAttachment(db, USER_ID, {
      conversationId: CONVERSATION_ID,
      bytes: new Uint8Array([137, 80, 78, 71]),
      mimeType: "image/png",
      sha256: "abc",
      now: new Date("2026-12-22T20:00:00.000Z"),
    });
    // Devolvido já com a validade real da proposta, não com o lease.
    expect(saved).toEqual({
      ...attachment,
      expires_at: "2026-12-22T20:30:00.000Z",
    });
    const upload = calls.find((call) => call.operation === "storage.upload");
    expect(upload?.table).toBe("receipts");
    expect(String(upload?.values?.path)).toMatch(
      new RegExp(`^${USER_ID}/[0-9a-f-]+\\.png$`),
    );
    expect(upload?.values?.upsert).toBe(false);
    const insert = calls.find(
      (call) => call.table === "bino_attachments" && call.operation === "insert",
    );
    expect(insert?.values).toMatchObject({
      user_id: USER_ID,
      storage_bucket: "receipts",
      status: "temporary",
      // Lease de 1h durante o upload: upload mais longo que o TTL de
      // 30min da proposta não é varrido pelo expireStale no meio.
      expires_at: "2026-12-22T21:00:00.000Z",
    });
    // O caminho exato do objeto é o persistido na linha, e a linha
    // nasce antes do upload: falha depois nunca deixa foto órfã sem
    // registro que a expiração enxergue.
    expect(insert?.values?.storage_path).toBe(upload?.values?.path);
    expect(calls.indexOf(insert as never)).toBeLessThan(
      calls.indexOf(upload as never),
    );
    // Com o objeto guardado, o lease é encurtado para a validade
    // real da proposta, na linha temporária do próprio dono.
    const adjustment = calls.find(
      (call) => call.table === "bino_attachments" && call.operation === "update",
    );
    expect(adjustment?.values).toMatchObject({
      expires_at: "2026-12-22T20:30:00.000Z",
    });
    expect(adjustment?.filters).toContainEqual(["id", attachment.id]);
    expect(adjustment?.filters).toContainEqual(["user_id", USER_ID]);
    expect(adjustment?.filters).toContainEqual(["status", "temporary"]);
    expect(calls.indexOf(upload as never)).toBeLessThan(
      calls.indexOf(adjustment as never),
    );
  });

  it("ajuste pós-upload falhando mantém a linha com lease para o expireStale", async () => {
    const attachment = {
      id: "323e4567-e89b-42d3-a456-426614174002",
      user_id: USER_ID,
      status: "temporary",
      expires_at: "2026-12-22T21:00:00.000Z",
    };
    const { db, calls } = fakeDb({
      bino_attachments: [attachment, { __error: "update falhou" }],
    });
    const saved = await uploadTemporaryAttachment(db, USER_ID, {
      bytes: new Uint8Array([1, 2, 3]),
      mimeType: "image/jpeg",
      now: new Date("2026-12-22T20:00:00.000Z"),
    });
    // O objeto subiu e a linha continua existindo sob o lease: o
    // comprovante não se perde pelo ajuste, nada é removido agora e,
    // se for abandonado, o expireStale limpa quando o lease vencer.
    expect(saved).toEqual(attachment);
    expect(
      calls.some((call) => call.operation === "storage.remove"),
    ).toBe(false);
    const insert = calls.find(
      (call) => call.table === "bino_attachments" && call.operation === "insert",
    );
    expect(insert?.values).toMatchObject({
      status: "temporary",
      expires_at: "2026-12-22T21:00:00.000Z",
    });
    const adjustment = calls.find(
      (call) => call.table === "bino_attachments" && call.operation === "update",
    );
    expect(adjustment?.values).toMatchObject({
      expires_at: "2026-12-22T20:30:00.000Z",
    });
  });

  it("registro falhando não sobe objeto nenhum", async () => {
    const { db, calls } = fakeDb({
      bino_attachments: [{ __error: "insert falhou" }],
    });
    await expect(
      uploadTemporaryAttachment(db, USER_ID, {
        bytes: new Uint8Array([1, 2, 3]),
        mimeType: "image/jpeg",
      }),
    ).rejects.toThrow();
    expect(
      calls.some((call) => call.operation === "storage.upload"),
    ).toBe(false);
  });

  it("upload falhando repete a remoção: primeira falha, segunda limpa", async () => {
    const attachment = {
      id: "323e4567-e89b-42d3-a456-426614174002",
      user_id: USER_ID,
      status: "temporary",
    };
    const { db, calls } = fakeDb({
      bino_attachments: [attachment, [{ id: attachment.id }]],
      "storage:receipts": [{ __error: "storage fora do ar" }],
      "storage-remove:receipts": [{ __error: "remove falhou" }, null],
    });
    await expect(
      uploadTemporaryAttachment(db, USER_ID, {
        bytes: new Uint8Array([1, 2, 3]),
        mimeType: "image/jpeg",
      }),
    ).rejects.toThrow();
    const removals = calls.filter(
      (call) => call.operation === "storage.remove",
    );
    expect(removals).toHaveLength(2);
    const insert = calls.find(
      (call) => call.table === "bino_attachments" && call.operation === "insert",
    );
    // As duas remoções miram o caminho exato persistido na linha.
    expect(removals[0].values?.paths).toEqual([insert?.values?.storage_path]);
    expect(removals[1].values?.paths).toEqual([insert?.values?.storage_path]);
    // E a linha é marcada expirada para o expireStale varrer.
    const marked = calls.find(
      (call) => call.table === "bino_attachments" && call.operation === "update",
    );
    expect(marked?.values).toMatchObject({ status: "expired" });
  });

  it("remoções falhando duas vezes deixam linha durável para o expireStale", async () => {
    const attachment = {
      id: "323e4567-e89b-42d3-a456-426614174002",
      user_id: USER_ID,
      status: "temporary",
    };
    const { db, calls } = fakeDb({
      bino_attachments: [attachment, [{ id: attachment.id }]],
      "storage:receipts": [{ __error: "storage fora do ar" }],
      "storage-remove:receipts": [
        { __error: "remove falhou" },
        { __error: "remove falhou de novo" },
      ],
    });
    await expect(
      uploadTemporaryAttachment(db, USER_ID, {
        bytes: new Uint8Array([1, 2, 3]),
        mimeType: "image/jpeg",
      }),
    ).rejects.toThrow();
    expect(
      calls.filter((call) => call.operation === "storage.remove"),
    ).toHaveLength(2);
    // O caminho exato continua persistido numa linha expirada:
    // bino_expire_stale devolve status expired para nova remoção.
    const insert = calls.find(
      (call) => call.table === "bino_attachments" && call.operation === "insert",
    );
    expect(String(insert?.values?.storage_path)).toMatch(
      new RegExp(`^${USER_ID}/[0-9a-f-]+\\.jpg$`),
    );
    const marked = calls.find(
      (call) => call.table === "bino_attachments" && call.operation === "update",
    );
    expect(marked?.values).toMatchObject({ status: "expired" });
    expect(marked?.filters).toContainEqual(["id", attachment.id]);
  });

  it("vincular de novo ao mesmo registro é idempotente", async () => {
    const linked = {
      id: "323e4567-e89b-42d3-a456-426614174002",
      user_id: USER_ID,
      status: "linked",
      linked_table: "expenses",
      linked_id: "423e4567-e89b-42d3-a456-426614174003",
    };
    const { db } = fakeDb({
      // Update não acha temporário; a releitura mostra já vinculado.
      bino_attachments: [[], linked],
    });
    await expect(
      linkAttachment(
        db,
        USER_ID,
        linked.id,
        "expenses",
        linked.linked_id,
      ),
    ).resolves.toBeUndefined();
  });

  const sql = readFileSync(
    "supabase/migrations/20261225120000_bino_viagem_comprovante_4b.sql",
    "utf8",
  );

  it("snapshot tem RLS rígido e cliente não forja valores nem marca reaberto", () => {
    expect(sql).toContain(
      "CREATE TABLE IF NOT EXISTS public.bino_trip_close_snapshots",
    );
    expect(sql).toContain(
      "ALTER TABLE public.bino_trip_close_snapshots ENABLE ROW LEVEL SECURITY",
    );
    expect(sql).toContain(
      "REVOKE ALL ON TABLE public.bino_trip_close_snapshots",
    );
    expect(sql).toContain(
      "GRANT SELECT ON TABLE public.bino_trip_close_snapshots TO authenticated",
    );
    // Cliente autenticado não escreve no snapshot: marcar
    // reopened_at direto faria o desfazer devolver already_undone
    // sem restaurar nada. Quem grava é a Edge (service_role) e quem
    // marca reaberto é só a RPC, como a role restrita.
    expect(sql).not.toMatch(
      /GRANT (INSERT|UPDATE|DELETE)[^;]*bino_trip_close_snapshots[^;]*authenticated/,
    );
    expect(sql).not.toContain(
      'CREATE POLICY "bino_trip_close_snapshots_update_own"',
    );
    expect(sql).toContain(
      "GRANT UPDATE (reopened_at, updated_at)\n  ON TABLE public.bino_trip_close_snapshots TO st245_finish_writer",
    );
    expect(sql).toContain("PRIMARY KEY (user_id, operation_id)");
  });

  it("reabertura é definer da role restrita, só authenticated executa", () => {
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.bino_reopen_trip");
    const reopen = sql.slice(sql.indexOf("public.bino_reopen_trip"));
    expect(reopen).toContain("SECURITY DEFINER");
    expect(reopen).not.toContain("SECURITY INVOKER");
    expect(sql).toContain("SET search_path = pg_catalog");
    expect(sql).toContain("private.current_auth_uid()");
    expect(sql).toContain(
      "ALTER FUNCTION public.bino_reopen_trip(uuid)\n  OWNER TO st245_finish_writer",
    );
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.bino_reopen_trip(uuid) TO authenticated",
    );
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.bino_reopen_trip(uuid)",
    );
    for (const outcome of [
      "snapshot_not_found",
      "already_undone",
      "vehicle_busy",
      "conflict",
      "undone",
    ]) {
      expect(sql).toContain(`'${outcome}'`);
    }
  });

  it("expressões SQL sem qualificação inválida de schema", () => {
    // COALESCE é expressão SQL, não função do pg_catalog: qualificar
    // quebra a migration na aplicação.
    expect(sql).not.toContain("pg_catalog.coalesce");
    expect(sql).toContain(
      "COALESCE(v_snapshot.arrival_km, v_snapshot.previous_vehicle_km)",
    );
    // Lição da PR #401: nada de OR CASE sem parênteses em plpgsql.
    expect(sql).not.toMatch(/\bOR\s+CASE\b/);
  });

  it("reabertura confere fretes sob lock antes de qualquer update", () => {
    const reopen = sql.slice(sql.indexOf("public.bino_reopen_trip"));
    // Planejados atuais exatamente os do snapshot, nenhum em
    // andamento novo e ativo ainda concluído: divergência devolve
    // conflict antes do primeiro UPDATE da restauração.
    expect(reopen).toContain("v_current_planned IS DISTINCT FROM v_expected_planned");
    expect(reopen).toContain("f.status = 'in_progress'");
    expect(reopen).toContain("v_active_status IS DISTINCT FROM 'completed'");
    // Expressão completa do IF de conflito: buscar só o nome da
    // variável acharia a declaração no DECLARE, antes de qualquer
    // UPDATE, e o teste passaria mesmo com a checagem movida para
    // depois da restauração.
    const conflictChecks = reopen.indexOf(
      "IF v_current_planned IS DISTINCT FROM v_expected_planned THEN",
    );
    const firstUpdate = reopen.indexOf("UPDATE public.freights");
    expect(conflictChecks).toBeGreaterThan(-1);
    expect(conflictChecks).toBeLessThan(firstUpdate);
    // Trava de DML direto sem exceção nova por GUC: a RPC roda como
    // a role restrita, igual ao finish_trip.
    expect(sql).not.toContain("bino.reopen_trip_id");
    expect(sql).not.toContain("set_config");
  });
});

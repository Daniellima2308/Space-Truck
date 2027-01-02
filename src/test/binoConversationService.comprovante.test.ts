import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  expireStale,
  linkAttachment,
  uploadTemporaryAttachment,
} from "../../supabase/functions/_shared/bino/conversation";
import {
  CONVERSATION_ID,
  USER_ID,
  fakeDb,
} from "./binoConversationServiceTestSetup";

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

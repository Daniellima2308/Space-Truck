import { describe, expect, it, vi } from "vitest";
import {
  createPost,
  fetchFeedPosts,
  reactionKindForPost,
  reactionLabel,
  timeAgoLabel,
  toggleReaction,
  toggleSave,
  validateCommentBody,
  validatePostBody,
} from "./posts";
import type { SpacePxDb } from "./communities";

/** Banco falso: devolve por tabela o resultado configurado e registra chamadas. */
function fakeDb(results: Record<string, { data?: unknown; error?: { message: string; code?: string } | null }>) {
  const calls: Array<{ table: string; op: string; values?: unknown; filters: Array<[string, unknown]> }> = [];
  const db = {
    from(table: string) {
      const call = { table, op: "select", values: undefined as unknown, filters: [] as Array<[string, unknown]> };
      calls.push(call);
      const result = results[table] ?? { data: [], error: null };
      const builder: Record<string, unknown> = {
        select: vi.fn(() => builder),
        insert: vi.fn((values: unknown) => {
          call.op = "insert";
          call.values = values;
          return builder;
        }),
        update: vi.fn((values: unknown) => {
          call.op = "update";
          call.values = values;
          return builder;
        }),
        delete: vi.fn(() => {
          call.op = "delete";
          return builder;
        }),
        eq: vi.fn((column: string, value: unknown) => {
          call.filters.push([column, value]);
          return builder;
        }),
        in: vi.fn((column: string, values: unknown) => {
          call.filters.push([column, values]);
          return builder;
        }),
        is: vi.fn(() => builder),
        gt: vi.fn(() => builder),
        or: vi.fn(() => builder),
        order: vi.fn(() => builder),
        limit: vi.fn(() => builder),
        single: vi.fn(async () => ({
          data: Array.isArray(result.data) ? (result.data[0] ?? null) : (result.data ?? null),
          error: result.error ?? null,
        })),
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({ data: result.data ?? [], error: result.error ?? null }).then(resolve),
      };
      return builder;
    },
  };
  return { db: db as unknown as SpacePxDb, calls };
}

const post = {
  id: "post-1",
  community_id: "comunidade-1",
  author_id: "autor-1",
  kind: "dica" as const,
  body: "Posto bom no km 10",
  media_type: "none" as const,
  media_url: null,
  created_at: "2026-12-14T10:00:00.000Z",
  updated_at: "2026-12-14T10:00:00.000Z",
  deleted_at: null,
};

describe("botão inteligente e validações", () => {
  it("dica reage Útil e post normal reage Curtir", () => {
    expect(reactionKindForPost("dica")).toBe("util");
    expect(reactionKindForPost("post")).toBe("curtir");
    expect(reactionLabel("dica")).toBe("Útil");
    expect(reactionLabel("post")).toBe("Curtir");
  });

  it("valida texto do post e do comentário em pt-BR", () => {
    expect(validatePostBody("  ")).toMatch(/Escreve/);
    expect(validatePostBody("oi")).toBeNull();
    expect(validatePostBody("a".repeat(1001))).toMatch(/1000/);
    expect(validateCommentBody("")).toMatch(/comentário/);
    expect(validateCommentBody("boa")).toBeNull();
  });

  it("tempo relativo simples", () => {
    const now = new Date("2026-12-14T12:00:00.000Z");
    expect(timeAgoLabel("2026-12-14T11:59:30.000Z", now)).toBe("agora");
    expect(timeAgoLabel("2026-12-14T11:30:00.000Z", now)).toBe("há 30 min");
    expect(timeAgoLabel("2026-12-14T10:00:00.000Z", now)).toBe("há 2 h");
    expect(timeAgoLabel("2026-12-11T12:00:00.000Z", now)).toBe("há 3 dias");
  });
});

describe("feed", () => {
  it("monta cartão com autor, comunidade, contagens e estados meus", async () => {
    const { db } = fakeDb({
      space_px_posts: { data: [post] },
      space_px_profiles: {
        data: [{ user_id: "autor-1", display_name: "Daniel", nickname: "Beicinho" }],
      },
      space_px_reactions: {
        data: [
          { post_id: "post-1", user_id: "eu" },
          { post_id: "post-1", user_id: "outro" },
        ],
      },
      space_px_comments: { data: [{ post_id: "post-1" }] },
      space_px_saves: { data: [{ post_id: "post-1" }] },
    });
    const feed = await fetchFeedPosts("eu", null, new Map([["comunidade-1", "Manutenção"]]), db);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      authorName: "Beicinho",
      communityName: "Manutenção",
      reactionCount: 2,
      reactedByMe: true,
      commentCount: 1,
      savedByMe: true,
    });
  });

  it("falha parcial de nomes não derruba feed nem comentários", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const feedDb = fakeDb({
      space_px_posts: { data: [post] },
      space_px_profiles: { error: { message: "profiles falhou" } },
    });
    await expect(fetchFeedPosts("eu", null, new Map(), feedDb.db)).resolves.toHaveLength(1);
    expect(errorSpy).toHaveBeenCalledWith(
      "Falha parcial ao montar o feed do Space PX", expect.anything(),
    );

    const { fetchComments } = await import("./posts");
    const comment = {
      id: "c1", post_id: "post-1", author_id: "autor-1", body: "boa",
      audio_url: null, created_at: "2026-12-14T10:00:00.000Z", deleted_at: null,
    };
    const commentsDb = fakeDb({
      space_px_comments: { data: [comment] },
      space_px_profiles: { error: { message: "profiles falhou" } },
    });
    await expect(fetchComments("post-1", commentsDb.db)).resolves.toHaveLength(1);
    expect(errorSpy).toHaveBeenCalledWith(
      "Falha ao carregar nomes dos comentários do Space PX", expect.anything(),
    );
    errorSpy.mockRestore();
  });

  it("filtro de seguidas sem nenhuma comunidade não busca nada", async () => {
    const { db, calls } = fakeDb({});
    await expect(fetchFeedPosts("eu", [], new Map(), db)).resolves.toEqual([]);
    expect(calls).toHaveLength(0);
  });
});

describe("escrever", () => {
  it("cria post com id do cliente e texto aparado", async () => {
    const { db, calls } = fakeDb({ space_px_posts: { data: post } });
    await createPost("eu", { communityId: "comunidade-1", kind: "dica", body: "  oi  " }, "post-1", db);
    expect(calls[0].values).toMatchObject({ id: "post-1", author_id: "eu", body: "oi", media_type: "none" });
  });

  it("reação usa o tipo do botão inteligente e desfaz apagando a minha", async () => {
    const insert = fakeDb({ space_px_reactions: { data: [] } });
    await expect(toggleReaction("eu", post, false, insert.db)).resolves.toBe(true);
    expect(insert.calls[0].values).toMatchObject({ kind: "util", user_id: "eu" });

    const remove = fakeDb({ space_px_reactions: { data: [] } });
    await expect(toggleReaction("eu", post, true, remove.db)).resolves.toBe(false);
    expect(remove.calls[0].op).toBe("delete");
  });

  it("salvar duplicado conta como já salvo", async () => {
    const { db } = fakeDb({
      space_px_saves: { error: { message: "duplicate", code: "23505" } },
    });
    await expect(toggleSave("eu", "post-1", false, db)).resolves.toBe(true);
  });
});

describe("comentários e apagar", () => {
  it("busca comentários, adiciona e apaga o próprio post", async () => {
    const { fetchComments, addComment, deleteOwnPost } = await import("./posts");
    const comment = {
      id: "c1", post_id: "post-1", author_id: "autor-1", body: "boa",
      audio_url: null, created_at: "2026-12-14T10:00:00.000Z", deleted_at: null,
    };
    const list = fakeDb({
      space_px_comments: { data: [comment] },
      space_px_profiles: { data: [{ user_id: "autor-1", display_name: "Daniel", nickname: null }] },
    });
    const loaded = await fetchComments("post-1", list.db);
    expect(loaded[0].authorName).toBe("Daniel");

    const add = fakeDb({ space_px_comments: { data: comment } });
    await expect(addComment("eu", "post-1", "  boa  ", "c1", add.db)).resolves.toMatchObject({ id: "c1" });
    expect(add.calls[0].values).toMatchObject({ body: "boa", author_id: "eu" });

    const del = fakeDb({ space_px_posts: { data: [{ id: "post-1" }] } });
    await expect(deleteOwnPost("eu", "post-1", del.db)).resolves.toBe(true);
    expect(del.calls[0].op).toBe("update");
  });

  it("erro do banco vira exceção simples, sem SQL na mensagem", async () => {
    const { db } = fakeDb({
      space_px_posts: { error: { message: 'relation "space_px_posts" does not exist' } },
    });
    await expect(fetchFeedPosts("eu", null, new Map(), db)).rejects.toThrow(
      "Falha ao carregar o feed do Space PX",
    );
  });
});


describe("retry idempotente", () => {
  it("createPost com 23505 devolve o post já criado", async () => {
    let calls = 0;
    // Simula conflito no insert e sucesso na busca pelo id.
    const conflict = {
      from() {
        const builder: Record<string, unknown> = {
          insert: () => builder,
          select: () => builder,
          eq: () => builder,
          single: async () =>
            calls++ === 0
              ? { data: null, error: { message: "duplicate", code: "23505" } }
              : { data: post, error: null },
        };
        return builder;
      },
    };
    await expect(
      createPost("eu", { communityId: "comunidade-1", kind: "dica", body: "oi" }, "post-1", conflict as never),
    ).resolves.toMatchObject({ id: "post-1" });
  });
});

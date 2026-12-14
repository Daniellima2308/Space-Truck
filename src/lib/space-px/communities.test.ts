import { describe, expect, it, vi } from "vitest";
import {
  communityRequestStatusLabel,
  fetchCommunities,
  fetchCommunityFollows,
  fetchMyCommunityRequests,
  filterCommunities,
  followedCommunityIds,
  followerCounts,
  followCommunity,
  requestCommunity,
  unfollowCommunity,
  validateCommunityRequest,
  type SpacePxDb,
} from "./communities";
import type { SpacePxCommunity } from "./types";

function community(overrides: Partial<SpacePxCommunity> = {}): SpacePxCommunity {
  return {
    id: "comunidade-1",
    slug: "avisos",
    name: "Avisos",
    description: "Avisos de estrada",
    created_by: null,
    status: "ativa",
    created_at: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
}

/** Banco falso mínimo: registra tabela, filtros e valores escritos. */
function fakeDb(result: { data?: unknown; error?: { message: string; code?: string } | null }) {
  const calls: Array<{ table: string; op: string; values?: unknown; filters: Array<[string, string]> }> = [];
  const db = {
    from(table: string) {
      const call = { table, op: "select", values: undefined as unknown, filters: [] as Array<[string, string]> };
      calls.push(call);
      const builder = {
        select: vi.fn(() => builder),
        insert: vi.fn((values: unknown) => {
          call.op = "insert";
          call.values = values;
          return builder;
        }),
        delete: vi.fn(() => {
          call.op = "delete";
          return builder;
        }),
        eq: vi.fn((column: string, value: string) => {
          call.filters.push([column, value]);
          return builder;
        }),
        gt: vi.fn(() => builder),
        or: vi.fn(() => builder),
        order: vi.fn(() => builder),
        limit: vi.fn(() => builder),
        single: vi.fn(async () => ({
          data: result.data ?? null,
          error: result.error ?? null,
        })),
        then: (
          resolve: (value: { data: unknown; error: unknown }) => unknown,
          reject?: (reason: unknown) => unknown,
        ) =>
          Promise.resolve({
            data: result.data ?? null,
            error: result.error ?? null,
          }).then(resolve, reject),
      };
      return builder;
    },
  };
  return { db: db as unknown as SpacePxDb, calls };
}

describe("validateCommunityRequest", () => {
  it("exige nome", () => {
    expect(
      validateCommunityRequest({ name: "  ", description: "", reason: "" }),
    ).toMatch(/nome/i);
  });

  it("aceita só o nome (descrição e motivo são opcionais)", () => {
    expect(
      validateCommunityRequest({ name: "Comida e descanso", description: "", reason: "" }),
    ).toBeNull();
  });

  it("recusa textos longos demais", () => {
    expect(
      validateCommunityRequest({ name: "a".repeat(61), description: "", reason: "" }),
    ).not.toBeNull();
    expect(
      validateCommunityRequest({ name: "Ok", description: "a".repeat(281), reason: "" }),
    ).not.toBeNull();
    expect(
      validateCommunityRequest({ name: "Ok", description: "", reason: "a".repeat(281) }),
    ).not.toBeNull();
  });
});

describe("communityRequestStatusLabel", () => {
  it("traduz todos os status para pt-BR simples", () => {
    expect(communityRequestStatusLabel("pendente")).toBe("Aguardando análise");
    expect(communityRequestStatusLabel("aprovada")).toBe("Aprovada");
    expect(communityRequestStatusLabel("recusada")).toBe("Recusada");
    expect(communityRequestStatusLabel("ajustada")).toBe("Aprovada com ajuste");
  });
});

describe("followerCounts e followedCommunityIds", () => {
  const follows = [
    { user_id: "user-1", target_id: "c1" },
    { user_id: "user-2", target_id: "c1" },
    { user_id: "user-1", target_id: "c2" },
  ];

  it("conta seguidores por comunidade", () => {
    expect(followerCounts(follows).get("c1")).toBe(2);
    expect(followerCounts(follows).get("c2")).toBe(1);
    expect(followerCounts(follows).get("c3")).toBeUndefined();
  });

  it("lista só as comunidades do próprio usuário", () => {
    expect([...followedCommunityIds(follows, "user-1")].sort()).toEqual(["c1", "c2"]);
    expect(followedCommunityIds(follows, null).size).toBe(0);
  });
});

describe("filterCommunities", () => {
  const communities = [
    community({ id: "c1", name: "Manutenção", description: "Dúvidas sobre o caminhão" }),
    community({ id: "c2", name: "Humor", description: "Piada e resenha" }),
  ];

  it("busca sem acento encontra nome com acento", () => {
    expect(filterCommunities(communities, "manutencao").map((c) => c.id)).toEqual(["c1"]);
    expect(filterCommunities(communities, "CAMINHÃO").map((c) => c.id)).toEqual(["c1"]);
  });

  it("busca vazia devolve tudo e termo sem resultado devolve vazio", () => {
    expect(filterCommunities(communities, "  ")).toHaveLength(2);
    expect(filterCommunities(communities, "pesca")).toEqual([]);
  });
});

describe("acesso às tabelas space_px_*", () => {
  it("lista só comunidades ativas", async () => {
    const { db, calls } = fakeDb({ data: [community()] });
    const result = await fetchCommunities(db);
    expect(result).toHaveLength(1);
    expect(calls[0].table).toBe("space_px_communities");
    expect(calls[0].filters).toContainEqual(["status", "ativa"]);
  });

  it("erro do banco vira exceção sem vazar SQL na mensagem", async () => {
    const { db } = fakeDb({
      data: null,
      error: { message: 'relation "space_px_communities" does not exist' },
    });
    // Igualdade exata: um toThrow por substring passaria mesmo se o
    // SQL fosse anexado ao fim da mensagem.
    const error = await fetchCommunities(db).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(
      "Falha ao carregar comunidades do Space PX",
    );
  });

  it("follows são paginados por cursor no id para não truncar em 1000 linhas", async () => {
    // Ids com zero à esquerda para a ordem de texto ser a ordem numérica.
    const page = (start: number, size: number) =>
      Array.from({ length: size }, (_, index) => ({
        id: `follow-${String(start + index).padStart(4, "0")}`,
        user_id: `user-${start + index}`,
        target_id: "c1",
      }));
    const cursors: Array<string | null> = [];
    const db = {
      from: () => {
        let cursor: string | null = null;
        const builder = {
          select: () => builder,
          eq: () => builder,
          gt: (column: string, value: string) => {
            // O cursor tem que ser no id único, não em outra coluna.
            expect(column).toBe("id");
            cursor = value;
            return builder;
          },
          order: () => builder,
          limit: () => builder,
          then: (
            resolve: (value: { data: unknown; error: null }) => unknown,
          ) => {
            cursors.push(cursor);
            const data = cursor === null ? page(0, 1000) : page(1000, 3);
            return Promise.resolve({ data, error: null }).then(resolve);
          },
        };
        return builder;
      },
    } as unknown as SpacePxDb;
    const follows = await fetchCommunityFollows(db);
    expect(follows).toHaveLength(1003);
    // A segunda página continua depois do último id da primeira, sem
    // deslocamento: apagar uma linha no meio da carga não pula outra.
    expect(cursors).toEqual([null, "follow-0999"]);
    expect(follows[0]).toEqual({ user_id: "user-0", target_id: "c1" });
  });

  it("meus pedidos são paginados por cursor para não truncar em 1000 linhas", async () => {
    // Ordem decrescente de id, como a consulta pede: a primeira página
    // vai de pedido-1001 a pedido-0002 e a segunda traz os dois menores.
    const page = (highest: number, size: number) =>
      Array.from({ length: size }, (_, index) => ({
        id: `pedido-${String(highest - index).padStart(4, "0")}`,
        requester_id: "user-1",
        name: `Comunidade ${highest - index}`,
        description: "",
        reason: "",
        status: "pendente",
        created_at: "2026-12-14T10:00:00.000Z",
      }));
    const cursors: Array<string | null> = [];
    const db = {
      from: () => {
        let cursor: string | null = null;
        const builder = {
          select: () => builder,
          eq: () => builder,
          or: (filters: string) => {
            cursor = filters;
            return builder;
          },
          order: () => builder,
          limit: () => builder,
          then: (
            resolve: (value: { data: unknown; error: null }) => unknown,
          ) => {
            cursors.push(cursor);
            const data = cursor === null ? page(1001, 1000) : page(1, 2);
            return Promise.resolve({ data, error: null }).then(resolve);
          },
        };
        return builder;
      },
    } as unknown as SpacePxDb;
    const requests = await fetchMyCommunityRequests("user-1", db);
    expect(requests).toHaveLength(1002);
    expect(cursors).toEqual([
      null,
      "created_at.lt.2026-12-14T10:00:00.000Z,and(created_at.eq.2026-12-14T10:00:00.000Z,id.lt.pedido-0002)",
    ]);
  });

  it("seguir grava target_type comunidade e target_id da comunidade", async () => {
    const { db, calls } = fakeDb({ data: null, error: null });
    await followCommunity("user-1", "c1", db);
    expect(calls[0].table).toBe("space_px_follows");
    expect(calls[0].values).toEqual({
      user_id: "user-1",
      target_type: "comunidade",
      target_id: "c1",
    });
  });

  it("seguir de novo (duplicado 23505) conta como sucesso", async () => {
    const { db } = fakeDb({
      data: null,
      error: { message: "duplicate key", code: "23505" },
    });
    await expect(followCommunity("user-1", "c1", db)).resolves.toBeUndefined();
  });

  it("deixar de seguir apaga só o follow do usuário naquela comunidade", async () => {
    const { db, calls } = fakeDb({ data: null, error: null });
    await unfollowCommunity("user-1", "c1", db);
    expect(calls[0].op).toBe("delete");
    expect(calls[0].filters).toEqual([
      ["user_id", "user-1"],
      ["target_type", "comunidade"],
      ["target_id", "c1"],
    ]);
  });

  it("pedido nasce pendente, com textos aparados", async () => {
    const created = {
      id: "pedido-1",
      requester_id: "user-1",
      name: "Comida e descanso",
      description: "Dicas de parada",
      reason: "",
      status: "pendente",
      created_at: "2026-12-14T00:00:00.000Z",
    };
    const { db, calls } = fakeDb({ data: created, error: null });
    const result = await requestCommunity(
      "user-1",
      { name: "  Comida e descanso ", description: " Dicas de parada ", reason: " " },
      db,
    );
    expect(result.status).toBe("pendente");
    expect(calls[0].table).toBe("space_px_community_requests");
    expect(calls[0].values).toEqual({
      requester_id: "user-1",
      name: "Comida e descanso",
      description: "Dicas de parada",
      reason: "",
      status: "pendente",
    });
  });
});

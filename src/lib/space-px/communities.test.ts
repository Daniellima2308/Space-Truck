import { describe, expect, it, vi } from "vitest";
import {
  communityRequestStatusLabel,
  fetchCommunities,
  fetchCommunityFollowerCounts,
  fetchMyCommunityRequests,
  fetchMyFollowedCommunityIds,
  filterCommunities,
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
function fakeDb(result: {
  data?: unknown;
  error?: { message: string; code?: string } | null;
  count?: number | null;
}) {
  const calls: Array<{
    table: string;
    op: string;
    values?: unknown;
    filters: Array<[string, string]>;
    selectOptions?: unknown;
  }> = [];
  const db = {
    from(table: string) {
      const call = {
        table,
        op: "select",
        values: undefined as unknown,
        filters: [] as Array<[string, string]>,
        selectOptions: undefined as unknown,
      };
      calls.push(call);
      const builder = {
        select: vi.fn((_columns: string, options?: unknown) => {
          call.selectOptions = options;
          return builder;
        }),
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
            count: result.count ?? null,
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

  it("seguindo busca só os follows do próprio usuário, paginados por cursor", async () => {
    // Ids com zero à esquerda para a ordem de texto ser a ordem numérica.
    const page = (start: number, size: number) =>
      Array.from({ length: size }, (_, index) => ({
        id: `follow-${String(start + index).padStart(4, "0")}`,
        target_id: `c${start + index}`,
      }));
    const cursors: Array<string | null> = [];
    const filtersSeen: Array<Array<[string, string]>> = [];
    const db = {
      from: () => {
        let cursor: string | null = null;
        const filters: Array<[string, string]> = [];
        filtersSeen.push(filters);
        const builder = {
          select: () => builder,
          eq: (column: string, value: string) => {
            filters.push([column, value]);
            return builder;
          },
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
    const ids = await fetchMyFollowedCommunityIds("user-1", db);
    expect(ids.size).toBe(1003);
    expect(ids.has("c0")).toBe(true);
    // Nunca baixa follow de outra pessoa: toda página filtra o usuário.
    for (const filters of filtersSeen) {
      expect(filters).toEqual([
        ["user_id", "user-1"],
        ["target_type", "comunidade"],
      ]);
    }
    // A segunda página continua depois do último id da primeira, sem
    // deslocamento: apagar uma linha no meio da carga não pula outra.
    expect(cursors).toEqual([null, "follow-0999"]);
  });

  it("contagem de seguidores é count head por comunidade, em paralelo, sem baixar follows", async () => {
    const countsByCommunity: Record<string, number> = { c1: 2, c2: 0, c3: 7 };
    const queries: Array<{
      selectOptions: unknown;
      filters: Array<[string, string]>;
    }> = [];
    let started = 0;
    let maxConcurrent = 0;
    const db = {
      from: () => {
        const query = {
          selectOptions: undefined as unknown,
          filters: [] as Array<[string, string]>,
        };
        queries.push(query);
        const builder = {
          select: (_columns: string, options?: unknown) => {
            query.selectOptions = options;
            return builder;
          },
          eq: (column: string, value: string) => {
            query.filters.push([column, value]);
            return builder;
          },
          then: (
            resolve: (value: {
              data: null;
              error: null;
              count: number;
            }) => unknown,
          ) => {
            started += 1;
            maxConcurrent = Math.max(maxConcurrent, started);
            const targetId = query.filters.find(
              ([column]) => column === "target_id",
            )?.[1];
            return new Promise((done) => setTimeout(done, 5)).then(() => {
              started -= 1;
              return resolve({
                data: null,
                error: null,
                count: countsByCommunity[targetId ?? ""] ?? 0,
              });
            });
          },
        };
        return builder;
      },
    } as unknown as SpacePxDb;
    const counts = await fetchCommunityFollowerCounts(["c1", "c2", "c3"], db);
    expect([...counts.entries()].sort()).toEqual([
      ["c1", 2],
      ["c2", 0],
      ["c3", 7],
    ]);
    // Todas as contagens saíram juntas, não uma esperando a outra.
    expect(maxConcurrent).toBe(3);
    for (const query of queries) {
      expect(query.selectOptions).toEqual({ count: "exact", head: true });
      expect(query.filters[0]).toEqual(["target_type", "comunidade"]);
    }
    expect(
      queries.map((query) => query.filters[1]).sort(),
    ).toEqual([
      ["target_id", "c1"],
      ["target_id", "c2"],
      ["target_id", "c3"],
    ]);
  });

  it("contagem que falha degrada só aquela comunidade, sem derrubar as outras", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      const db = {
        from: () => {
          const filters: Array<[string, string]> = [];
          const builder = {
            select: () => builder,
            eq: (column: string, value: string) => {
              filters.push([column, value]);
              return builder;
            },
            then: (
              resolve: (value: {
                data: null;
                error: { message: string } | null;
                count: number | null;
              }) => unknown,
              reject?: (reason: unknown) => unknown,
            ) => {
              const targetId = filters.find(
                ([column]) => column === "target_id",
              )?.[1];
              // c2: erro do banco; c3: rede rejeita a promessa. Nenhuma
              // das duas pode derrubar a contagem de c1.
              if (targetId === "c3") {
                return Promise.reject(new Error("network request failed")).then(
                  resolve,
                  reject,
                );
              }
              return Promise.resolve(
                targetId === "c2"
                  ? {
                      data: null,
                      error: {
                        message: 'relation "space_px_follows" does not exist',
                      },
                      count: null,
                    }
                  : { data: null, error: null, count: 4 },
              ).then(resolve, reject);
            },
          };
          return builder;
        },
      } as unknown as SpacePxDb;
      const counts = await fetchCommunityFollowerCounts(["c1", "c2", "c3"], db);
      expect([...counts.entries()].sort()).toEqual([
        ["c1", 4],
        ["c2", null],
        ["c3", null],
      ]);
    } finally {
      consoleError.mockRestore();
    }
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
    await expect(followCommunity("user-1", "c1", db)).resolves.toBe(true);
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
    // false = já seguia; a tela não sobe a contagem de novo.
    await expect(followCommunity("user-1", "c1", db)).resolves.toBe(false);
  });

  it("deixar de seguir apaga só o follow do usuário naquela comunidade", async () => {
    // data com a linha apagada: o retorno confirma a exclusão.
    const { db, calls } = fakeDb({ data: [{ id: "follow-1" }], error: null });
    await expect(unfollowCommunity("user-1", "c1", db)).resolves.toBe(true);
    expect(calls[0].op).toBe("delete");
    expect(calls[0].filters).toEqual([
      ["user_id", "user-1"],
      ["target_type", "comunidade"],
      ["target_id", "c1"],
    ]);
  });

  it("deixar de seguir sem linha apagada devolve false (não desconta seguidor)", async () => {
    // Outra aba já deixou de seguir: o DELETE não remove nada e a
    // tela não pode descontar a contagem de novo.
    const { db } = fakeDb({ data: [], error: null });
    await expect(unfollowCommunity("user-1", "c1", db)).resolves.toBe(false);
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
      "pedido-1",
      db,
    );
    expect(result.status).toBe("pendente");
    expect(calls[0].table).toBe("space_px_community_requests");
    expect(calls[0].values).toEqual({
      // Id gerado no cliente: é a chave de idempotência do retry.
      id: "pedido-1",
      requester_id: "user-1",
      name: "Comida e descanso",
      description: "Dicas de parada",
      reason: "",
      status: "pendente",
    });
  });

  it("retry com o mesmo id após resposta perdida devolve o pedido já criado, sem duplicar", async () => {
    const existing = {
      id: "pedido-1",
      requester_id: "user-1",
      name: "Comida e descanso",
      description: "",
      reason: "",
      status: "pendente",
      created_at: "2026-12-14T00:00:00.000Z",
    };
    const selectFilters: Array<[string, string]> = [];
    let callCount = 0;
    const db = {
      from: () => {
        callCount += 1;
        const isInsert = callCount === 1;
        const builder = {
          select: () => builder,
          insert: () => builder,
          eq: (column: string, value: string) => {
            selectFilters.push([column, value]);
            return builder;
          },
          single: async () =>
            isInsert
              ? {
                  data: null,
                  error: {
                    message: "duplicate key value violates unique constraint",
                    code: "23505",
                  },
                }
              : { data: existing, error: null },
        };
        return builder;
      },
    } as unknown as SpacePxDb;
    const result = await requestCommunity(
      "user-1",
      { name: "Comida e descanso", description: "", reason: "" },
      "pedido-1",
      db,
    );
    expect(result).toEqual(existing);
    // A busca do conflito é pelo id e pelo dono: pedido de outra
    // pessoa com o mesmo id nunca é devolvido.
    expect(selectFilters).toEqual([
      ["id", "pedido-1"],
      ["requester_id", "user-1"],
    ]);
  });

  it("conflito de id sem pedido próprio correspondente vira erro simples", async () => {
    let callCount = 0;
    const db = {
      from: () => {
        callCount += 1;
        const isInsert = callCount === 1;
        const builder = {
          select: () => builder,
          insert: () => builder,
          eq: () => builder,
          single: async () =>
            isInsert
              ? {
                  data: null,
                  error: {
                    message: "duplicate key value violates unique constraint",
                    code: "23505",
                  },
                }
              : {
                  data: null,
                  error: { message: "JSON object requested, 0 rows", code: "PGRST116" },
                },
        };
        return builder;
      },
    } as unknown as SpacePxDb;
    const error = await requestCommunity(
      "user-1",
      { name: "Comida e descanso", description: "", reason: "" },
      "pedido-1",
      db,
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(
      "Falha ao pedir comunidade do Space PX",
    );
  });
});

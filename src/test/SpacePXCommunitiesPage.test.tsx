import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SpacePXCommunitiesPage from "@/pages/space-px/SpacePXCommunitiesPage";

/**
 * Fase 3 do Space PX (Comunidades): a página lê `space_px_communities`,
 * segue/deixa de seguir em `space_px_follows` (target_type 'comunidade')
 * e pede nova comunidade em `space_px_community_requests` (pendente),
 * mostrando os pedidos do próprio usuário. As tabelas antigas
 * `px_channels`/`px_messages` não são mais usadas aqui.
 */

const sharedMocks = vi.hoisted(() => ({
  toastMock: vi.fn(),
  fromMock: vi.fn(),
  queryLog: [] as Array<{
    table: string;
    columns: string;
    options: unknown;
    filters: Array<{ column: string; value: unknown }>;
  }>,
}));

const testControl = vi.hoisted(() => ({
  currentUser: { id: "user-1" } as { id: string } | null,
  selectErrorTables: new Set<string>(),
  // Contagem head falha só para estas comunidades (target_id).
  countErrorTargetIds: new Set<string>(),
  insertError: null as null | { message: string; code?: string },
  // Grava o pedido mas responde erro: simula a resposta perdida na rede.
  insertErrorAfterWrite: false,
  deleteError: null as null | { message: string },
  insertGate: null as null | Promise<void>,
  requestsSelectGate: null as null | Promise<void>,
  requestsSelectGateOnce: false,
}));

type Row = Record<string, unknown>;

const dbState = vi.hoisted(() => ({
  communities: [] as Row[],
  follows: [] as Row[],
  requests: [] as Row[],
}));

vi.mock("@/hooks/use-toast", () => ({
  toast: sharedMocks.toastMock,
}));

vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({ user: testControl.currentUser, session: null, loading: false }),
}));

vi.mock("@/components/ConnectionIndicator", () => ({
  ConnectionIndicator: () => null,
}));

function rowsFor(table: string): Row[] {
  if (table === "space_px_communities") return dbState.communities;
  if (table === "space_px_follows") return dbState.follows;
  if (table === "space_px_community_requests") return dbState.requests;
  return [];
}

function makeBuilder(table: string) {
  const state = {
    mode: "select" as "select" | "insert" | "delete",
    insertValues: null as Row | null,
    filters: [] as Array<{ column: string; value: unknown }>,
    gtFilters: [] as Array<{ column: string; value: string }>,
    orFilter: null as string | null,
    orderColumns: [] as Array<{ column: string; ascending: boolean }>,
    limitCount: null as number | null,
    countHead: false,
    performed: false,
  };

  const matchesOr = (row: Row) => {
    if (!state.orFilter) return true;
    // Cursor de "Meus pedidos": created_at.lt.X,and(created_at.eq.X,id.lt.Y)
    const match = state.orFilter.match(
      /^created_at\.lt\.(.+),and\(created_at\.eq\.(.+),id\.lt\.(.+)\)$/,
    );
    if (!match) return false;
    const createdAt = String(row.created_at ?? "");
    return (
      createdAt < match[1] ||
      (createdAt === match[2] && String(row.id ?? "") < match[3])
    );
  };

  const filtered = () =>
    rowsFor(table).filter(
      (row) =>
        state.filters.every((filter) => row[filter.column] === filter.value) &&
        state.gtFilters.every(
          (filter) => String(row[filter.column] ?? "") > filter.value,
        ) &&
        matchesOr(row),
    );

  const performInsert = async (): Promise<{ data: Row | null; error: unknown }> => {
    if (testControl.insertGate) await testControl.insertGate;
    if (testControl.insertError) {
      return { data: null, error: testControl.insertError };
    }
    if (state.performed || !state.insertValues) {
      return { data: null, error: null };
    }
    state.performed = true;
    if (table === "space_px_follows") {
      const duplicate = dbState.follows.some(
        (row) =>
          row.user_id === state.insertValues?.user_id &&
          row.target_type === state.insertValues?.target_type &&
          row.target_id === state.insertValues?.target_id,
      );
      if (duplicate) {
        return {
          data: null,
          error: { message: "duplicate key value violates unique constraint", code: "23505" },
        };
      }
      const created = { id: `follow-${dbState.follows.length + 1}`, ...state.insertValues };
      dbState.follows.push(created);
      return { data: created, error: null };
    }
    if (table === "space_px_community_requests") {
      // Chave primária: retry com o mesmo id do cliente conflita.
      const duplicate = dbState.requests.some(
        (row) => row.id === state.insertValues?.id,
      );
      if (duplicate) {
        return {
          data: null,
          error: { message: "duplicate key value violates unique constraint", code: "23505" },
        };
      }
      const created = {
        id: `pedido-${dbState.requests.length + 1}`,
        created_at: new Date().toISOString(),
        ...state.insertValues,
      };
      dbState.requests.push(created);
      if (testControl.insertErrorAfterWrite) {
        testControl.insertErrorAfterWrite = false;
        return { data: null, error: { message: "network request failed" } };
      }
      return { data: created, error: null };
    }
    return { data: null, error: null };
  };

  const builder = {
    select: vi.fn((columns: string, options?: { count?: string; head?: boolean }) => {
      if (options?.head) state.countHead = true;
      sharedMocks.queryLog.push({
        table,
        columns,
        options,
        filters: state.filters,
      });
      return builder;
    }),
    insert: vi.fn((values: Row) => {
      state.mode = "insert";
      state.insertValues = values;
      return builder;
    }),
    delete: vi.fn(() => {
      state.mode = "delete";
      return builder;
    }),
    eq: vi.fn((column: string, value: unknown) => {
      state.filters.push({ column, value });
      return builder;
    }),
    gt: vi.fn((column: string, value: string) => {
      state.gtFilters.push({ column, value });
      return builder;
    }),
    or: vi.fn((filters: string) => {
      state.orFilter = filters;
      return builder;
    }),
    order: vi.fn((column: string, options: { ascending: boolean }) => {
      state.orderColumns.push({ column, ascending: options.ascending });
      return builder;
    }),
    limit: vi.fn((count: number) => {
      state.limitCount = count;
      return builder;
    }),
    single: vi.fn(async () => {
      if (state.mode === "insert") return performInsert();
      const row = filtered()[0];
      return row
        ? { data: row, error: null }
        : {
            data: null,
            error: { message: "JSON object requested, 0 rows", code: "PGRST116" },
          };
    }),
    then: (
      resolve: (value: { data: Row[] | Row | null; error: unknown }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => {
      const run = async () => {
        if (state.mode === "insert") return performInsert();
        if (state.countHead) {
          const targetId = state.filters.find(
            (filter) => filter.column === "target_id",
          )?.value;
          if (
            testControl.selectErrorTables.has(table) ||
            testControl.countErrorTargetIds.has(String(targetId))
          ) {
            return {
              data: null,
              error: {
                message: `relation "public.${table}" does not exist`,
                code: "42P01",
              },
              count: null,
            };
          }
          return { data: null, error: null, count: filtered().length };
        }
        if (state.mode === "delete") {
          if (testControl.deleteError) {
            return { data: null, error: testControl.deleteError };
          }
          const removed = filtered();
          const kept = rowsFor(table).filter((row) => !removed.includes(row));
          if (table === "space_px_follows") dbState.follows = kept;
          // `.select("id")` após o DELETE devolve as linhas apagadas.
          return { data: removed, error: null };
        }
        if (testControl.selectErrorTables.has(table)) {
          return {
            data: null,
            error: {
              message: `relation "public.${table}" does not exist`,
              code: "42P01",
            },
          };
        }
        // Foto tirada antes do gate: simula a resposta da busca inicial
        // de pedidos, anterior a um envio feito durante o carregamento.
        let rows = filtered();
        if (table === "space_px_community_requests" && testControl.requestsSelectGate) {
          const gate = testControl.requestsSelectGate;
          if (testControl.requestsSelectGateOnce) {
            testControl.requestsSelectGate = null;
          }
          await gate;
        }
        rows = [...rows].sort((a, b) => {
          for (const order of state.orderColumns) {
            const left = String(a[order.column] ?? "");
            const right = String(b[order.column] ?? "");
            const compared = order.ascending
              ? left.localeCompare(right)
              : right.localeCompare(left);
            if (compared !== 0) return compared;
          }
          return 0;
        });
        if (state.limitCount !== null) {
          rows = rows.slice(0, state.limitCount);
        }
        return { data: rows, error: null };
      };
      return run().then(resolve, reject);
    },
  };
  return builder;
}

sharedMocks.fromMock.mockImplementation((table: string) => makeBuilder(table));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: sharedMocks.fromMock },
}));

function seedCommunity(overrides: Partial<Row> = {}) {
  const community = {
    id: `comunidade-${dbState.communities.length + 1}`,
    slug: `comunidade-${dbState.communities.length + 1}`,
    name: "Avisos",
    description: "Avisos de estrada e confirmações da galera",
    created_by: null,
    status: "ativa",
    created_at: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
  dbState.communities.push(community);
  return community;
}

function seedFollow(userId: string, communityId: string) {
  dbState.follows.push({
    id: `follow-${dbState.follows.length + 1}`,
    user_id: userId,
    target_type: "comunidade",
    target_id: communityId,
  });
}

describe("SpacePXCommunitiesPage — Fase 3 (Comunidades)", () => {
  beforeEach(() => {
    dbState.communities = [];
    dbState.follows = [];
    dbState.requests = [];
    sharedMocks.toastMock.mockReset();
    sharedMocks.fromMock.mockClear();
    testControl.currentUser = { id: "user-1" };
    testControl.selectErrorTables = new Set();
    testControl.countErrorTargetIds = new Set();
    testControl.insertError = null;
    testControl.insertErrorAfterWrite = false;
    sharedMocks.queryLog.length = 0;
    testControl.deleteError = null;
    testControl.insertGate = null;
    testControl.requestsSelectGate = null;
    testControl.requestsSelectGateOnce = false;
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it("mostra carregando e depois lista comunidades ativas com seguidores", async () => {
    const avisos = seedCommunity({ id: "c-avisos", name: "Avisos" });
    seedCommunity({
      id: "c-manutencao",
      name: "Manutenção",
      description: "Dúvidas, dicas e ajuda sobre o caminhão",
      created_at: "2026-12-10T10:01:00.000Z",
    });
    seedCommunity({ id: "c-arquivada", name: "Antiga", status: "arquivada" });
    seedFollow("user-2", avisos.id as string);
    seedFollow("user-3", avisos.id as string);

    render(<SpacePXCommunitiesPage />);
    expect(screen.getByRole("status")).toHaveTextContent("Carregando comunidades...");
    expect(screen.getByRole("status").querySelector('[aria-hidden="true"]')).not.toBeNull();

    expect(await screen.findByText("Avisos")).toBeInTheDocument();
    expect(screen.getByText("Manutenção")).toBeInTheDocument();
    expect(screen.getByText("2 pessoas seguem")).toBeInTheDocument();
    expect(screen.getByText("Ninguém segue ainda")).toBeInTheDocument();
    // Comunidade arquivada não aparece na lista.
    expect(screen.queryByText("Antiga")).not.toBeInTheDocument();
    // Só as tabelas novas são consultadas.
    const tables = sharedMocks.fromMock.mock.calls.map((call) => call[0]);
    expect(tables).not.toContain("px_channels");
    expect(tables).not.toContain("px_messages");
  });

  it("comunidades seguidas vêm primeiro, em seção própria", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    seedCommunity({
      id: "c-humor",
      name: "Humor",
      description: "Piada, resenha e vida na comunidade",
      created_at: "2026-12-10T10:01:00.000Z",
    });
    seedFollow("user-1", "c-humor");

    render(<SpacePXCommunitiesPage />);
    const followedSection = await screen.findByRole("region", {
      name: "Comunidades que você segue",
    });
    expect(within(followedSection).getByText("Humor")).toBeInTheDocument();
    expect(within(followedSection).queryByText("Avisos")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Deixar de seguir Humor" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("estado vazio quando não há comunidade", async () => {
    render(<SpacePXCommunitiesPage />);
    expect(
      await screen.findByText("Nenhuma comunidade disponível ainda"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /pedir nova comunidade/i }),
    ).toBeInTheDocument();
  });

  it("erro ao carregar mostra texto simples, sem SQL, e tentar de novo funciona", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    testControl.selectErrorTables.add("space_px_communities");

    render(<SpacePXCommunitiesPage />);
    expect(
      await screen.findByText("Não deu para carregar as comunidades"),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("does not exist");
    expect(document.body.textContent).not.toContain("space_px_communities");

    testControl.selectErrorTables.clear();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Avisos")).toBeInTheDocument();
  });

  it("busca filtra por nome sem acento e mostra vazio da busca", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    seedCommunity({
      id: "c-manutencao",
      name: "Manutenção",
      description: "Dúvidas sobre o caminhão",
      created_at: "2026-12-10T10:01:00.000Z",
    });
    render(<SpacePXCommunitiesPage />);
    expect(await screen.findByText("Avisos")).toBeInTheDocument();

    const search = screen.getByLabelText("Buscar comunidade");
    fireEvent.change(search, { target: { value: "manutencao" } });
    expect(screen.getByText("Manutenção")).toBeInTheDocument();
    expect(screen.queryByText("Avisos")).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "pesca" } });
    expect(
      screen.getByText(/nenhuma comunidade encontrada para/i),
    ).toBeInTheDocument();
  });

  it("detalhe mostra descrição, seguidores e seguir/deixar de seguir", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    seedFollow("user-2", "c-avisos");
    render(<SpacePXCommunitiesPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Abrir comunidade Avisos" }),
    );
    expect(screen.getByRole("heading", { name: "Avisos" })).toBeInTheDocument();
    expect(
      screen.getByText("Avisos de estrada e confirmações da galera"),
    ).toBeInTheDocument();
    expect(screen.getByText("1 pessoa segue")).toBeInTheDocument();
    expect(screen.getByText(/posts desta comunidade chegam na próxima fase/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Seguir Avisos" }));
    await waitFor(() => {
      expect(dbState.follows).toContainEqual(
        expect.objectContaining({
          user_id: "user-1",
          target_type: "comunidade",
          target_id: "c-avisos",
        }),
      );
    });
    expect(
      await screen.findByRole("button", { name: "Deixar de seguir Avisos" }),
    ).toBeInTheDocument();
    expect(screen.getByText("2 pessoas seguem")).toBeInTheDocument();
    expect(screen.getByText("Você segue esta comunidade.")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Deixar de seguir Avisos" }),
    );
    await waitFor(() => {
      expect(
        dbState.follows.some((follow) => follow.user_id === "user-1"),
      ).toBe(false);
    });
    expect(
      await screen.findByRole("button", { name: "Seguir Avisos" }),
    ).toBeInTheDocument();
    // Apagou de verdade: a contagem desconta (2 → 1).
    expect(screen.getByText("1 pessoa segue")).toBeInTheDocument();
    // O follow da outra pessoa continua.
    expect(dbState.follows).toHaveLength(1);
  });

  it("voltar do detalhe retorna à lista", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    render(<SpacePXCommunitiesPage />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Abrir comunidade Avisos" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Voltar para a lista de comunidades" }),
    );
    expect(
      await screen.findByRole("button", { name: "Abrir comunidade Avisos" }),
    ).toBeInTheDocument();
  });

  it("erro ao seguir mostra mensagem simples e mantém o estado", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    testControl.insertError = {
      message: 'new row violates row-level security policy for table "space_px_follows"',
    };
    render(<SpacePXCommunitiesPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Seguir Avisos" }));
    await waitFor(() => {
      expect(sharedMocks.toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Não deu para seguir a comunidade" }),
      );
    });
    expect(JSON.stringify(sharedMocks.toastMock.mock.calls)).not.toContain(
      "row-level security",
    );
    expect(dbState.follows).toHaveLength(0);
    expect(
      screen.getByRole("button", { name: "Seguir Avisos" }),
    ).toBeInTheDocument();
  });

  it("sem usuário logado, seguir pede login e não grava nada", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    testControl.currentUser = null;
    render(<SpacePXCommunitiesPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Seguir Avisos" }));
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Faça login novamente para seguir uma comunidade.",
      }),
    );
    expect(dbState.follows).toHaveLength(0);
  });

  it("pedir nova comunidade: valida nome, envia pendente e aparece em Meus pedidos", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    render(<SpacePXCommunitiesPage />);
    expect(await screen.findByText("Avisos")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /pedir nova comunidade/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Dê um nome para a comunidade que você quer pedir.",
      }),
    );
    expect(dbState.requests).toHaveLength(0);

    fireEvent.change(screen.getByLabelText("Nome da comunidade"), {
      target: { value: "Comida e descanso" },
    });
    fireEvent.change(screen.getByLabelText(/para que serve/i), {
      target: { value: "Dicas de restaurante e lugar bom para parar" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));

    await waitFor(() => {
      expect(sharedMocks.toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Pedido enviado. O Bino vai analisar.",
        }),
      );
    });
    expect(dbState.requests).toHaveLength(1);
    expect(dbState.requests[0]).toMatchObject({
      requester_id: "user-1",
      name: "Comida e descanso",
      description: "Dicas de restaurante e lugar bom para parar",
      status: "pendente",
    });
    const myRequests = await screen.findByRole("region", {
      name: "Meus pedidos de comunidade",
    });
    expect(within(myRequests).getByText("Comida e descanso")).toBeInTheDocument();
    expect(within(myRequests).getByText("Aguardando análise")).toBeInTheDocument();
  });

  it("envio repetido enquanto o pedido está em andamento cria só um pedido", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    let resolveGate!: () => void;
    testControl.insertGate = new Promise<void>((resolve) => {
      resolveGate = resolve;
    });
    render(<SpacePXCommunitiesPage />);
    expect(await screen.findByText("Avisos")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /pedir nova comunidade/i }),
    );
    const nameInput = screen.getByLabelText("Nome da comunidade");
    fireEvent.change(nameInput, { target: { value: "Comida e descanso" } });
    fireEvent.keyDown(nameInput, { key: "Enter" });
    fireEvent.keyDown(nameInput, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: /enviando/i }));

    resolveGate();
    await waitFor(() => {
      expect(dbState.requests).toHaveLength(1);
    });
  });

  it("erro ao pedir mantém o texto digitado e mostra mensagem simples", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    testControl.insertError = {
      message: 'new row violates row-level security policy for table "space_px_community_requests"',
    };
    render(<SpacePXCommunitiesPage />);
    expect(await screen.findByText("Avisos")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /pedir nova comunidade/i }),
    );
    fireEvent.change(screen.getByLabelText("Nome da comunidade"), {
      target: { value: "Comida e descanso" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));

    await waitFor(() => {
      expect(sharedMocks.toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Não deu para enviar o pedido" }),
      );
    });
    expect(JSON.stringify(sharedMocks.toastMock.mock.calls)).not.toContain(
      "row-level security",
    );
    expect(screen.getByLabelText("Nome da comunidade")).toHaveValue(
      "Comida e descanso",
    );
    expect(dbState.requests).toHaveLength(0);
  });

  it("mostra os próprios pedidos com andamento, sem os de outra pessoa", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    dbState.requests.push(
      {
        id: "pedido-1",
        requester_id: "user-1",
        name: "Comida e descanso",
        description: "",
        reason: "",
        status: "pendente",
        created_at: "2026-12-13T10:00:00.000Z",
      },
      {
        id: "pedido-2",
        requester_id: "user-1",
        name: "BR-101 Sul",
        description: "",
        reason: "",
        status: "aprovada",
        created_at: "2026-12-12T10:00:00.000Z",
      },
      {
        id: "pedido-3",
        requester_id: "user-2",
        name: "Pedido alheio",
        description: "",
        reason: "",
        status: "pendente",
        created_at: "2026-12-13T11:00:00.000Z",
      },
    );
    render(<SpacePXCommunitiesPage />);

    const myRequests = await screen.findByRole("region", {
      name: "Meus pedidos de comunidade",
    });
    expect(within(myRequests).getByText("Comida e descanso")).toBeInTheDocument();
    expect(within(myRequests).getByText("Aguardando análise")).toBeInTheDocument();
    expect(within(myRequests).getByText("BR-101 Sul")).toBeInTheDocument();
    expect(within(myRequests).getByText("Aprovada")).toBeInTheDocument();
    expect(within(myRequests).queryByText("Pedido alheio")).not.toBeInTheDocument();
  });

  it("pedido enviado durante a busca inicial não some quando ela responde", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    let releaseRequests!: () => void;
    testControl.requestsSelectGate = new Promise<void>((resolve) => {
      releaseRequests = resolve;
    });
    render(<SpacePXCommunitiesPage />);
    // A lista carrega e o formulário libera antes de "Meus pedidos"
    // responder: o envio nesse intervalo não pode ser sobrescrito.
    expect(await screen.findByText("Avisos")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /pedir nova comunidade/i }),
    );
    fireEvent.change(screen.getByLabelText("Nome da comunidade"), {
      target: { value: "Comida e descanso" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));
    const myRequests = await screen.findByRole("region", {
      name: "Meus pedidos de comunidade",
    });
    expect(within(myRequests).getByText("Comida e descanso")).toBeInTheDocument();

    // Libera a resposta antiga e espera ela ser processada; a
    // conferência é na região viva da tela, não no nó guardado antes
    // (um nó desmontado manteria o conteúdo velho e esconderia o bug).
    await act(async () => {
      releaseRequests();
    });
    const liveRegion = await screen.findByRole("region", {
      name: "Meus pedidos de comunidade",
    });
    expect(within(liveRegion).getAllByText("Comida e descanso")).toHaveLength(1);
    expect(dbState.requests).toHaveLength(1);
  });

  it("troca de conta descarta a resposta atrasada da conta anterior", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    dbState.requests.push(
      {
        id: "pedido-a",
        requester_id: "user-1",
        name: "Pedido da conta A",
        description: "",
        reason: "",
        status: "pendente",
        created_at: "2026-12-13T10:00:00.000Z",
      },
      {
        id: "pedido-b",
        requester_id: "user-2",
        name: "Pedido da conta B",
        description: "",
        reason: "",
        status: "pendente",
        created_at: "2026-12-13T10:00:00.000Z",
      },
    );
    let releaseA!: () => void;
    testControl.requestsSelectGate = new Promise<void>((resolve) => {
      releaseA = resolve;
    });
    testControl.requestsSelectGateOnce = true;
    const { rerender } = render(<SpacePXCommunitiesPage />);
    expect(await screen.findByText("Avisos")).toBeInTheDocument();

    // Conta troca com a página montada e a busca de B responde primeiro.
    testControl.currentUser = { id: "user-2" };
    rerender(<SpacePXCommunitiesPage />);
    const myRequests = await screen.findByRole("region", {
      name: "Meus pedidos de comunidade",
    });
    expect(
      await within(myRequests).findByText("Pedido da conta B"),
    ).toBeInTheDocument();

    // A resposta atrasada de A não pode expor os pedidos dela para B.
    await act(async () => {
      releaseA();
    });
    const liveRegion = await screen.findByRole("region", {
      name: "Meus pedidos de comunidade",
    });
    expect(within(liveRegion).getByText("Pedido da conta B")).toBeInTheDocument();
    expect(
      within(liveRegion).queryByText("Pedido da conta A"),
    ).not.toBeInTheDocument();
  });

  it("envio atrasado da conta anterior não aparece para a conta atual", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    dbState.requests.push({
      id: "pedido-b",
      requester_id: "user-2",
      name: "Pedido da conta B",
      description: "",
      reason: "",
      status: "pendente",
      created_at: "2026-12-13T10:00:00.000Z",
    });
    let releaseInsert!: () => void;
    testControl.insertGate = new Promise<void>((resolve) => {
      releaseInsert = resolve;
    });
    const { rerender } = render(<SpacePXCommunitiesPage />);
    expect(await screen.findByText("Avisos")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /pedir nova comunidade/i }),
    );
    fireEvent.change(screen.getByLabelText("Nome da comunidade"), {
      target: { value: "Pedido enviado pela conta A" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));

    // Conta troca antes de a resposta do INSERT chegar.
    testControl.currentUser = { id: "user-2" };
    rerender(<SpacePXCommunitiesPage />);
    // O formulário da conta A fecha e limpa: B não envia o texto dela.
    expect(screen.queryByLabelText("Nome da comunidade")).not.toBeInTheDocument();
    const myRequests = await screen.findByRole("region", {
      name: "Meus pedidos de comunidade",
    });
    expect(
      await within(myRequests).findByText("Pedido da conta B"),
    ).toBeInTheDocument();

    await act(async () => {
      releaseInsert();
    });
    // O pedido foi gravado para A, mas não fica exposto para B.
    expect(dbState.requests).toHaveLength(2);
    const liveRegion = await screen.findByRole("region", {
      name: "Meus pedidos de comunidade",
    });
    expect(within(liveRegion).getByText("Pedido da conta B")).toBeInTheDocument();
    expect(
      within(liveRegion).queryByText("Pedido enviado pela conta A"),
    ).not.toBeInTheDocument();
  });

  it("convite guardado abre direto no detalhe da comunidade", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    sessionStorage.setItem("px_invite_channel", "c-avisos");
    render(<SpacePXCommunitiesPage />);

    expect(
      await screen.findByRole("heading", { name: "Avisos" }),
    ).toBeInTheDocument();
    expect(sessionStorage.getItem("px_invite_channel")).toBeNull();
  });

  it("convite para comunidade inexistente não quebra a lista", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    sessionStorage.setItem("px_invite_channel", "c-inexistente");
    render(<SpacePXCommunitiesPage />);

    expect(
      await screen.findByRole("button", { name: "Abrir comunidade Avisos" }),
    ).toBeInTheDocument();
    expect(sessionStorage.getItem("px_invite_channel")).toBeNull();
  });

  it("retry após resposta perdida reutiliza o id e não duplica o pedido", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    // Primeira tentativa grava no banco, mas a resposta se perde.
    testControl.insertErrorAfterWrite = true;
    render(<SpacePXCommunitiesPage />);
    expect(await screen.findByText("Avisos")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /pedir nova comunidade/i }),
    );
    fireEvent.change(screen.getByLabelText("Nome da comunidade"), {
      target: { value: "Comida e descanso" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));
    await waitFor(() => {
      expect(sharedMocks.toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Não deu para enviar o pedido" }),
      );
    });
    // O pedido já existe no banco, mesmo com o erro na tela.
    expect(dbState.requests).toHaveLength(1);
    const firstId = dbState.requests[0].id;

    // Tentar de novo com o mesmo texto: mesmo id, conflito tratado
    // buscando o registro já criado — continua um pedido só.
    fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));
    await waitFor(() => {
      expect(sharedMocks.toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Pedido enviado. O Bino vai analisar.",
        }),
      );
    });
    expect(dbState.requests).toHaveLength(1);
    expect(dbState.requests[0].id).toBe(firstId);
    const myRequests = await screen.findByRole("region", {
      name: "Meus pedidos de comunidade",
    });
    expect(within(myRequests).getAllByText("Comida e descanso")).toHaveLength(1);
  });

  it("follows: estado só do próprio usuário e contagem head, sem baixar follows alheios", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    seedCommunity({
      id: "c-humor",
      name: "Humor",
      description: "Piada, resenha e vida na comunidade",
      created_at: "2026-12-10T10:01:00.000Z",
    });
    seedFollow("user-1", "c-humor");
    seedFollow("user-2", "c-avisos");
    seedFollow("user-3", "c-avisos");
    render(<SpacePXCommunitiesPage />);
    expect(await screen.findByText("2 pessoas seguem")).toBeInTheDocument();
    expect(screen.getByText("1 pessoa segue")).toBeInTheDocument();

    const followQueries = sharedMocks.queryLog.filter(
      (query) => query.table === "space_px_follows",
    );
    expect(followQueries.length).toBeGreaterThan(0);
    for (const query of followQueries) {
      const isCountHead =
        (query.options as { head?: boolean } | undefined)?.head === true;
      const isOwnFollows = query.filters.some(
        (filter) => filter.column === "user_id" && filter.value === "user-1",
      );
      // Nenhuma consulta baixa follows de todo mundo.
      expect(isCountHead || isOwnFollows).toBe(true);
    }
    // Uma contagem head por comunidade.
    const countQueries = followQueries.filter(
      (query) =>
        (query.options as { head?: boolean } | undefined)?.head === true,
    );
    expect(countQueries).toHaveLength(2);
  });

  it("contagem que falha em uma comunidade não derruba a lista nem bloqueia seguir", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    seedCommunity({
      id: "c-humor",
      name: "Humor",
      description: "Piada, resenha e vida na comunidade",
      created_at: "2026-12-10T10:01:00.000Z",
    });
    seedFollow("user-2", "c-avisos");
    seedFollow("user-3", "c-humor");
    testControl.countErrorTargetIds.add("c-humor");
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    render(<SpacePXCommunitiesPage />);

    // A lista abre: contagem boa aparece, a quebrada degrada sozinha.
    expect(await screen.findByText("Avisos")).toBeInTheDocument();
    expect(screen.getByText("Humor")).toBeInTheDocument();
    expect(screen.getByText("1 pessoa segue")).toBeInTheDocument();
    expect(screen.getByText("Seguidores indisponíveis agora")).toBeInTheDocument();
    expect(
      screen.queryByText("Não deu para carregar as comunidades"),
    ).not.toBeInTheDocument();

    // Seguir continua funcionando e não inventa número para a
    // contagem indisponível.
    fireEvent.click(screen.getByRole("button", { name: "Seguir Humor" }));
    expect(
      await screen.findByRole("button", { name: "Deixar de seguir Humor" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Seguidores indisponíveis agora")).toBeInTheDocument();
    consoleError.mockRestore();
  });

  it("deixar de seguir sem apagar linha não desconta a contagem", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    seedFollow("user-1", "c-avisos");
    seedFollow("user-2", "c-avisos");
    render(<SpacePXCommunitiesPage />);
    expect(await screen.findByText("2 pessoas seguem")).toBeInTheDocument();

    // Outra aba já deixou de seguir: o follow some do banco, mas a
    // tela ainda mostra "seguindo" e a contagem carregada (2).
    dbState.follows = dbState.follows.filter(
      (follow) => follow.user_id !== "user-1",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Deixar de seguir Avisos" }),
    );
    expect(
      await screen.findByRole("button", { name: "Seguir Avisos" }),
    ).toBeInTheDocument();
    // Nada foi apagado neste DELETE: sem desconto duplicado.
    expect(screen.getByText("2 pessoas seguem")).toBeInTheDocument();
  });

  it("botões principais usam limão sólido com texto escuro (contraste nos dois temas)", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    render(<SpacePXCommunitiesPage />);
    const follow = await screen.findByRole("button", {
      name: "Seguir Avisos",
    });
    // Par antigo (gradient-profit + texto branco no claro) ficava
    // abaixo de 4,5:1; limão-400 + preto é ~13,9:1 em qualquer tema.
    for (const button of [follow]) {
      expect(button.className).toContain("bg-lime-400");
      expect(button.className).toContain("text-black");
      expect(button.className).not.toContain("gradient-profit");
      expect(button.className).not.toContain("text-primary-foreground");
    }

    fireEvent.click(
      screen.getByRole("button", { name: /pedir nova comunidade/i }),
    );
    const submit = screen.getByRole("button", { name: "Enviar pedido" });
    expect(submit.className).toContain("bg-lime-400");
    expect(submit.className).toContain("text-black");
    expect(submit.className).not.toContain("gradient-profit");
  });

  it("botão tentar de novo usa o mesmo par limão com texto escuro", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    testControl.selectErrorTables.add("space_px_communities");
    render(<SpacePXCommunitiesPage />);
    const retry = await screen.findByRole("button", {
      name: "Tentar de novo",
    });
    expect(retry.className).toContain("bg-lime-400");
    expect(retry.className).toContain("text-black");
    expect(retry.className).not.toContain("gradient-profit");
    expect(retry.className).not.toContain("text-primary-foreground");
  });

  it("troca de conta não expõe pedidos nem seguindo da conta anterior", async () => {
    seedCommunity({ id: "c-avisos", name: "Avisos" });
    seedFollow("user-1", "c-avisos");
    dbState.requests.push({
      id: "pedido-a",
      requester_id: "user-1",
      name: "Pedido da conta A",
      description: "",
      reason: "",
      status: "pendente",
      created_at: "2026-12-13T10:00:00.000Z",
    });
    const { rerender } = render(<SpacePXCommunitiesPage />);
    const myRequests = await screen.findByRole("region", {
      name: "Meus pedidos de comunidade",
    });
    expect(within(myRequests).getByText("Pedido da conta A")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Deixar de seguir Avisos" }),
    ).toBeInTheDocument();

    // Conta troca com a página montada: o filtro é durante o render,
    // então nem o primeiro render da conta B mostra dados da A.
    testControl.currentUser = { id: "user-2" };
    rerender(<SpacePXCommunitiesPage />);
    expect(screen.queryByText("Pedido da conta A")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Deixar de seguir Avisos" }),
    ).not.toBeInTheDocument();

    // E continua assim depois que a carga da conta B termina.
    expect(
      await screen.findByRole("button", { name: "Seguir Avisos" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Pedido da conta A")).not.toBeInTheDocument();
  });
});

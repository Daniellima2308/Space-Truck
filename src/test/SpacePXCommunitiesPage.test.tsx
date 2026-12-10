import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import SpacePXCommunitiesPage from "@/pages/space-px/SpacePXCommunitiesPage";

// jsdom não implementa scrollIntoView (usado pelo auto-scroll das mensagens).
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

const sharedMocks = vi.hoisted(() => ({
  toastMock: vi.fn(),
  fromMock: vi.fn(),
  channelMock: vi.fn(),
  removeChannelMock: vi.fn(),
}));

// Controle dos testes: usuário logado, porta do insert (para simular
// rede lenta) e erro do insert (para simular falha do Supabase).
// channelsGate segura a resposta do SELECT de canais (fetch inicial).
const testControl = vi.hoisted(() => ({
  currentUser: { id: "user-1" } as { id: string } | null,
  insertGate: null as null | Promise<void>,
  insertError: null as null | { message: string },
  channelsGate: null as null | Promise<void>,
}));

type Row = Record<string, unknown>;

const dbState = vi.hoisted(() => ({
  channels: [] as Row[],
  messages: [] as Row[],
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

function makeBuilder(table: "px_channels" | "px_messages" | "profiles") {
  const state = {
    mode: "select" as "select" | "insert",
    insertValues: null as Row | null,
    filters: [] as Array<{ column: string; value: unknown }>,
  };

  const rows = () => {
    if (table === "px_channels") return dbState.channels;
    if (table === "px_messages") return dbState.messages;
    return [];
  };

  const builder = {
    select: vi.fn(() => builder),
    insert: vi.fn((values: Row) => {
      state.mode = "insert";
      state.insertValues = values;
      return builder;
    }),
    eq: vi.fn((column: string, value: unknown) => {
      state.filters.push({ column, value });
      return builder;
    }),
    gte: vi.fn(() => builder),
    order: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    single: vi.fn(async () => {
      if (state.mode === "insert" && table === "px_channels" && state.insertValues) {
        // Porta do insert: o teste pode segurar a resposta para simular
        // rede lenta e disparar um segundo Enter enquanto o primeiro
        // ainda está em andamento.
        if (testControl.insertGate) await testControl.insertGate;
        if (testControl.insertError) {
          return { data: null, error: testControl.insertError };
        }
        const created = {
          id: `channel-${dbState.channels.length + 1}`,
          category: "global",
          region: null,
          expires_at: null,
          created_at: new Date().toISOString(),
          ...state.insertValues,
        };
        dbState.channels.push(created);
        return { data: created, error: null };
      }
      if (table === "profiles") {
        return { data: { display_name: "Motorista Teste" }, error: null };
      }
      const filtered = rows().filter((row) =>
        state.filters.every((f) => row[f.column] === f.value),
      );
      return { data: filtered[0] ?? null, error: null };
    }),
    then: (
      resolve: (value: { data: Row[] | null; error: null }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => {
      // Foto do momento em que a query é aguardada: o SELECT inicial de
      // canais parte antes de um insert do usuário e não traz o canal novo.
      const filtered = rows().filter((row) =>
        state.filters.every((f) => row[f.column] === f.value),
      );
      // Porta do SELECT de canais: o teste pode segurar a resposta para
      // simular um fetch inicial lento que resolve depois da criação.
      const base =
        table === "px_channels" &&
        state.mode === "select" &&
        testControl.channelsGate
          ? testControl.channelsGate.then(() => ({
              data: filtered,
              error: null,
            }))
          : Promise.resolve({ data: filtered, error: null });
      return base.then(resolve, reject);
    },
  };
  return builder;
}

sharedMocks.fromMock.mockImplementation((table: string) =>
  makeBuilder(table as "px_channels" | "px_messages" | "profiles"),
);
sharedMocks.channelMock.mockImplementation(() => ({
  on: vi.fn(() => ({ subscribe: vi.fn() })),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: sharedMocks.fromMock,
    channel: sharedMocks.channelMock,
    removeChannel: sharedMocks.removeChannelMock,
  },
}));

describe("SpacePXCommunitiesPage — criação de comunidade (B2)", () => {
  beforeEach(() => {
    dbState.channels = [];
    dbState.messages = [];
    sharedMocks.toastMock.mockReset();
    sharedMocks.fromMock.mockClear();
    sharedMocks.channelMock.mockClear();
    testControl.currentUser = { id: "user-1" };
    testControl.insertGate = null;
    testControl.insertError = null;
    testControl.channelsGate = null;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("mostra estado vazio com botão para criar comunidade", async () => {
    render(<SpacePXCommunitiesPage />);
    expect(
      await screen.findByText("Nenhuma comunidade disponível"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /criar comunidade/i }),
    ).toBeInTheDocument();
  });

  it("lista os canais existentes", async () => {
    dbState.channels.push({
      id: "channel-1",
      name: "CH Geral",
      type: "public",
      category: "global",
      region: null,
      creator_id: null,
      expires_at: null,
      created_at: "2026-03-01T00:00:00.000Z",
    });
    render(<SpacePXCommunitiesPage />);
    expect(await screen.findByText("CH Geral")).toBeInTheDocument();
  });

  it("cria uma comunidade pública e entra nela", async () => {
    render(<SpacePXCommunitiesPage />);
    expect(
      await screen.findByText("Nenhuma comunidade disponível"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /criar comunidade/i }));
    const input = screen.getByPlaceholderText("Nome da comunidade...");
    fireEvent.change(input, { target: { value: "BR-101 Sul" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));

    await waitFor(() => {
      expect(sharedMocks.toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Comunidade criada." }),
      );
    });
    const created = dbState.channels.find((c) => c.name === "BR-101 Sul");
    expect(created).toBeDefined();
    expect(created?.type).toBe("public");
    expect(created?.creator_id).toBe("user-1");
    // Entra na comunidade criada.
    expect(
      screen.getByRole("heading", { name: "BR-101 Sul" }),
    ).toBeInTheDocument();
  });

  it("não cria comunidade sem nome", async () => {
    render(<SpacePXCommunitiesPage />);
    expect(
      await screen.findByText("Nenhuma comunidade disponível"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /criar comunidade/i }));
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));

    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Dê um nome para a comunidade." }),
    );
    expect(dbState.channels).toHaveLength(0);
  });

  it("Enter repetido enquanto o insert está em andamento cria só uma comunidade", async () => {
    let resolveGate!: () => void;
    testControl.insertGate = new Promise<void>((resolve) => {
      resolveGate = resolve;
    });
    render(<SpacePXCommunitiesPage />);
    expect(
      await screen.findByText("Nenhuma comunidade disponível"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /criar comunidade/i }));
    const input = screen.getByPlaceholderText("Nome da comunidade...");
    fireEvent.change(input, { target: { value: "BR-101 Sul" } });
    // Primeiro Enter inicia o insert (fica pendurado na porta).
    fireEvent.keyDown(input, { key: "Enter" });
    // Segundo Enter (e um clique no botão) enquanto o primeiro ainda
    // está em andamento: a trava de reentrada deve ignorar.
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));

    resolveGate();
    await waitFor(() => {
      expect(sharedMocks.toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Comunidade criada." }),
      );
    });
    expect(dbState.channels.filter((c) => c.name === "BR-101 Sul")).toHaveLength(1);
    expect(sharedMocks.toastMock).toHaveBeenCalledTimes(1);
  });

  it("erro do Supabase ao criar mostra mensagem amigável (sem SQL cru)", async () => {
    testControl.insertError = {
      message: 'new row violates row-level security policy for table "px_channels"',
    };
    render(<SpacePXCommunitiesPage />);
    expect(
      await screen.findByText("Nenhuma comunidade disponível"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /criar comunidade/i }));
    const input = screen.getByPlaceholderText("Nome da comunidade...");
    fireEvent.change(input, { target: { value: "BR-101 Sul" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));

    await waitFor(() => {
      expect(sharedMocks.toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Não deu para criar a comunidade",
          description: "Verifique sua conexão e tente novamente.",
        }),
      );
    });
    const shown = JSON.stringify(sharedMocks.toastMock.mock.calls);
    expect(shown).not.toContain("row-level security");
    expect(dbState.channels).toHaveLength(0);
  });

  it("não cria comunidade sem usuário logado", async () => {
    testControl.currentUser = null;
    render(<SpacePXCommunitiesPage />);
    expect(
      await screen.findByText("Nenhuma comunidade disponível"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /criar comunidade/i }));
    const input = screen.getByPlaceholderText("Nome da comunidade...");
    fireEvent.change(input, { target: { value: "BR-101 Sul" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));

    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Faça login novamente para criar uma comunidade.",
      }),
    );
    expect(dbState.channels).toHaveLength(0);
  });

  it("fetch inicial tardio não esconde comunidade recém-criada", async () => {
    // Um canal já existe no banco antes de abrir a tela.
    dbState.channels.push({
      id: "channel-1",
      name: "CH Geral",
      type: "public",
      category: "global",
      region: null,
      creator_id: null,
      expires_at: null,
      created_at: "2026-03-01T00:00:00.000Z",
    });
    // Segura o SELECT inicial de canais (rede lenta): ele parte com a
    // lista [CH Geral] e só resolve depois da criação.
    let resolveChannels!: () => void;
    testControl.channelsGate = new Promise<void>((resolve) => {
      resolveChannels = resolve;
    });
    const { container } = render(<SpacePXCommunitiesPage />);
    // A lista ainda está vazia (o fetch não resolveu), então a tela de
    // criação está disponível.
    expect(
      await screen.findByText("Nenhuma comunidade disponível"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /criar comunidade/i }));
    const input = screen.getByPlaceholderText("Nome da comunidade...");
    fireEvent.change(input, { target: { value: "BR-101 Sul" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));

    await waitFor(() => {
      expect(sharedMocks.toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Comunidade criada." }),
      );
    });
    // Criar entra direto no canal novo; a lista fica por trás.
    expect(screen.getByText("BR-101 Sul")).toBeInTheDocument();

    // O fetch inicial resolve agora, com a foto de antes do insert
    // ([CH Geral]): a comunidade recém-criada precisa continuar na lista
    // junto com a que veio do banco.
    resolveChannels();
    // Volta para a lista de comunidades (botão voltar do cabeçalho).
    const backButton = Array.from(
      container.querySelectorAll("button"),
    ).find((b) => b.querySelector('[data-icon="arrow-left"]'));
    expect(backButton).toBeDefined();
    fireEvent.click(backButton!);
    // "CH Geral" só aparece quando o fetch resolve — esperar por ele
    // garante que o fetch já rodou antes de afirmar que o canal novo
    // continua na lista.
    expect(await screen.findByText("CH Geral")).toBeInTheDocument();
    expect(screen.getByText("BR-101 Sul")).toBeInTheDocument();
    expect(
      screen.queryByText("Nenhuma comunidade disponível"),
    ).not.toBeInTheDocument();
  });

  it("a tela do canal deixa o campo de mensagem acima da BottomNav (B3)", async () => {
    dbState.channels.push({
      id: "channel-1",
      name: "CH Geral",
      type: "public",
      category: "global",
      region: null,
      creator_id: null,
      expires_at: null,
      created_at: "2026-03-01T00:00:00.000Z",
    });
    const { container } = render(<SpacePXCommunitiesPage />);
    fireEvent.click(await screen.findByText("CH Geral"));
    expect(
      await screen.findByPlaceholderText("Mensagem..."),
    ).toBeInTheDocument();
    // A raiz da tela do canal (h-screen flex flex-col) precisa do pb-24 para
    // o campo de mensagem não ficar sob a BottomNav fixa (64px).
    expect(container.firstChild).toHaveClass("pb-24");
  });

  it("o composer de mensagem existe só na aba Conversa, por desenho (B3)", async () => {
    dbState.channels.push({
      id: "channel-1",
      name: "CH Geral",
      type: "public",
      category: "global",
      region: null,
      creator_id: null,
      expires_at: null,
      created_at: "2026-03-01T00:00:00.000Z",
    });
    const { container } = render(<SpacePXCommunitiesPage />);
    fireEvent.click(await screen.findByText("CH Geral"));

    // Conversa: o composer existe e a raiz tem pb-24.
    expect(
      await screen.findByPlaceholderText("Mensagem..."),
    ).toBeInTheDocument();
    expect(container.firstChild).toHaveClass("pb-24");

    // Áudios: não há composer (a aba é só para ouvir); a raiz continua
    // com pb-24.
    fireEvent.click(screen.getByRole("button", { name: "Áudios" }));
    expect(
      await screen.findByText("Nenhum áudio neste canal"),
    ).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Mensagem...")).not.toBeInTheDocument();
    expect(container.firstChild).toHaveClass("pb-24");

    // Sobre: não há composer (a aba é só informação do canal).
    fireEvent.click(screen.getByRole("button", { name: "Sobre" }));
    expect(
      await screen.findByText("Mensagens ficam disponíveis por 2 horas."),
    ).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Mensagem...")).not.toBeInTheDocument();
    expect(container.firstChild).toHaveClass("pb-24");

    // De volta à Conversa: o composer volta a existir.
    fireEvent.click(screen.getByRole("button", { name: "Conversa" }));
    expect(
      await screen.findByPlaceholderText("Mensagem..."),
    ).toBeInTheDocument();
  });
});

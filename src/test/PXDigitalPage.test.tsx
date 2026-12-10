import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import PXDigitalPage from "@/pages/PXDigitalPage";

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

type Row = Record<string, unknown>;

const dbState = vi.hoisted(() => ({
  channels: [] as Row[],
  messages: [] as Row[],
}));

vi.mock("@/hooks/use-toast", () => ({
  toast: sharedMocks.toastMock,
}));

vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "user-1" }, session: null, loading: false }),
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
    ) => {
      const filtered = rows().filter((row) =>
        state.filters.every((f) => row[f.column] === f.value),
      );
      return Promise.resolve({ data: filtered, error: null }).then(resolve);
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

describe("PXDigitalPage — criação de comunidade (B2)", () => {
  beforeEach(() => {
    dbState.channels = [];
    dbState.messages = [];
    sharedMocks.toastMock.mockReset();
    sharedMocks.fromMock.mockClear();
    sharedMocks.channelMock.mockClear();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("mostra estado vazio com botão para criar comunidade", async () => {
    render(<PXDigitalPage />);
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
    render(<PXDigitalPage />);
    expect(await screen.findByText("CH Geral")).toBeInTheDocument();
  });

  it("cria uma comunidade pública e entra nela", async () => {
    render(<PXDigitalPage />);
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
    render(<PXDigitalPage />);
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
    const { container } = render(<PXDigitalPage />);
    fireEvent.click(await screen.findByText("CH Geral"));
    expect(
      await screen.findByPlaceholderText("Mensagem..."),
    ).toBeInTheDocument();
    // A raiz da tela do canal (h-screen flex flex-col) precisa do pb-24 para
    // o campo de mensagem não ficar sob a BottomNav fixa (64px).
    expect(container.firstChild).toHaveClass("pb-24");
  });
});

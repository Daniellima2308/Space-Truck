import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BinoChat } from "@/components/BinoChat";
import { BINO_GREETING_FIRST } from "@/lib/binoChat";

const authMock = vi.hoisted(() => ({
  user: { id: "conta-a" } as { id: string } | null,
}));

const callBinoChatMock = vi.hoisted(() => vi.fn());

vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({ user: authMock.user }),
}));

vi.mock("@/lib/binoChat", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/binoChat")>();
  return { ...actual, callBinoChat: callBinoChatMock };
});

vi.mock("@/lib/icons", () => ({
  FontAwesomeIcon: ({ className }: { className?: string }) => (
    <span aria-hidden="true" className={className} data-testid="bino-icon" />
  ),
  iconArrowLeft: {},
  iconHistory: {},
  iconMessageCircle: {},
  iconPencil: {},
  iconPlus: {},
  iconSearch: {},
  iconSend: {},
  iconSettings: {},
  iconTrash2: {},
  iconX: {},
}));

describe("chat do Bino", () => {
  beforeEach(() => {
    localStorage.clear();
    authMock.user = { id: "conta-a" };
    callBinoChatMock.mockReset();
    callBinoChatMock.mockResolvedValue("Pode deixar, vou te ajudar com esse frete.");
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("mostra o botão do Bino e abre o chat com a saudação da primeira vez", () => {
    render(<BinoChat />);

    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    expect(screen.getByRole("dialog", { name: /Chat do Bino/i })).toBeInTheDocument();
    expect(
      screen.getByText(/Fala! Sou o Bino, teu copiloto aqui no Space-Truck/i),
    ).toBeInTheDocument();
    // Saudação e subtítulo do cabeçalho usam "tuas contas", nunca "dinheiro".
    expect(screen.getAllByText(/tuas contas/i)).toHaveLength(2);
  });

  it("envia a pergunta e mostra a resposta do Bino", async () => {
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Esse frete vale a pena?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    // A pergunta aparece no título do chat e no balão da mensagem.
    expect(await screen.findAllByText("Esse frete vale a pena?")).toHaveLength(2);
    // O Bino lembra da conversa: a saudação vai junto como histórico.
    expect(callBinoChatMock).toHaveBeenCalledWith("Esse frete vale a pena?", [
      { role: "bino", text: BINO_GREETING_FIRST },
    ]);
    expect(
      await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
    ).toBeInTheDocument();
  });

  it("sem sinal, guarda a pergunta e avisa que será enviada sozinha", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Tem blitz na BR-101?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    // A pergunta aparece no título do chat e no balão da mensagem.
    expect(await screen.findAllByText("Tem blitz na BR-101?")).toHaveLength(2);
    expect(callBinoChatMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("bino-chat-pending-notice")).toHaveTextContent(/Sem sinal/);
    expect(screen.getByText("Aguardando envio")).toBeInTheDocument();
    await waitFor(() => {
      const pending = JSON.parse(
        localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
      ) as Array<{ conversationId: string; text: string }>;
      expect(pending.map((item) => item.text)).toEqual(["Tem blitz na BR-101?"]);
    });
  });

  it("quando a IA falha, mostra frase simples e nunca o erro técnico", async () => {
    callBinoChatMock.mockRejectedValue(
      new Error("Edge Function returned a non-2xx status code"),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi, Bino" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByTestId("bino-chat-error")).toHaveTextContent(
      /Não consegui falar com o Bino agora/i,
    );
    expect(screen.queryByText(/non-2xx/i)).not.toBeInTheDocument();
  });

  it("sem login, não chama a função e pede login", () => {
    authMock.user = null;
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    expect(screen.getByText("Faça login para usar o Bino.")).toBeInTheDocument();
    expect(callBinoChatMock).not.toHaveBeenCalled();
  });

  it("mostra as conversas recentes, pesquisa e abre uma antiga", () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:00:00.000Z" },
          { id: "m2", role: "bino", text: "Tem sim, no km 120.", createdAt: "2026-12-11T00:01:00.000Z" },
        ],
      },
      {
        id: "chat-2",
        title: "Quanto sobra desse frete?",
        createdAt: "2026-12-11T00:02:00.000Z",
        updatedAt: "2026-12-11T00:03:00.000Z",
        messages: [
          { id: "m3", role: "user", text: "Quanto sobra desse frete?", createdAt: "2026-12-11T00:02:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    expect(screen.getByTestId("bino-chat-list")).toBeInTheDocument();
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();
    // Título da conversa e última mensagem têm o mesmo texto.
    expect(screen.getAllByText("Quanto sobra desse frete?")).toHaveLength(2);

    fireEvent.change(screen.getByTestId("bino-chat-search"), {
      target: { value: "blitz" },
    });
    expect(screen.queryByText("Quanto sobra desse frete?")).not.toBeInTheDocument();
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();

    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    expect(screen.getByText("Tem sim, no km 120.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Voltar para as conversas/i })).toBeInTheDocument();
  });

  it("exclui uma conversa da lista com confirmação", () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:00:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    fireEvent.click(
      screen.getByRole("button", { name: /Excluir conversa Tem blitz na BR-101\?/i }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Confirmar exclusão da conversa/i }),
    );

    expect(screen.queryByText("Tem blitz na BR-101?")).not.toBeInTheDocument();
    expect(screen.getByText(/Nenhuma conversa ainda/i)).toBeInTheDocument();
  });

  it("configurações mostram a IA offline preparada e apagam todas as conversas", () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:00:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByRole("button", { name: /Configurações do Bino/i }));

    expect(screen.getByRole("heading", { name: "IA offline" })).toBeInTheDocument();
    expect(screen.getByText(/Qwen3.5-2B/i)).toBeInTheDocument();
    expect(screen.getByText(/0,62 GB/i)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("bino-chat-clear"));
    fireEvent.click(screen.getByTestId("bino-chat-clear-confirm"));

    expect(screen.getByText(/Nenhuma conversa ainda/i)).toBeInTheDocument();
    expect(localStorage.getItem("bino-chats:v1:conta-a")).toBeNull();
  });
});

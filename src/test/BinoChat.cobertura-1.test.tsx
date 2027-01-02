// Testes do chat do Bino — cobertura do chat do Bino (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import {
  authMock,
  callBinoChatMock,
  callBinoAudioMock,
  callBinoVoiceMock,
} from "./binoChatTestSetup";
import { BinoChat } from "@/components/BinoChat";
import {
  BINO_GREETING_FIRST,
  BINO_PENDING_NOTICE,
  BinoChatError,
} from "@/lib/binoChat";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

describe("cobertura do chat do Bino", () => {
  const seedOneChat = () => {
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
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
  };

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
    authMock.user = { id: "conta-a" };
    callBinoChatMock.mockReset();
    callBinoChatMock.mockResolvedValue("Pode deixar, vou te ajudar com esse frete.");
    callBinoAudioMock.mockReset();
    callBinoAudioMock.mockResolvedValue({
      reply: "Ouvi sim, parceiro. Pode deixar.",
      transcript: "Pergunta em áudio",
    });
    callBinoAudioMock.mockReset();
    callBinoAudioMock.mockResolvedValue({
      reply: "Ouvi sim, parceiro. Pode deixar.",
      transcript: "Pergunta em áudio",
    });
    callBinoVoiceMock.mockReset();
    callBinoVoiceMock.mockRejectedValue(new Error("voz fora"));
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
  });

  const openList = () => {
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
  };

  const swipeSideToComposer = () => {
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
    return btn;
  };

  it("renomeia uma conversa pela lista", () => {
    seedOneChat();
    openList();
    fireEvent.click(
      screen.getByRole("button", { name: /Opções da conversa Tem blitz na BR-101\?/i }),
    );
    fireEvent.click(
      screen.getByRole("menuitem", { name: /Renomear conversa Tem blitz na BR-101\?/i }),
    );
    fireEvent.change(screen.getByTestId("bino-chat-rename-input"), {
      target: { value: "Blitz na 101" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Salvar novo nome/i }));
    expect(screen.getByText("Blitz na 101")).toBeInTheDocument();
    expect(screen.queryByText("Tem blitz na BR-101?")).not.toBeInTheDocument();
  });

  it("cancelar a exclusão mantém a conversa na lista", () => {
    seedOneChat();
    openList();
    fireEvent.click(
      screen.getByRole("button", { name: /Opções da conversa Tem blitz na BR-101\?/i }),
    );
    fireEvent.click(
      screen.getByRole("menuitem", { name: /Excluir conversa Tem blitz na BR-101\?/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Cancelar exclusão/i }));
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();
  });

  it("exclui a conversa que estava aberta e volta para a lista", () => {
    seedOneChat();
    openList();
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    expect(screen.getByText("Tem sim, no km 120.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Voltar para as conversas/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /Opções da conversa Tem blitz na BR-101\?/i }),
    );
    fireEvent.click(
      screen.getByRole("menuitem", { name: /Excluir conversa Tem blitz na BR-101\?/i }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Confirmar exclusão da conversa/i }),
    );
    expect(screen.getByText(/Nenhuma conversa ainda/i)).toBeInTheDocument();
  });

  it("configurações voltam para a lista e cancelar apagar mantém tudo", () => {
    seedOneChat();
    openList();
    fireEvent.click(screen.getByRole("button", { name: /Configurações do Bino/i }));
    fireEvent.click(screen.getByRole("button", { name: /Voltar para as conversas/i }));
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Configurações do Bino/i }));
    fireEvent.click(screen.getByTestId("bino-chat-clear"));
    fireEvent.click(screen.getByRole("button", { name: /Cancelar/i }));
    fireEvent.click(screen.getByRole("button", { name: /Voltar para as conversas/i }));
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();
  });

  it("na conversa, o botão de configurações abre as configurações", () => {
    seedOneChat();
    openList();
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    fireEvent.click(screen.getByRole("button", { name: /Configurações do Bino/i }));
    expect(screen.getByRole("heading", { name: "IA offline" })).toBeInTheDocument();
  });

  it("Enter envia a pergunta e Escape fecha o chat", async () => {
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    const input = screen.getByTestId("bino-chat-input");
    fireEvent.change(input, { target: { value: "Esse frete vale a pena?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("Pode deixar, vou te ajudar com esse frete.")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog", { name: /Chat do Bino/i }), {
      key: "Escape",
    });
    expect(screen.getByRole("button", { name: /Abrir o chat do Bino/i })).toBeInTheDocument();
  });

  it("rola até a última mensagem quando o chat abre", () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(window.HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });
    try {
      render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "end" });
    } finally {
      delete (window.HTMLElement.prototype as unknown as Record<string, unknown>)
        .scrollIntoView;
    }
  });

  it("falha de rede ao enviar guarda a pergunta na fila offline", async () => {
    callBinoChatMock.mockRejectedValue(new Error("sem sinal"));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Tem blitz na BR-101?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(await screen.findByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
    expect(screen.getByTestId("bino-chat-pending-notice")).toHaveTextContent(/guardada/i);
    await waitFor(() => {
      const pending = JSON.parse(
        localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
      ) as Array<{ conversationId: string; text: string }>;
      expect(pending.map((item) => item.text)).toEqual(["Tem blitz na BR-101?"]);
    });
  });

  it("sinal volta durante o envio: pergunta enfileirada depois drena na hora", async () => {
    let rejectFirst: (error: Error) => void = () => {};
    callBinoChatMock
      .mockImplementationOnce(
        () => new Promise((_, reject) => { rejectFirst = reject; }),
      )
      .mockResolvedValueOnce("Tem sim, no km 120.");
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Tem blitz na BR-101?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(1));
    // O sinal volta enquanto o envio está pendente: o evento drena a
    // fila ainda vazia e não volta mais.
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    // Só depois a falha de rede chega e a pergunta entra na fila.
    await act(async () => {
      rejectFirst(new BinoChatError(BINO_PENDING_NOTICE));
    });
    // Sem esperar outro envio/reconexão: ela sai na hora e responde.
    expect(await screen.findByText("Tem sim, no km 120.")).toBeInTheDocument();
    expect(callBinoChatMock).toHaveBeenCalledTimes(2);
    // A pergunta não vai duplicada: fora do histórico da drenagem.
    expect(callBinoChatMock.mock.calls[1][1]).not.toEqual(
      expect.arrayContaining([{ role: "user", text: "Tem blitz na BR-101?" }]),
    );
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
      expect(screen.queryByText(/^(Aguardando envio|Aguardando sinal)$/)).not.toBeInTheDocument();
    });
  });

  it("falha de rede sem reconexão não reenvia na hora (cota em dobro)", async () => {
    callBinoChatMock.mockRejectedValue(new BinoChatError(BINO_PENDING_NOTICE));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Tem blitz na BR-101?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(await screen.findByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
    // Navegador disse online o tempo todo: pode ser resposta
    // perdida — fica na fila, sem segunda chamada imediata.
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(1));
    const pending = JSON.parse(
      localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
    ) as Array<{ text: string }>;
    expect(pending.map((item) => item.text)).toEqual(["Tem blitz na BR-101?"]);
  });

  it("fila que falhou temporariamente: pergunta nova entra atrás, em ordem", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", pending: true, createdAt: "2026-12-11T00:01:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([{ conversationId: "chat-1", text: "Tem blitz na BR-101?", messageId: "m1" }]),
    );
    // Drenagem ao abrir falha temporariamente e a fila fica.
    callBinoChatMock
      .mockRejectedValueOnce(new BinoChatError(BINO_PENDING_NOTICE))
      .mockResolvedValueOnce("Tem sim, no km 120.")
      .mockResolvedValueOnce("Pedágio só depois de Porto Alegre.");
    openList();
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "E pedágio?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    // Não fura a fila: entra atrás e a drenagem sai em ordem —
    // primeiro a guardada, depois a nova, sem travar a conversa.
    expect(
      await screen.findByText("Pedágio só depois de Porto Alegre."),
    ).toBeInTheDocument();
    expect(callBinoChatMock.mock.calls.map((call) => call[0])).toEqual([
      "Tem blitz na BR-101?",
      "Tem blitz na BR-101?",
      "E pedágio?",
    ]);
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
    });
  });
});

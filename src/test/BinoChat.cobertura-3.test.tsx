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
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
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

  it("mostra Pensando… enquanto espera e Digitando… quando a resposta chega", async () => {
    let resolveReply: (value: string) => void = () => {};
    callBinoChatMock.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveReply = resolve;
        }),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(screen.getByText("Pensando…")).toBeInTheDocument();
    // O campo não trava enquanto o Bino responde: dá para ir digitando.
    expect(screen.getByTestId("bino-chat-input")).not.toBeDisabled();

    act(() => {
      resolveReply("Pode deixar, vou te ajudar com esse frete.");
    });
    expect(await screen.findByText("Digitando…")).toBeInTheDocument();
    expect(
      await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
    ).toBeInTheDocument();
  });

  it("quando a resposta demora, avisa que está tentando por outro caminho", async () => {
    let resolveReply: (value: string) => void = () => {};
    callBinoChatMock.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveReply = resolve;
        }),
    );
    vi.useFakeTimers();
    try {
      render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      fireEvent.change(screen.getByTestId("bino-chat-input"), {
        target: { value: "Oi" },
      });
      fireEvent.click(screen.getByTestId("bino-chat-send"));
      expect(screen.getByText("Pensando…")).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(6000);
      });
      expect(screen.getByText(/tentando por outro caminho/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
    act(() => {
      resolveReply("Pode deixar, vou te ajudar com esse frete.");
    });
    expect(
      await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
    ).toBeInTheDocument();
  });

  it("erro mostra Tentar de novo e reenvia sem duplicar a pergunta", async () => {
    callBinoChatMock
      .mockRejectedValueOnce(new Error("503"))
      .mockResolvedValue("Pode deixar, vou te ajudar com esse frete.");
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByTestId("bino-chat-error")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-chat-retry"));
    expect(
      await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
    ).toBeInTheDocument();
    // A pergunta "Oi" aparece uma vez nas mensagens (o título da conversa
    // também usa "Oi", mas isso não é duplicar a pergunta).
    expect(
      within(screen.getByTestId("bino-chat-messages")).getAllByText("Oi"),
    ).toHaveLength(1);
  });

  it("sem sinal mostra o aviso offline dentro do chat", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    expect(screen.getByTestId("bino-chat-offline")).toHaveTextContent(/Sem sinal/);
  });

  it("mostra 3 sugestões sorteadas e o botão Mais troca elas", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      const suggestions = screen.getByTestId("bino-chat-suggestions");
      expect(suggestions.querySelectorAll("button")).toHaveLength(4);
      expect(screen.getByText("Quanto sobra do frete?")).toBeInTheDocument();
      // O sorteio é aleatório, não sequencial: com o aleatório fixo, o
      // "Mais" volta aos primeiros da lista — o que importa é que nenhuma
      // das 3 anteriores se repete.
      fireEvent.click(screen.getByTestId("bino-chat-more-suggestions"));
      expect(screen.queryByText("Quanto sobra do frete?")).not.toBeInTheDocument();
      expect(screen.getByText("Esse frete vale a pena?")).toBeInTheDocument();
    } finally {
      random.mockRestore();
    }
  });

  it("sugestões somem depois da primeira mensagem e só um Bino anima", async () => {
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    expect(screen.getByTestId("bino-chat-suggestions")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Opa eai" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(await screen.findByText("Pode deixar, vou te ajudar com esse frete.")).toBeInTheDocument();
    expect(screen.queryByTestId("bino-chat-suggestions")).not.toBeInTheDocument();
    // Cabeçalho identifica o Bino, não a primeira mensagem.
    expect(screen.getByText("Bino")).toBeInTheDocument();
    expect(screen.getAllByText("Opa eai")).toHaveLength(1);
    // Um Bino só na tela: o do cabeçalho, palco de todas as trocas.
    const dialog = screen.getByRole("dialog", { name: /Chat do Bino/i });
    expect(dialog.querySelectorAll("[data-bino-situation]")).toHaveLength(1);
  });

  it("tocar numa sugestão manda a pergunta dela para o Bino", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      fireEvent.click(screen.getByText("Quanto sobra do frete?"));
      expect(callBinoChatMock).toHaveBeenCalledWith(
        "Quanto sobra desse frete depois de diesel e pedágio?",
        expect.any(Array),
        expect.any(AbortSignal),
      );
      expect(
        await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
      ).toBeInTheDocument();
    } finally {
      random.mockRestore();
    }
  });

  it("sem suporte a áudio, o microfone explica em vez de travar", async () => {
    localStorage.removeItem("space-truck:bino-media-legal-v12");
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByTestId("bino-chat-mic"));
    expect(await screen.findByText("Antes de mandar foto ou áudio pro Bino")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Entendi, continuar" }));
    expect(await screen.findByText(/não grava áudio/i)).toBeInTheDocument();
  });

  it("mensagem de áudio mostra o player e a transcrição do que foi falado", () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Áudio",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "[Áudio]",
            audioUrl: "data:audio/webm;base64,AAAA",
            audioDurationSeconds: 12,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Áudio"));
    expect(screen.getByTestId("bino-chat-audio")).toBeInTheDocument();
    expect(screen.queryByText(/ainda não transcreve áudio/i)).not.toBeInTheDocument();
  });

  it("Tentar de novo falha de novo e mantém o erro simples", async () => {
    callBinoChatMock.mockRejectedValue(new Error("503"));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByTestId("bino-chat-error")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-chat-retry"));
    await waitFor(() => {
      expect(callBinoChatMock).toHaveBeenCalledTimes(2);
    });
    // O erro continua na tela, simples, sem detalhe técnico.
    expect(screen.getByTestId("bino-chat-error")).toBeInTheDocument();
    expect(screen.queryByText(/503/)).not.toBeInTheDocument();
  });

  it("Tentar de novo sem sinal guarda a pergunta na fila de verdade", async () => {
    callBinoChatMock
      .mockRejectedValueOnce(new Error("503"))
      .mockRejectedValueOnce(new Error("sem sinal"));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByTestId("bino-chat-error")).toBeInTheDocument();
    // Sem sinal de verdade: com sinal, a pergunta enfileirada drenaria
    // na hora em vez de ficar guardada.
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fireEvent.click(screen.getByTestId("bino-chat-retry"));
    // O aviso de entrega automática só aparece porque a pergunta foi
    // enfileirada de verdade — e a mensagem fica marcada como pendente.
    // Antes, o aviso aparecia sem enfileirar nada e a pergunta se perdia.
    expect(await screen.findByTestId("bino-chat-pending-notice")).toHaveTextContent(
      /Sem sinal/,
    );
    expect(screen.getByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
    expect(screen.queryByTestId("bino-chat-retry")).not.toBeInTheDocument();
    await waitFor(() => {
      const pending = JSON.parse(
        localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
      ) as Array<{ conversationId: string; text: string }>;
      expect(pending.map((item) => item.text)).toEqual(["Oi"]);
    });
  });
});

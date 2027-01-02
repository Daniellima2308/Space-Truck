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

  it("trocar de conversa limpa o Tentar de novo: o erro não segue para a outra conversa", async () => {
    callBinoChatMock.mockRejectedValue(new Error("503"));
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
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(await screen.findByTestId("bino-chat-retry")).toBeInTheDocument();

    // Volta para a lista e abre a outra conversa: o erro e o retry eram
    // da conversa anterior e não podem aparecer aqui.
    fireEvent.click(screen.getByRole("button", { name: /Voltar para as conversas/i }));
    fireEvent.click(screen.getAllByText("Quanto sobra desse frete?")[0]);
    expect(screen.queryByTestId("bino-chat-retry")).not.toBeInTheDocument();
    expect(screen.queryByTestId("bino-chat-error")).not.toBeInTheDocument();

    // Um erro de microfone aqui não ressuscita o retry da conversa
    // anterior — e o título é de gravação, não de resposta.
    fireEvent.click(screen.getByTestId("bino-chat-mic"));
    expect(await screen.findByText("Não consegui gravar o áudio")).toBeInTheDocument();
    expect(screen.queryByTestId("bino-chat-retry")).not.toBeInTheDocument();
    expect(callBinoChatMock).toHaveBeenCalledTimes(1);
  });

  it("sem espaço no celular, o áudio é descartado, o texto fica salvo e o Bino avisa", async () => {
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

    // A partir daqui, o celular não aceita mais nada com áudio em base64.
    const originalSetItem = Storage.prototype.setItem;
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation((key: string, value: string) => {
        if (value.includes("data:audio")) throw new Error("QuotaExceededError");
        return originalSetItem.call(localStorage, key, value);
      });
    try {
      fireEvent.change(screen.getByTestId("bino-chat-input"), {
        target: { value: "Oi" },
      });
      fireEvent.click(screen.getByTestId("bino-chat-send"));
      expect(
        await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
      ).toBeInTheDocument();
      // O Bino avisou que o áudio não coube — e o aviso some ao fechar.
      expect(screen.getByTestId("bino-chat-audio-dropped")).toHaveTextContent(
        /não coube no celular/i,
      );
      fireEvent.click(screen.getByRole("button", { name: /Entendi, fechar aviso/i }));
      expect(screen.queryByTestId("bino-chat-audio-dropped")).not.toBeInTheDocument();
      // O texto ficou salvo, sem o áudio.
      const saved = JSON.parse(
        localStorage.getItem("bino-chats:v1:conta-a") ?? "[]",
      ) as Array<{ messages: Array<{ text: string; audioUrl?: string }> }>;
      expect(saved).toHaveLength(1);
      expect(saved[0].messages.map((message) => message.text)).toContain("Oi");
      expect(
        saved[0].messages.some((message) => message.audioUrl?.startsWith("data:")),
      ).toBe(false);
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it("sem espaço nem para o texto, avisa que nada foi salvo — sem falar que o texto ficou", async () => {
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

    // A partir daqui, o celular não aceita nada — nem o texto sem áudio.
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });
    try {
      fireEvent.change(screen.getByTestId("bino-chat-input"), {
        target: { value: "Oi" },
      });
      fireEvent.click(screen.getByTestId("bino-chat-send"));
      expect(
        await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
      ).toBeInTheDocument();
      // O aviso é honesto: nada foi salvo — e não aparece o aviso de
      // áudio descartado, que diria que o texto continua salvo.
      expect(screen.getByTestId("bino-chat-storage-full")).toHaveTextContent(
        /Não consegui salvar a conversa neste celular/i,
      );
      expect(screen.queryByTestId("bino-chat-audio-dropped")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Entendi, fechar aviso/i }));
      expect(screen.queryByTestId("bino-chat-storage-full")).not.toBeInTheDocument();
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it("apagar o erro inline limpa a mensagem sem reenviar", async () => {
    callBinoChatMock.mockRejectedValue(new Error("503"));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByTestId("bino-chat-error")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-chat-discard-failed"));
    expect(screen.queryByTestId("bino-chat-error")).not.toBeInTheDocument();
    expect(callBinoChatMock).toHaveBeenCalledTimes(1);
  });

  it("o botão Limpar busca do contador volta para a lista", () => {
    seedOneChat();
    openList();
    fireEvent.change(screen.getByTestId("bino-chat-search"), {
      target: { value: "blitz" },
    });
    expect(screen.getByText("1 conversa encontrada.")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Limpar busca"));
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();
    expect(screen.queryByText("1 conversa encontrada.")).not.toBeInTheDocument();
  });

  it("deslizar pra cima abre as opções rápidas da tela", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 540 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 520 }));
    expect(screen.getByRole("region", { name: /Opções rápidas/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Resumo geral/i })).toBeTruthy();
  });

  it("deslizar pro lado abre a caixa de digitar ou gravar", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
    expect(screen.getByPlaceholderText(/^Fala ou digita…$/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Gravar áudio/i })).toBeTruthy();
  });

  it("caixa de digitar envia de verdade ao confirmar", async () => {
    render(<BinoChat />);
    swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), { target: { value: "Quanto sobrou?" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalled());
  });

  it("enviar pela caixinha NÃO abre a tela cheia: responde na conversa compacta", async () => {
    render(<BinoChat />);
    swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), { target: { value: "Opa" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    // Miniatura junto ao medalhão, com a mensagem e a resposta.
    const mini = await screen.findByTestId("bino-mini");
    expect(mini.className).toContain("bino-mini-in");
    expect(within(mini).getByText("Opa")).toBeTruthy();
    expect(await within(mini).findByText(/Pode deixar, vou te ajudar/i)).toBeTruthy();
    // A tela cheia do clique não abriu, e a caixinha continua pra seguir.
    expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
    expect(screen.getByPlaceholderText(/^Fala ou digita…$/i)).toBeTruthy();
  });
});

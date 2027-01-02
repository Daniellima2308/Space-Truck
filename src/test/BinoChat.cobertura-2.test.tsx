// Testes do chat do Bino — cobertura do chat do Bino (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import {
  authMock,
  callBinoChatMock,
  callBinoAudioMock,
  callBinoVoiceMock,
} from "./binoChatTestSetup";
import { BinoChat } from "@/components/BinoChat";
import { BINO_GREETING_FIRST } from "@/lib/binoChat";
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

  it("durante a drenagem da fila, pergunta nova não fura a ordem", async () => {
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
    let releaseFlush: (value: string) => void = () => {};
    callBinoChatMock
      .mockImplementationOnce(
        () => new Promise((resolve) => { releaseFlush = resolve; }),
      )
      .mockResolvedValueOnce("Pedágio só depois de Porto Alegre.");
    openList();
    // A drenagem começou ao abrir com sinal.
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    // A drenagem conta como envio: o botão de enviar fica travado e
    // a pergunta nova não sai na frente da guardada.
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "E pedágio?" },
    });
    expect(screen.getByTestId("bino-chat-send")).toBeDisabled();
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(callBinoChatMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      releaseFlush("Tem sim, no km 120.");
    });
    expect(await screen.findByText("Tem sim, no km 120.")).toBeInTheDocument();
    // Depois da drenagem, enviar volta a funcionar — com o histórico
    // já incluindo a pergunta guardada e a resposta dela.
    await waitFor(() =>
      expect(screen.getByTestId("bino-chat-send")).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(
      await screen.findByText("Pedágio só depois de Porto Alegre."),
    ).toBeInTheDocument();
    expect(callBinoChatMock.mock.calls[1][0]).toBe("E pedágio?");
    expect(callBinoChatMock.mock.calls[1][1]).toEqual(
      expect.arrayContaining([
        { role: "user", text: "Tem blitz na BR-101?" },
        { role: "bino", text: "Tem sim, no km 120." },
      ]),
    );
  });

  it("ao abrir com sinal, envia as perguntas guardadas e limpa a fila", async () => {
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
      JSON.stringify([{ conversationId: "chat-1", text: "Tem blitz na BR-101?" }]),
    );
    callBinoChatMock.mockResolvedValue("Tem sim, no km 120.");
    openList();
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    expect(await screen.findByText("Tem sim, no km 120.")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText(/^(Aguardando envio|Aguardando sinal)$/)).not.toBeInTheDocument();
      expect(screen.queryByTestId("bino-chat-pending-notice")).not.toBeInTheDocument();
    });
    expect(
      JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
    ).toEqual([]);
  });

  it("quando o sinal volta com o chat aberto, envia as perguntas guardadas", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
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
      JSON.stringify([{ conversationId: "chat-1", text: "Tem blitz na BR-101?" }]),
    );
    callBinoChatMock.mockResolvedValue("Tem sim, no km 120.");
    openList();
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    expect(callBinoChatMock).not.toHaveBeenCalled();
    expect(screen.getByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(await screen.findByText("Tem sim, no km 120.")).toBeInTheDocument();
  });

  it("envia duas perguntas guardadas da mesma conversa, uma de cada vez", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", pending: true, createdAt: "2026-12-11T00:01:00.000Z" },
          { id: "m2", role: "user", text: "E pedágio?", pending: true, createdAt: "2026-12-11T00:02:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([
        { conversationId: "chat-1", text: "Tem blitz na BR-101?" },
        { conversationId: "chat-1", text: "E pedágio?" },
      ]),
    );
    callBinoChatMock
      .mockResolvedValueOnce("Tem sim, no km 120.")
      .mockResolvedValueOnce("Pedágio só depois de Porto Alegre.");
    openList();
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    expect(await screen.findByText("Tem sim, no km 120.")).toBeInTheDocument();
    expect(await screen.findByText("Pedágio só depois de Porto Alegre.")).toBeInTheDocument();
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
    });
  });

  it("pergunta guardada de conversa apagada é descartada sem chamar a IA", async () => {
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([{ conversationId: "chat-fantasma", text: "Oi?" }]),
    );
    openList();
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
    });
    expect(callBinoChatMock).not.toHaveBeenCalled();
  });

  it("se o envio da fila falha, mostra erro simples e mantém a fila", async () => {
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
      JSON.stringify([{ conversationId: "chat-1", text: "Tem blitz na BR-101?" }]),
    );
    callBinoChatMock.mockRejectedValue(
      new Error("Edge Function returned a non-2xx status code"),
    );
    openList();
    // O erro só aparece na tela da conversa, não na lista.
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    expect(await screen.findByTestId("bino-chat-error")).toHaveTextContent(
      /Não consegui te responder agora/i,
    );
    expect(
      JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
    ).toHaveLength(1);
  });

  it("trocar de conta recarrega as conversas daquela conta", () => {
    seedOneChat();
    localStorage.setItem(
      "bino-chats:v1:conta-b",
      JSON.stringify([
        {
          id: "chat-b",
          title: "Frete para SP",
          createdAt: "2026-12-11T00:00:00.000Z",
          updatedAt: "2026-12-11T00:01:00.000Z",
          messages: [
            { id: "m1", role: "user", text: "Frete para SP", createdAt: "2026-12-11T00:00:00.000Z" },
          ],
        },
      ]),
    );
    const { rerender } = render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();
    authMock.user = { id: "conta-b" };
    rerender(<BinoChat />);
    // Título da conversa e prévia da última mensagem têm o mesmo texto.
    expect(screen.getAllByText("Frete para SP")).toHaveLength(2);
    expect(screen.queryByText("Tem blitz na BR-101?")).not.toBeInTheDocument();
  });
});

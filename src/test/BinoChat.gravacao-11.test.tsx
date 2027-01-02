// Testes do chat do Bino — gravação de áudio (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import {
  authMock,
  callBinoChatMock,
  callBinoAudioMock,
  callBinoVoiceMock,
} from "./binoChatTestSetup";
import {
  originalMediaRecorder,
  originalFileReader,
  originalCreateObjectURL,
  originalRevokeObjectURL,
  setupAudio,
  openChat,
  startFakeRecording,
  seedChatForAudio,
  recordAndStop,
} from "./binoChatAudioTestSetup";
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

  describe("gravação de áudio", () => {
    afterEach(() => {
      if (originalMediaRecorder === undefined) {
        delete (window as unknown as Record<string, unknown>).MediaRecorder;
      } else {
        Object.defineProperty(window, "MediaRecorder", {
          configurable: true,
          value: originalMediaRecorder,
        });
      }
      Object.defineProperty(window, "FileReader", {
        configurable: true,
        value: originalFileReader,
      });
      Object.defineProperty(navigator, "permissions", {
        configurable: true, value: undefined,
      });
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    });

    it("fila legada sem messageId drena e falha dela ganha o próprio Tentar de novo", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      seedChatForAudio();
      // Entrada de versão antiga: sem messageId, só texto.
      localStorage.setItem(
        "bino-chat-pendentes-v2:conta-a",
        JSON.stringify([{ conversationId: "chat-1", text: "Pergunta legada" }]),
      );
      callBinoChatMock.mockRejectedValueOnce(
        new BinoChatError("Você já falou bastante comigo hoje. Amanhã a gente continua.", "limite_diario"),
      );
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      openChat();
      fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
      const realSetItem = Storage.prototype.setItem;
      const setItemSpy = vi
        .spyOn(Storage.prototype, "setItem")
        .mockImplementation(function (this: Storage, key: string, value: string) {
          if (key.startsWith("bino-chat-pendentes")) {
            throw new Error("QuotaExceededError");
          }
          return realSetItem.call(this, key, value);
        });
      try {
        await recordAndStop(0);
        expect(await screen.findByTestId("bino-chat-retry")).toBeInTheDocument();
      } finally {
        setItemSpy.mockRestore();
      }
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      // A legada sai primeiro (não fica presa atrás do retry novo) e
      // a falha dela aparece separada: o aviso principal continua o
      // de falta de espaço, que é o do botão "Tentar de novo".
      await waitFor(() =>
        expect(callBinoChatMock).toHaveBeenCalledWith(
          "Pergunta legada",
          expect.any(Array),
        ),
      );
      // Retry por mensagem: os dois avisos e os dois botões
      // coexistem, o da legada (mais antiga) primeiro.
      await waitFor(() =>
        expect(screen.getAllByTestId("bino-chat-retry")).toHaveLength(2),
      );
      const errors = screen.getAllByTestId("bino-chat-error");
      expect(errors.some((el) => /já falou bastante comigo hoje/i.test(el.textContent ?? ""))).toBe(true);
      expect(errors.some((el) => /Sem espaço neste celular/i.test(el.textContent ?? ""))).toBe(true);
      expect(callBinoAudioMock).not.toHaveBeenCalled();
    });

    it("reconexão não drena o áudio de trás enquanto o retry da frente espera", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      let failA: (error: Error) => void = () => {};
      callBinoAudioMock
        .mockImplementationOnce(
          () => new Promise((_, reject) => { failA = reject; }),
        )
        .mockResolvedValueOnce({ reply: "Resposta A.", transcript: "Pergunta A" })
        .mockResolvedValueOnce({ reply: "Resposta B.", transcript: "Pergunta B" });
      openChat();
      await recordAndStop(0);
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
      await recordAndStop(1);
      expect(await screen.findByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
      await act(async () => {
        failA(
          new BinoChatError(
            "Não consegui ouvir seu áudio agora. Tenta de novo em alguns minutos.",
            "audio_indisponivel",
          ),
        );
      });
      expect(await screen.findByTestId("bino-chat-retry")).toBeInTheDocument();
      // Reconexão posterior também não pode furar A.
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByTestId("bino-chat-retry"));
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(3));
      expect(callBinoAudioMock.mock.calls[2][1]).toEqual(
        expect.arrayContaining([
          { role: "user", text: "Pergunta A" },
          { role: "bino", text: "Resposta A." },
        ]),
      );
      expect(await screen.findByText("Resposta B.")).toBeInTheDocument();
    });

    it("falha recuperável numa conversa não bloqueia a fila de outra", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      localStorage.setItem(
        "bino-chats:v1:conta-a",
        JSON.stringify([
          {
            id: "chat-1",
            title: "Conversa A",
            createdAt: "2026-12-11T00:00:00.000Z",
            updatedAt: "2026-12-11T00:01:00.000Z",
            messages: [
              { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
            ],
          },
          {
            id: "chat-2",
            title: "Conversa B",
            createdAt: "2026-12-11T00:00:00.000Z",
            updatedAt: "2026-12-11T00:02:00.000Z",
            messages: [
              { id: "n0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
              { id: "n1", role: "user", text: "Pergunta da outra conversa", pending: true, createdAt: "2026-12-11T00:02:00.000Z" },
            ],
          },
        ]),
      );
      let failA: (error: Error) => void = () => {};
      callBinoAudioMock.mockImplementationOnce(
        () => new Promise((_, reject) => { failA = reject; }),
      );
      openChat();
      fireEvent.click(screen.getByText("Conversa A"));
      await recordAndStop(0);
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
      localStorage.setItem(
        "bino-chat-pendentes-v2:conta-a",
        JSON.stringify([
          { conversationId: "chat-2", text: "Pergunta da outra conversa", messageId: "n1" },
        ]),
      );
      await act(async () => {
        failA(
          new BinoChatError(
            "Não consegui ouvir seu áudio agora. Tenta de novo em alguns minutos.",
            "audio_indisponivel",
          ),
        );
      });
      await waitFor(() =>
        expect(callBinoChatMock).toHaveBeenCalledWith(
          "Pergunta da outra conversa",
          expect.any(Array),
        ),
      );
      expect(screen.getByTestId("bino-chat-retry")).toBeInTheDocument();
    });

    it("retry que falha por rede preserva a posição original antes do áudio de trás", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      let failA: (error: Error) => void = () => {};
      callBinoAudioMock
        .mockImplementationOnce(
          () => new Promise((_, reject) => { failA = reject; }),
        )
        .mockRejectedValueOnce(new BinoChatError(BINO_PENDING_NOTICE));
      openChat();
      await recordAndStop(0);
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
      await recordAndStop(1);
      expect(await screen.findByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
      await act(async () => {
        failA(
          new BinoChatError(
            "Não consegui ouvir seu áudio agora. Tenta de novo em alguns minutos.",
            "audio_indisponivel",
          ),
        );
      });
      fireEvent.click(await screen.findByTestId("bino-chat-retry"));
      await waitFor(() => {
        const queued = JSON.parse(
          localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
        ) as Array<{ messageId?: string }>;
        expect(queued).toHaveLength(2);
      });
      const chats = JSON.parse(
        localStorage.getItem("bino-chats:v1:conta-a") ?? "[]",
      ) as Array<{ messages: Array<{ id: string; pending?: boolean }> }>;
      const pendingIds = chats[0].messages
        .filter((message) => message.pending)
        .map((message) => message.id);
      const queued = JSON.parse(
        localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
      ) as Array<{ messageId?: string }>;
      expect(queued.map((item) => item.messageId)).toEqual(pendingIds);
    });

    it("apagar conversa revoga o endereço blob do player grande", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      seedChatForAudio();
      URL.createObjectURL = vi.fn(() => "blob:audio-grande");
      URL.revokeObjectURL = vi.fn();
      openChat();
      fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({
          data: new Blob(["x".repeat(100_001)], { type: "audio/webm" }),
        });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      expect(await screen.findByTestId("bino-chat-audio")).toBeInTheDocument();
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
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:audio-grande");
    });
  });
});

// Testes do chat do Bino — gravação de áudio (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import {
  authMock,
  callBinoChatMock,
  callBinoAudioMock,
  callBinoVoiceMock,
} from "./binoChatTestSetup";
import {
  FakeMediaRecorder,
  originalMediaRecorder,
  originalFileReader,
  originalCreateObjectURL,
  originalRevokeObjectURL,
  setupAudio,
  openChat,
  startFakeRecording,
} from "./binoChatAudioTestSetup";
import { BinoChat } from "@/components/BinoChat";
import {
  BINO_GREETING_FIRST,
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

    it("áudio sem fala na fila sai e não trava a pergunta seguinte", async () => {
      const seeded = [
        {
          id: "chat-1",
          title: "Áudio",
          createdAt: "2026-12-11T00:00:00.000Z",
          updatedAt: "2026-12-11T00:02:00.000Z",
          messages: [
            { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
            { id: "m1", role: "user", text: "[Áudio]", pending: true, audioUrl: "data:audio/webm;base64,AAAA", createdAt: "2026-12-11T00:01:00.000Z" },
            { id: "m2", role: "user", text: "E pedágio?", pending: true, createdAt: "2026-12-11T00:02:00.000Z" },
          ],
        },
      ];
      localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
      localStorage.setItem(
        "bino-chat-pendentes-v2:conta-a",
        JSON.stringify([
          { conversationId: "chat-1", text: "[Áudio]", audio: { data: "AAAA", mimeType: "audio/webm" }, messageId: "m1" },
          { conversationId: "chat-1", text: "E pedágio?", messageId: "m2" },
        ]),
      );
      callBinoAudioMock.mockRejectedValue(
        new BinoChatError("Não ouvi fala nesse áudio.", "audio_sem_fala"),
      );
      callBinoChatMock.mockResolvedValue("Pedágio só depois de Porto Alegre.");
      openChat();
      fireEvent.click(screen.getAllByText("Áudio")[0]);
      expect(
        await screen.findByText("Pedágio só depois de Porto Alegre."),
      ).toBeInTheDocument();
      await waitFor(() => {
        expect(
          JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
        ).toEqual([]);
      });
    });

    it("se a remoção da fila não gravar, a drenagem para em vez de reenviar", async () => {
      const seeded = [
        {
          id: "chat-1",
          title: "Áudio",
          createdAt: "2026-12-11T00:00:00.000Z",
          updatedAt: "2026-12-11T00:01:00.000Z",
          messages: [
            { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
            { id: "m1", role: "user", text: "[Áudio]", pending: true, audioUrl: "data:audio/webm;base64,AAAA", createdAt: "2026-12-11T00:01:00.000Z" },
          ],
        },
      ];
      localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
      localStorage.setItem(
        "bino-chat-pendentes-v2:conta-a",
        JSON.stringify([
          { conversationId: "chat-1", text: "[Áudio]", audio: { data: "AAAA", mimeType: "audio/webm" }, messageId: "m1" },
        ]),
      );
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key.includes("pendentes-v2")) throw new Error("QuotaExceededError");
        return original.call(this, key, value);
      };
      try {
        openChat();
        await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
        // Dá tempo de um loop reenviar, se existisse.
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 50));
        });
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        Storage.prototype.setItem = original;
      }
    });

    it("áudio novo entra atrás do Tentar de novo antigo de texto, sem apagá-lo", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      callBinoChatMock.mockRejectedValue(new Error("caiu"));
      callBinoAudioMock.mockRejectedValue(
        new BinoChatError("Não ouvi fala nesse áudio.", "audio_sem_fala"),
      );
      openChat();
      fireEvent.change(screen.getByTestId("bino-chat-input"), {
        target: { value: "Tem blitz?" },
      });
      fireEvent.click(screen.getByTestId("bino-chat-send"));
      expect(await screen.findByTestId("bino-chat-retry")).toBeInTheDocument();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      // Retry por mensagem: o áudio espera atrás do texto e o
      // botão antigo continua — nada é apagado pelo envio novo.
      expect(await screen.findByTestId("bino-chat-retry")).toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
    });

    it("stop sem escolher enviar não manda a gravação", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      openChat();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
        // Trilhas terminaram sozinhas: o navegador emite stop sem o
        // usuário apertar "Parar e enviar".
        recorder.stop();
      });
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-audio")).not.toBeInTheDocument();
      // Os controles de gravação somem e o botão de gravar volta.
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      expect(screen.getByTestId("bino-chat-mic")).toBeInTheDocument();
    });

    it("trocar de conta durante a leitura do áudio não envia na conta nova", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      // Leitura do arquivo controlada pelo teste: o "Parar e enviar"
      // acontece, mas o base64 só fica pronto depois da troca.
      class DeferredFileReader {
        static instance: DeferredFileReader | null = null;
        result: string | ArrayBuffer | null = null;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        onabort: (() => void) | null = null;
        readAsDataURL() {
          DeferredFileReader.instance = this;
        }
      }
      Object.defineProperty(window, "FileReader", {
        configurable: true,
        value: DeferredFileReader,
      });
      const { rerender } = render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      expect(DeferredFileReader.instance).not.toBeNull();
      // Outra conta entra antes de a leitura terminar.
      authMock.user = { id: "conta-b" };
      rerender(<BinoChat />);
      act(() => {
        const reader = DeferredFileReader.instance;
        if (reader) {
          reader.result = "data:audio/webm;base64,AAAA";
          reader.onload?.();
        }
      });
      // O áudio de quem gravou não vai ao Gemini com a sessão (e a
      // cota) de quem entrou depois, nem vira bolha na conta nova.
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-audio")).not.toBeInTheDocument();
    });

    it("trocar de conta durante a gravação cancela gravador, timer e microfone", async () => {
      const trackStop = vi.fn();
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: trackStop }],
      });
      setupAudio(getUserMedia);
      const clearIntervalSpy = vi.spyOn(window, "clearInterval");
      const { rerender } = render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      expect(recorder.state).toBe("recording");
      // Outra conta entra no meio da gravação: voltar para a lista
      // não pode deixar o microfone capturando invisível.
      authMock.user = { id: "conta-b" };
      rerender(<BinoChat />);
      expect(recorder.state).toBe("inactive");
      expect(trackStop).toHaveBeenCalled();
      expect(clearIntervalSpy).toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-audio")).not.toBeInTheDocument();
    });

    it("trocar de conta com permissão pendente não começa a gravar depois", async () => {
      const trackStop = vi.fn();
      let resolveStream: ((stream: unknown) => void) | null = null;
      const getUserMedia = vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveStream = resolve;
          }),
      );
      setupAudio(getUserMedia);
      const { rerender } = render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      fireEvent.click(screen.getByTestId("bino-chat-mic"));
      // A permissão ainda não voltou quando a conta troca.
      authMock.user = { id: "conta-b" };
      rerender(<BinoChat />);
      await act(async () => {
        resolveStream?.({ getTracks: () => [{ stop: trackStop }] });
      });
      // Pedido invalidado: solta o microfone e não grava fora de vista.
      expect(FakeMediaRecorder.instances).toHaveLength(0);
      expect(trackStop).toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
    });
  });
});

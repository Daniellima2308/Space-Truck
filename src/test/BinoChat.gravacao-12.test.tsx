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
  recordAndStop,
} from "./binoChatAudioTestSetup";
import { BinoChat } from "@/components/BinoChat";
import {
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

    it("áudio da frente que falha por rede volta para a fila antes do de trás", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      let failA: (error: Error) => void = () => {};
      callBinoAudioMock.mockImplementationOnce(
        () => new Promise((_, reject) => { failA = reject; }),
      );
      openChat();
      await recordAndStop(0);
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
      await recordAndStop(1);
      expect(await screen.findByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
      await act(async () => {
        failA(new BinoChatError(BINO_PENDING_NOTICE));
      });
      // Ordem na fila: A (que estava em andamento) antes de B.
      await waitFor(() => {
        const pending = JSON.parse(
          localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
        ) as Array<{ messageId?: string }>;
        expect(pending).toHaveLength(2);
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
      expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
    });

    it("gravação e transcrição são anunciadas para tecnologia assistiva", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      openChat();
      const recorder = await startFakeRecording();
      expect(
        screen.getByText(/Gravando áudio\. Ao atingir 1 minuto/i),
      ).toHaveAttribute("aria-live", "polite");
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      const transcript = await screen.findByText("Pergunta em áudio", {
        selector: "span",
      });
      expect(transcript).toHaveAttribute("aria-live", "polite");
      expect(
        screen.queryByText(/Áudio vai ao Google para transcrever/i),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(/Fica guardado neste celular/i),
      ).not.toBeInTheDocument();
    });

    it("duas gravações sem espaço na fila ficam as duas com Tentar de novo", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      openChat();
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
        await recordAndStop(1);
        await waitFor(() =>
          expect(screen.getAllByTestId("bino-chat-retry")).toHaveLength(2),
        );
        // A segunda espera a primeira: ordem preservada.
        expect(screen.getAllByTestId("bino-chat-retry")[1]).toBeDisabled();
      } finally {
        setItemSpy.mockRestore();
      }
    });

    it("limite diário não enfileira para reenvio automático", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      callBinoChatMock.mockRejectedValue(
        new BinoChatError(
          "Você já falou bastante comigo hoje. Amanhã a gente continua.",
          "limite_diario",
        ),
      );
      openChat();
      fireEvent.change(screen.getByTestId("bino-chat-input"), {
        target: { value: "Tem blitz?" },
      });
      fireEvent.click(screen.getByTestId("bino-chat-send"));
      expect(await screen.findByTestId("bino-chat-error")).toHaveTextContent(
        /já falou bastante comigo hoje/i,
      );
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      expect(callBinoChatMock).toHaveBeenCalledTimes(1);
    });
  });
});

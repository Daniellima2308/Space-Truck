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
import { BinoChatError } from "@/lib/binoChat";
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

    it("drenagem antiga não apaga o Tentar de novo da gravação nova", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      seedChatForAudio();
      // A bolha da pergunta antiga existe na conversa, pendente.
      const seeded = JSON.parse(
        localStorage.getItem("bino-chats:v1:conta-a") ?? "[]",
      ) as Array<{ messages: Array<Record<string, unknown>> }>;
      seeded[0].messages.push({
        id: "m-antiga",
        role: "user",
        text: "Pergunta antiga",
        pending: true,
        createdAt: "2026-12-11T00:02:00.000Z",
      });
      localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
      localStorage.setItem(
        "bino-chat-pendentes-v2:conta-a",
        JSON.stringify([
          { conversationId: "chat-1", text: "Pergunta antiga", messageId: "m-antiga" },
        ]),
      );
      let releaseFlush: (value: string) => void = () => {};
      callBinoChatMock.mockImplementationOnce(
        () => new Promise((resolve) => { releaseFlush = resolve; }),
      );
      openChat();
      await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      // A fila não aceita a gravação nova (sem espaço para ela).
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
        fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
        expect(await screen.findByTestId("bino-chat-retry")).toBeInTheDocument();
        // A pergunta antiga entrega: o retry da gravação nova fica.
        await act(async () => {
          releaseFlush("Resposta da antiga.");
        });
        expect(await screen.findByText("Resposta da antiga.")).toBeInTheDocument();
        expect(screen.getByTestId("bino-chat-retry")).toBeInTheDocument();
        setItemSpy.mockRestore();
        fireEvent.click(screen.getByTestId("bino-chat-retry"));
        await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
        expect(callBinoAudioMock.mock.calls[0][1]).toEqual(
          expect.arrayContaining([
            { role: "user", text: "Pergunta antiga" },
            { role: "bino", text: "Resposta da antiga." },
          ]),
        );
      } finally {
        setItemSpy.mockRestore();
      }
    });

    it("sinal volta durante a transcrição: o áudio de trás espera o da frente", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      let releaseA: (value: { reply: string; transcript: string }) => void = () => {};
      callBinoAudioMock
        .mockImplementationOnce(
          () => new Promise((resolve) => { releaseA = resolve; }),
        )
        .mockResolvedValue({ reply: "Resposta B.", transcript: "Pergunta B" });
      openChat();
      await recordAndStop(0);
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
      // B grava atrás de A e entra na fila.
      await recordAndStop(1);
      expect(await screen.findByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
      // O sinal volta no meio da transcrição de A: B não fura.
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      await act(async () => {
        releaseA({ reply: "Resposta A.", transcript: "Pergunta A" });
      });
      // B sai depois, com a transcrição e a resposta de A no histórico.
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(2));
      expect(callBinoAudioMock.mock.calls[1][1]).toEqual(
        expect.arrayContaining([
          { role: "user", text: "Pergunta A" },
          { role: "bino", text: "Resposta A." },
        ]),
      );
      expect(await screen.findByText("Resposta B.")).toBeInTheDocument();
    });

    it("erro terminal do áudio da frente drena o áudio válido de trás", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      let failA: (error: Error) => void = () => {};
      callBinoAudioMock
        .mockImplementationOnce(
          () => new Promise((_, reject) => { failA = reject; }),
        )
        .mockResolvedValue({ reply: "Resposta B.", transcript: "Pergunta B" });
      openChat();
      await recordAndStop(0);
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
      await recordAndStop(1);
      expect(await screen.findByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
      await act(async () => {
        failA(new BinoChatError("Não ouvi fala nesse áudio.", "audio_sem_fala"));
      });
      // B não fica preso com sinal: drena sem reabrir nem reconectar.
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(2));
      expect(await screen.findByText("Resposta B.")).toBeInTheDocument();
      expect(screen.queryByText(/^(Aguardando envio|Aguardando sinal)$/)).not.toBeInTheDocument();
      // O aviso do erro terminal de A não some com a drenagem de B.
      expect(screen.getByTestId("bino-chat-error")).toHaveTextContent(
        /Não ouvi fala nesse áudio/i,
      );
    });

    it("erro recuperável do áudio da frente não drena o de trás nem esconde o retry", async () => {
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
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await act(async () => {
        failA(
          new BinoChatError(
            "Não consegui ouvir seu áudio agora. Tenta de novo em alguns minutos.",
            "audio_indisponivel",
          ),
        );
      });
      // B espera atrás de A: drenar agora furaria a pergunta com
      // retry e esconderia o botão dela.
      expect(await screen.findByTestId("bino-chat-retry")).toBeInTheDocument();
      expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
    });

    it("pergunta antiga na fila drena mesmo com retry de gravação nova aguardando", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      seedChatForAudio();
      localStorage.setItem(
        "bino-chat-pendentes-v2:conta-a",
        JSON.stringify([
          { conversationId: "chat-1", text: "Tem blitz na BR-101?", messageId: "m1" },
        ]),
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
      await waitFor(() =>
        expect(callBinoChatMock).toHaveBeenCalledWith(
          "Tem blitz na BR-101?",
          expect.any(Array),
        ),
      );
      expect(screen.getByTestId("bino-chat-retry")).toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
    });
  });
});

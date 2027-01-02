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
  DeferredFileReader,
  setupDeferredReader,
  seedChatForAudio,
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

    it("falha de rede sem caber na fila mantém o Tentar de novo do áudio", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      callBinoAudioMock.mockRejectedValue(
        new BinoChatError(BINO_PENDING_NOTICE),
      );
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key.includes("pendentes-v2")) throw new Error("QuotaExceededError");
        return original.call(this, key, value);
      };
      try {
        openChat();
        const recorder = await startFakeRecording();
        // Já existe um item guardado: se a drenagem rodasse, ela
        // limparia o erro e esconderia o "Tentar de novo" do áudio.
        original.call(
          localStorage,
          "bino-chat-pendentes-v2:conta-a",
          JSON.stringify([{ conversationId: "outra", text: "Tem blitz?" }]),
        );
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
        });
        fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
        expect(await screen.findByTestId("bino-chat-error")).toHaveTextContent(
          /Sem espaço neste celular/i,
        );
        expect(screen.getByTestId("bino-chat-retry")).toBeInTheDocument();
        // A drenagem não rodou: o item guardado continua lá.
        expect(callBinoChatMock).not.toHaveBeenCalled();
      } finally {
        Storage.prototype.setItem = original;
      }
    });

    it("stop atrasado da gravação cancelada não para a gravação nova", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      openChat();
      const first = await startFakeRecording();
      // O navegador demora para emitir o stop da gravação cancelada.
      first.stop = () => {
        first.state = "inactive";
      };
      fireEvent.click(screen.getByRole("button", { name: /Cancelar gravação/i }));
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      // Começa outra gravação antes de o stop antigo chegar.
      fireEvent.click(screen.getByTestId("bino-chat-mic"));
      await screen.findByTestId("bino-chat-recording");
      act(() => {
        first.onstop?.();
      });
      // A gravação nova continua, sem erro da antiga por cima.
      expect(screen.getByTestId("bino-chat-recording")).toBeInTheDocument();
      expect(screen.queryByTestId("bino-chat-error")).not.toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
    });

    it("apagar a conversa com a leitura do áudio pendente não envia nem enfileira", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      setupDeferredReader();
      seedChatForAudio();
      openChat();
      fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      expect(DeferredFileReader.instance).not.toBeNull();
      // Apaga a conversa antes de a leitura terminar.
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
      act(() => {
        DeferredFileReader.instance?.release();
      });
      // Nada foi ao Bino e nada ficou guardado na fila.
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-audio")).not.toBeInTheDocument();
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
    });

    it("apagar tudo com a leitura do áudio pendente não envia nem enfileira", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      setupDeferredReader();
      seedChatForAudio();
      openChat();
      fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      expect(DeferredFileReader.instance).not.toBeNull();
      // Apaga tudo nas configurações antes de a leitura terminar.
      fireEvent.click(screen.getByRole("button", { name: /Voltar para as conversas/i }));
      fireEvent.click(screen.getByRole("button", { name: /Configurações do Bino/i }));
      fireEvent.click(screen.getByTestId("bino-chat-clear"));
      fireEvent.click(screen.getByTestId("bino-chat-clear-confirm"));
      act(() => {
        DeferredFileReader.instance?.release();
      });
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-audio")).not.toBeInTheDocument();
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
    });

    it("áudio novo espera atrás do Tentar de novo da pergunta anterior", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      callBinoChatMock.mockRejectedValue(new Error("caiu"));
      openChat();
      fireEvent.change(screen.getByTestId("bino-chat-input"), {
        target: { value: "Tem blitz?" },
      });
      fireEvent.click(screen.getByTestId("bino-chat-send"));
      expect(await screen.findByTestId("bino-chat-retry")).toBeInTheDocument();
      expect(screen.getByTestId("bino-chat-error")).toBeInTheDocument();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      // O áudio entra atrás do retry aguardando, em ordem: não
      // fura, não apaga o botão e não responde antes da anterior.
      expect(await screen.findByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
      expect(screen.getByTestId("bino-chat-retry")).toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
    });

    it("gravação longa para sozinha aos 60 segundos sem enviar áudio vazio", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      vi.useFakeTimers();
      try {
        openChat();
        fireEvent.click(screen.getByTestId("bino-chat-mic"));
        await act(async () => {});
        expect(screen.getByTestId("bino-chat-recording")).toBeInTheDocument();
        act(() => {
          vi.advanceTimersByTime(60_000);
        });
        expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
        expect(screen.queryByTestId("bino-chat-audio")).not.toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it("segundo áudio durante a transcrição do primeiro sai depois, em ordem", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      let releaseFirst: (value: { reply: string; transcript: string }) => void =
        () => {};
      callBinoAudioMock
        .mockImplementationOnce(
          () => new Promise((resolve) => { releaseFirst = resolve; }),
        )
        .mockResolvedValueOnce({
          reply: "Para mil quilômetros, sim.",
          transcript: "E para mil quilômetros?",
        });
      openChat();
      const first = await startFakeRecording();
      act(() => {
        first.ondataavailable?.({ data: new Blob(["um"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
      // Grava o segundo enquanto o primeiro ainda transcreve.
      fireEvent.click(screen.getByTestId("bino-chat-mic"));
      await screen.findByTestId("bino-chat-recording");
      const second = FakeMediaRecorder.instances[1];
      act(() => {
        second.ondataavailable?.({ data: new Blob(["dois"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      // Serializado: nenhuma chamada nova antes de o primeiro voltar.
      expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      await act(async () => {
        releaseFirst({ reply: "Tem sim, no km 120.", transcript: "Tem blitz?" });
      });
      expect(
        await screen.findByText("Para mil quilômetros, sim."),
      ).toBeInTheDocument();
      expect(callBinoAudioMock).toHaveBeenCalledTimes(2);
      // O segundo levou o contexto do primeiro.
      expect(callBinoAudioMock.mock.calls[1][1]).toEqual(
        expect.arrayContaining([
          { role: "user", text: "Tem blitz?" },
          { role: "bino", text: "Tem sim, no km 120." },
        ]),
      );
    });
  });
});

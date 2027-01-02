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

    it("apagar a conversa durante a chamada não reenfileira o áudio", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      seedChatForAudio();
      let rejectCall: (error: Error) => void = () => {};
      callBinoAudioMock.mockImplementationOnce(
        () => new Promise((_, reject) => { rejectCall = reject; }),
      );
      openChat();
      fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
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
      // A chamada falha por rede depois da exclusão.
      await act(async () => {
        rejectCall(new BinoChatError(BINO_PENDING_NOTICE));
      });
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
      expect(screen.queryByTestId("bino-chat-retry")).not.toBeInTheDocument();
    });

    it("gravação vazia avisa em vez de sumir em silêncio", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      openChat();
      await startFakeRecording();
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      expect(
        await screen.findByText(/gravação veio vazia/i),
      ).toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-audio")).not.toBeInTheDocument();
    });

    it("erro do gravador fecha a barra e avisa, sem travar gravando", async () => {
      const track = { stop: vi.fn(), readyState: "live" };
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      });
      setupAudio(getUserMedia);
      openChat();
      const recorder = await startFakeRecording();
      act(() => { recorder.onerror?.(); });
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      expect(await screen.findByText(/gravação parou sozinha/i)).toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      expect(track.stop).toHaveBeenCalled();
      // Dá pra gravar de novo: o erro não trava o microfone.
      fireEvent.click(screen.getByTestId("bino-chat-mic"));
      await screen.findByTestId("bino-chat-recording");
    });

    it("trilha do microfone encerrada no meio fecha a barra e avisa", async () => {
      const track: { stop: ReturnType<typeof vi.fn>; readyState: string; onended: (() => void) | null } = {
        stop: vi.fn(), readyState: "live", onended: null,
      };
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      });
      setupAudio(getUserMedia);
      openChat();
      await startFakeRecording();
      act(() => { track.readyState = "ended"; track.onended?.(); });
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      expect(await screen.findByText(/gravação parou sozinha/i)).toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
    });

    it("analisador suspenso não acusa silêncio nem descarta a fala gravada", async () => {
      const track = { stop: vi.fn(), readyState: "live", muted: false };
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      });
      setupAudio(getUserMedia, { audioContextState: "suspended", analyserValue: 128 });
      vi.useFakeTimers();
      try {
        openChat();
        fireEvent.click(screen.getByTestId("bino-chat-mic"));
        await act(async () => {});
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
          vi.advanceTimersByTime(7000);
        });
        expect(screen.queryByText(/Não tô ouvindo nada/i)).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
        await act(async () => {});
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("analisador interrompido no meio invalida a prova de silêncio", async () => {
      const track = { stop: vi.fn(), readyState: "live", muted: false };
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      });
      const { audioContexts } = setupAudio(getUserMedia, { analyserValue: 128 });
      vi.useFakeTimers();
      try {
        openChat();
        fireEvent.click(screen.getByTestId("bino-chat-mic"));
        await act(async () => {});
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
          vi.advanceTimersByTime(3000);
        });
        expect(screen.getAllByText(/Não tô ouvindo nada/i).length).toBeGreaterThan(0);
        act(() => {
          audioContexts[0].state = "interrupted";
          audioContexts[0].onstatechange?.();
          vi.advanceTimersByTime(200);
        });
        expect(screen.queryByText(/Não tô ouvindo nada/i)).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
        await act(async () => {});
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("silêncio real com analisador rodando continua sem enviar", async () => {
      const track = { stop: vi.fn(), readyState: "live", muted: false };
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      });
      setupAudio(getUserMedia, { analyserValue: 128 });
      vi.useFakeTimers();
      try {
        openChat();
        fireEvent.click(screen.getByTestId("bino-chat-mic"));
        await act(async () => {});
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["silêncio"], { type: "audio/webm" }) });
          vi.advanceTimersByTime(7000);
        });
        expect(screen.getAllByText(/Não tô ouvindo nada/i).length).toBeGreaterThan(0);
        fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
        await act(async () => {});
        expect(screen.getByText(/Não ouvi fala nesse áudio/i)).toBeInTheDocument();
        expect(callBinoAudioMock).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("fala baixa acima do ruído não vira aviso de silêncio", async () => {
      const track = { stop: vi.fn(), readyState: "live", muted: false };
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      });
      // Desvio de 2/128: fala baixa, mas audível e acima do zero digital.
      setupAudio(getUserMedia, { analyserValue: 130 });
      vi.useFakeTimers();
      try {
        openChat();
        fireEvent.click(screen.getByTestId("bino-chat-mic"));
        await act(async () => {});
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
          vi.advanceTimersByTime(7000);
        });
        expect(screen.queryByText(/Não tô ouvindo nada/i)).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
        await act(async () => {});
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("mute no meio invalida a prova na hora, parar antes do RAF envia", async () => {
      const track: {
        stop: ReturnType<typeof vi.fn>; readyState: string; muted: boolean;
        onmute: (() => void) | null; onunmute: (() => void) | null;
      } = { stop: vi.fn(), readyState: "live", muted: false, onmute: null, onunmute: null };
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [track], getAudioTracks: () => [track],
      });
      setupAudio(getUserMedia, { analyserValue: 128 });
      vi.useFakeTimers();
      try {
        openChat();
        fireEvent.click(screen.getByTestId("bino-chat-mic"));
        await act(async () => {});
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
          vi.advanceTimersByTime(3000);
        });
        expect(screen.getAllByText(/Não tô ouvindo nada/i).length).toBeGreaterThan(0);
        act(() => { track.muted = true; track.onmute?.(); });
        expect(screen.queryByText(/Não tô ouvindo nada/i)).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
        await act(async () => {});
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally { vi.useRealTimers(); }
    });
  });
});

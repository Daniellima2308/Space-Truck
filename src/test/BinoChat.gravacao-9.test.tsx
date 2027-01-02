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
  swipeSideToComposer,
  pointerEvent,
} from "./binoChatAudioTestSetup";
import { BinoChat } from "@/components/BinoChat";
import { BinoChatError } from "@/lib/binoChat";
import {
  act,
  fireEvent,
  render,
  screen,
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

    it("lacuna entre amostras do analisador invalida a prova de silêncio", async () => {
      const track = { stop: vi.fn(), readyState: "live", muted: false };
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [track], getAudioTracks: () => [track],
      });
      setupAudio(getUserMedia, { analyserValue: 128 });
      vi.useFakeTimers();
      const rafCallbacks: FrameRequestCallback[] = [];
      const originalRaf = window.requestAnimationFrame;
      window.requestAnimationFrame = (cb) => { rafCallbacks.push(cb); return rafCallbacks.length; };
      try {
        openChat();
        fireEvent.click(screen.getByTestId("bino-chat-mic"));
        await act(async () => {});
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
          // Amostras regulares por 3s: aviso de silêncio liga.
          for (let t = 16; t <= 3000; t += 16) rafCallbacks.shift()?.(t);
          vi.advanceTimersByTime(3000);
          rafCallbacks.shift()?.(3200);
        });
        expect(screen.getAllByText(/Não tô ouvindo nada/i).length).toBeGreaterThan(0);
        act(() => {
          // RAF estrangulado: próxima amostra só 2s depois, contexto running.
          rafCallbacks.shift()?.(5000);
          rafCallbacks.shift()?.(5016);
        });
        expect(screen.queryByText(/Não tô ouvindo nada/i)).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
        await act(async () => {});
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        window.requestAnimationFrame = originalRaf;
        vi.useRealTimers();
      }
    });

    it("microfone mutado pelo aparelho falha visível em vez de fingir gravação", async () => {
      const track: {
        stop: ReturnType<typeof vi.fn>;
        readyState: string;
        muted: boolean;
        onmute: (() => void) | null;
        onunmute: (() => void) | null;
      } = {
        stop: vi.fn(), readyState: "live", muted: false, onmute: null, onunmute: null,
      };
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
        act(() => {
          track.muted = true;
          track.onmute?.();
          vi.advanceTimersByTime(1600);
        });
        expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
        expect(screen.getByText(/microfone foi silenciado pelo aparelho/i)).toBeInTheDocument();
        expect(track.stop).toHaveBeenCalled();
        expect(callBinoAudioMock).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("teto de 60s vale pelo relógio, mesmo com timer atrasado em segundo plano", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn(), readyState: "live" }],
        getAudioTracks: () => [{ stop: vi.fn(), readyState: "live" }],
      });
      setupAudio(getUserMedia);
      vi.useFakeTimers();
      try {
        openChat();
        fireEvent.click(screen.getByTestId("bino-chat-mic"));
        await act(async () => {});
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
        });
        // Segundo plano: o relógio anda 61s mas o timer só acorda uma vez.
        vi.setSystemTime(Date.now() + 61_000);
        act(() => { vi.advanceTimersByTime(300); });
        expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("stream quente mutada é encerrada e abre outra, sem mic sem dono", async () => {
      const mutedTrack = { stop: vi.fn(), readyState: "live", muted: false };
      const liveTrack = { stop: vi.fn(), readyState: "live", muted: false };
      const getUserMedia = vi.fn()
        .mockResolvedValueOnce({ getTracks: () => [mutedTrack], getAudioTracks: () => [mutedTrack] })
        .mockResolvedValue({ getTracks: () => [liveTrack], getAudioTracks: () => [liveTrack] });
      setupAudio(getUserMedia);
      Object.defineProperty(navigator, "permissions", {
        configurable: true,
        value: { query: vi.fn().mockResolvedValue({ state: "granted" }) },
      });
      openChat();
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(getUserMedia).toHaveBeenCalledTimes(1);
      mutedTrack.muted = true;
      fireEvent.click(screen.getByTestId("bino-chat-mic"));
      await screen.findByTestId("bino-chat-recording");
      expect(mutedTrack.stop).toHaveBeenCalled();
      expect(getUserMedia).toHaveBeenCalledTimes(2);
    });

    it("pré-aquecimento travado não trava o apertar: abre direto após o prazo", async () => {
      const liveTrack = { stop: vi.fn(), readyState: "live", muted: false };
      const lateTrack = { stop: vi.fn(), readyState: "live", muted: false };
      let resolveLate: (value: unknown) => void = () => undefined;
      const getUserMedia = vi.fn()
        .mockImplementationOnce(() => new Promise((resolve) => { resolveLate = resolve; }))
        .mockResolvedValue({ getTracks: () => [liveTrack], getAudioTracks: () => [liveTrack] });
      setupAudio(getUserMedia);
      Object.defineProperty(navigator, "permissions", {
        configurable: true,
        value: { query: vi.fn().mockResolvedValue({ state: "granted" }) },
      });
      vi.useFakeTimers();
      try {
        openChat();
        await act(async () => { await Promise.resolve(); await Promise.resolve(); });
        fireEvent.click(screen.getByTestId("bino-chat-mic"));
        await act(async () => { vi.advanceTimersByTime(1600); await Promise.resolve(); });
        expect(screen.getByTestId("bino-chat-recording")).toBeInTheDocument();
        expect(getUserMedia).toHaveBeenCalledTimes(2);
        // Resolução tardia do pré-aquecimento encerra a própria
        // captura: nunca duas abertas ao mesmo tempo.
        await act(async () => {
          resolveLate({ getTracks: () => [lateTrack], getAudioTracks: () => [lateTrack] });
          await Promise.resolve(); await Promise.resolve();
        });
        expect(lateTrack.stop).toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("captura do dedo perdida segurando vira barra de toque, sem prender", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn(), readyState: "live" }],
        getAudioTracks: () => [{ stop: vi.fn(), readyState: "live" }],
      });
      setupAudio(getUserMedia);
      vi.useFakeTimers();
      try {
        openChat();
        fireEvent(screen.getByTestId("bino-chat-mic"), pointerEvent("pointerdown", 300, 7));
        await act(async () => { await Promise.resolve(); });
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
          vi.advanceTimersByTime(1500);
        });
        fireEvent(window, pointerEvent("lostpointercapture", 300, 7));
        // Barra continua como toque: enviar pelo botão funciona.
        expect(screen.getByTestId("bino-chat-recording")).toBeInTheDocument();
        expect(screen.queryByTestId("bino-hold-record-hint")).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
        await act(async () => { await Promise.resolve(); });
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("autorização sem evento stop destrava a miniatura depois do prazo", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn(), readyState: "live" }],
        getAudioTracks: () => [{ stop: vi.fn(), readyState: "live" }],
      });
      setupAudio(getUserMedia);
      render(<BinoChat />);
      swipeSideToComposer();
      fireEvent.click(screen.getByTestId("bino-mini-mic"));
      const bar = await screen.findByTestId("bino-chat-recording");
      const recorder = FakeMediaRecorder.instances[0];
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      // Gravador morre sem emitir stop depois do "Parar e enviar".
      recorder.stop = () => { recorder.state = "inactive"; };
      fireEvent.click(within(bar).getByRole("button", { name: /Parar e enviar/i }));
      const realNow = Date.now();
      vi.spyOn(Date, "now").mockReturnValue(realNow + 6000);
      fireEvent.click(screen.getByTestId("bino-mini-mic"));
      await screen.findByTestId("bino-chat-recording");
      expect(FakeMediaRecorder.instances.length).toBe(2);
    });

    it("erro terminal de áudio não deixa bolha pendente presa", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      callBinoAudioMock.mockRejectedValue(
        new BinoChatError("Não ouvi fala nesse áudio.", "audio_sem_fala"),
      );
      openChat();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      expect(await screen.findByTestId("bino-chat-error")).toBeInTheDocument();
      expect(screen.queryByText(/^(Aguardando envio|Aguardando sinal)$/)).not.toBeInTheDocument();
    });
  });
});

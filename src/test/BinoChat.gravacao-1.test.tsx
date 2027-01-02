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

    it("grava áudio, o Bino transcreve, mostra o que ouviu e responde", async () => {
      callBinoAudioMock.mockResolvedValueOnce({
        reply: "Ouvi sim, parceiro. Pode deixar.",
        transcript: "Pergunta em áudio",
        voiceAudio: {
          dataUrl: "data:audio/wav;base64,AAAA",
          durationSeconds: 3,
        },
      });
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      openChat();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      expect(await screen.findByTestId("bino-chat-audio")).toBeInTheDocument();
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      // O áudio foi para a função e a transcrição apareceu na conversa.
      expect(callBinoAudioMock).toHaveBeenCalledWith(
        { data: "AAAA", mimeType: "audio/webm" },
        expect.any(Array),
      );
      expect(await screen.findAllByText("Pergunta em áudio")).toHaveLength(1);
      expect(
        await screen.findByText("Ouvi sim, parceiro. Pode deixar."),
      ).toBeInTheDocument();
      // Mandou áudio, recebe áudio: player da minha voz + transcrição.
      expect(screen.getByText(/Minha voz/)).toBeInTheDocument();
      expect(screen.getAllByTestId("bino-chat-audio").length).toBeGreaterThan(1);
    });

    it("pré-aquece o microfone ao abrir o chat e apertar grava sem reabrir", async () => {
      const track = { stop: vi.fn(), readyState: "live" };
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      });
      setupAudio(getUserMedia);
      Object.defineProperty(navigator, "permissions", {
        configurable: true,
        value: { query: vi.fn().mockResolvedValue({ state: "granted" }) },
      });
      openChat();
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      // Pré-aquecido na abertura, antes de apertar.
      expect(getUserMedia).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByTestId("bino-chat-mic"));
      await screen.findByTestId("bino-chat-recording");
      // Apertar reusou a stream quente: nenhuma segunda abertura.
      expect(getUserMedia).toHaveBeenCalledTimes(1);
      expect(FakeMediaRecorder.instances[0].state).toBe("recording");
      fireEvent.click(screen.getByRole("button", { name: /Cancelar gravação/i }));
      expect(track.stop).toHaveBeenCalled();
    });

    it("sem permissão concedida não pré-aquece e após enviar reusa a stream quente", async () => {
      const track = { stop: vi.fn(), readyState: "live" };
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      });
      setupAudio(getUserMedia);
      Object.defineProperty(navigator, "permissions", {
        configurable: true,
        value: { query: vi.fn().mockResolvedValue({ state: "prompt" }) },
      });
      openChat();
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(getUserMedia).not.toHaveBeenCalled();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      await screen.findByTestId("bino-chat-audio");
      // Segunda fala reusa a stream quente, sem reabrir o aparelho.
      fireEvent.click(screen.getByTestId("bino-chat-mic"));
      await screen.findByTestId("bino-chat-recording");
      expect(getUserMedia).toHaveBeenCalledTimes(1);
    });

    it("apertar durante o pré-aquecimento espera a mesma stream, sem abrir outra", async () => {
      const track = { stop: vi.fn(), readyState: "live" };
      let resolveStream: (value: unknown) => void = () => undefined;
      const getUserMedia = vi.fn().mockImplementation(
        () => new Promise((resolve) => { resolveStream = resolve; }),
      );
      setupAudio(getUserMedia);
      Object.defineProperty(navigator, "permissions", {
        configurable: true,
        value: { query: vi.fn().mockResolvedValue({ state: "granted" }) },
      });
      openChat();
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(getUserMedia).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByTestId("bino-chat-mic"));
      await act(async () => {
        resolveStream({ getTracks: () => [track], getAudioTracks: () => [track] });
        await Promise.resolve(); await Promise.resolve();
      });
      await screen.findByTestId("bino-chat-recording");
      expect(getUserMedia).toHaveBeenCalledTimes(1);
    });

    it("microfone da caixinha grava na miniatura, sem abrir a tela cheia", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      render(<BinoChat />);
      swipeSideToComposer();
      fireEvent.click(screen.getByRole("button", { name: /Gravar áudio pro Bino/i }));
      const bar = await screen.findByTestId("bino-chat-recording");
      // Barra premium: onda animada, tempo e teto, sem texto cortado.
      await waitFor(() => {
        expect(bar.querySelectorAll("[data-testid=bino-rec-level]").length).toBeGreaterThan(8);
      });
      expect(within(bar).getByText("0:00")).toBeInTheDocument();
      expect(within(bar).getByText("/1:00")).toBeInTheDocument();
      expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
      const recorder = FakeMediaRecorder.instances[0];
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(within(bar).getByRole("button", { name: /Parar e enviar/i }));
      // Resposta na miniatura, caixinha de volta, tela cheia fechada.
      const mini = await screen.findByTestId("bino-mini");
      expect(await within(mini).findByText(/Ouvi sim, parceiro/i)).toBeInTheDocument();
      expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
      expect(screen.getByPlaceholderText(/^Fala ou digita…$/i)).toBeInTheDocument();
      expect(document.activeElement).not.toBe(
        screen.getByPlaceholderText(/^Fala ou digita…$/i),
      );
    });

    it("segurar o microfone da caixinha grava e soltar envia", async () => {
      const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => undefined);
      vi.useFakeTimers();
      let now = 100;
      const performanceSpy = vi.spyOn(performance, "now").mockImplementation(() => now += 10);
      try {
        const getUserMedia = vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        });
        setupAudio(getUserMedia);
        render(<BinoChat />);
        swipeSideToComposer();
        const mic = screen.getByTestId("bino-mini-mic");
        fireEvent.pointerDown(mic, { pointerId: 1, button: 0 });
        await act(async () => { await Promise.resolve(); });
        expect(screen.getByTestId("bino-hold-record-hint")).toBeTruthy();
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
          vi.advanceTimersByTime(1500);
        });
        fireEvent.pointerUp(window, { pointerId: 1 });
        await act(async () => { await Promise.resolve(); });
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
        expect(debugSpy).toHaveBeenCalledWith("[bino] mic press->recording ms", expect.any(Number));
        expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
      } finally {
        debugSpy.mockRestore();
        performanceSpy.mockRestore();
        vi.useRealTimers();
      }
    });

    it("segurar o microfone do chat expandido grava e soltar envia", async () => {
      vi.useFakeTimers();
      try {
        const getUserMedia = vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        });
        setupAudio(getUserMedia);
        openChat();
        const attach = screen.getByTestId("bino-chat-attach");
    const mic = screen.getByTestId("bino-chat-mic");
        fireEvent.pointerDown(mic, { pointerId: 2, button: 0 });
        await act(async () => { await Promise.resolve(); });
        expect(screen.getByTestId("bino-hold-record-hint")).toBeTruthy();
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
          vi.advanceTimersByTime(1500);
        });
        fireEvent.pointerUp(window, { pointerId: 2 });
        await act(async () => { await Promise.resolve(); });
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("segurar e deslizar pra esquerda cancela na caixinha, sem enviar", async () => {
      vi.useFakeTimers();
      try {
        const getUserMedia = vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        });
        setupAudio(getUserMedia);
        render(<BinoChat />);
        swipeSideToComposer();
        const mic = screen.getByTestId("bino-mini-mic");
        fireEvent(mic, pointerEvent("pointerdown", 300));
        await act(async () => { await Promise.resolve(); });
        expect(screen.getByTestId("bino-hold-record-hint")).toHaveTextContent(/Desliza pra cancelar/i);
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
          vi.advanceTimersByTime(1500);
        });
        fireEvent(window, pointerEvent("pointermove", 210));
        act(() => { vi.advanceTimersByTime(16); });
        expect(screen.getByTestId("bino-hold-record-hint")).toHaveTextContent(/Solta pra cancelar/i);
        fireEvent(window, pointerEvent("pointerup", 210));
        await act(async () => { await Promise.resolve(); });
        expect(callBinoAudioMock).not.toHaveBeenCalled();
        expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
        expect(screen.getByPlaceholderText(/^Fala ou digita…$/i)).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

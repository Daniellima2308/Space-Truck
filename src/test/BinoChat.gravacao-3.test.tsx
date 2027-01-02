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

    it("segurar parado sem mexer o dedo grava: cancelamento tardio não descarta", async () => {
      vi.useFakeTimers();
      try {
        const getUserMedia = vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        });
        setupAudio(getUserMedia);
        const capture = vi.fn();
        document.body.setPointerCapture = capture;
        render(<BinoChat />);
        swipeSideToComposer();
        fireEvent(screen.getByTestId("bino-mini-mic"), pointerEvent("pointerdown", 300, 8));
        await act(async () => { await Promise.resolve(); });
        // Dedo capturado num elemento estável: botão desmontar
        // não cancela o gesto.
        expect(capture).toHaveBeenCalledWith(8);
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
          vi.advanceTimersByTime(1500);
        });
        // Android cancela o toque parado (long-press): gravação
        // continua na barra, sem precisar mexer o dedo.
        fireEvent(window, pointerEvent("pointercancel", 300, 8));
        expect(screen.getByTestId("bino-chat-recording")).toBeTruthy();
        expect(callBinoAudioMock).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
        await act(async () => { await Promise.resolve(); });
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("segurar com microfone demorando: barra aparece já e soltar vira barra de toque", async () => {
      vi.useFakeTimers();
      try {
        let liberarMicrofone: (stream: { getTracks: () => Array<{ stop: () => void }> }) => void = () => undefined;
        const getUserMedia = vi.fn().mockImplementation(
          () => new Promise((resolve) => { liberarMicrofone = resolve; }),
        );
        setupAudio(getUserMedia);
        render(<BinoChat />);
        swipeSideToComposer();
        fireEvent.pointerDown(screen.getByTestId("bino-mini-mic"), { pointerId: 6, button: 0 });
        // Barra na hora, mesmo sem o microfone ter aberto.
        expect(screen.getByTestId("bino-chat-recording")).toBeTruthy();
        expect(screen.getByTestId("bino-rec-pending")).toHaveTextContent(/Preparando o microfone/i);
        act(() => { vi.advanceTimersByTime(1500); });
        fireEvent.pointerUp(window, { pointerId: 6 });
        // Soltar antes de abrir não descarta em silêncio.
        expect(screen.getByTestId("bino-chat-recording")).toBeTruthy();
        await act(async () => {
          liberarMicrofone({ getTracks: () => [{ stop: vi.fn() }] });
          await Promise.resolve();
        });
        const recorder = FakeMediaRecorder.instances[0];
        expect(recorder).toBeTruthy();
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
        });
        fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
        await act(async () => { await Promise.resolve(); });
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("diálogo de permissão interrompe o toque com microfone abrindo: gravação não some", async () => {
      vi.useFakeTimers();
      try {
        let liberarMicrofone: (stream: { getTracks: () => Array<{ stop: () => void }> }) => void = () => undefined;
        const getUserMedia = vi.fn().mockImplementation(
          () => new Promise((resolve) => { liberarMicrofone = resolve; }),
        );
        setupAudio(getUserMedia);
        render(<BinoChat />);
        swipeSideToComposer();
        fireEvent.pointerDown(screen.getByTestId("bino-mini-mic"), { pointerId: 7, button: 0 });
        expect(screen.getByTestId("bino-rec-pending")).toBeTruthy();
        fireEvent.pointerCancel(window, { pointerId: 7 });
        await act(async () => {
          liberarMicrofone({ getTracks: () => [{ stop: vi.fn() }] });
          await Promise.resolve();
        });
        expect(screen.getByTestId("bino-chat-recording")).toBeTruthy();
        expect(FakeMediaRecorder.instances).toHaveLength(1);
        fireEvent.click(screen.getByRole("button", { name: /Cancelar gravação/i }));
        expect(screen.queryByTestId("bino-chat-recording")).toBeNull();
        expect(callBinoAudioMock).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("resposta a áudio no limite da voz avisa o limite na conversa e na miniatura", async () => {
      callBinoAudioMock.mockResolvedValue({
        reply: "Ouvi sim, parceiro. Pode deixar.",
        transcript: "Pergunta em áudio",
        voiceFallback: true,
        voiceFallbackReasonCode: "voz_limite",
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
      expect(
        await screen.findByText(/bateu no limite de uso/i),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/não carregou com esse sinal/i),
      ).not.toBeInTheDocument();
    });

    it("miniatura também avisa o limite da voz na resposta a áudio", async () => {
      callBinoAudioMock.mockResolvedValue({
        reply: "Ouvi sim, parceiro. Pode deixar.",
        transcript: "Pergunta em áudio",
        voiceFallback: true,
        voiceFallbackReasonCode: "voz_limite",
      });
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      render(<BinoChat />);
      swipeSideToComposer();
      fireEvent.click(screen.getByRole("button", { name: /Gravar áudio pro Bino/i }));
      const bar = await screen.findByTestId("bino-chat-recording");
      const recorder = FakeMediaRecorder.instances[0];
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(within(bar).getByRole("button", { name: /Parar e enviar/i }));
      const mini = await screen.findByTestId("bino-mini");
      expect(
        await within(mini).findByText(/bateu no limite de uso/i),
      ).toBeInTheDocument();
    });

    it("cancelar a gravação da miniatura descarta e nada é enviado", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      render(<BinoChat />);
      swipeSideToComposer();
      fireEvent.click(screen.getByRole("button", { name: /Gravar áudio pro Bino/i }));
      const bar = await screen.findByTestId("bino-chat-recording");
      const recorder = FakeMediaRecorder.instances[0];
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(within(bar).getByRole("button", { name: /Cancelar gravação/i }));
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
    });

    it("fechar a miniatura gravando descarta a gravação", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      render(<BinoChat />);
      swipeSideToComposer();
      fireEvent.click(screen.getByRole("button", { name: /Gravar áudio pro Bino/i }));
      await screen.findByTestId("bino-chat-recording");
      const recorder = FakeMediaRecorder.instances[0];
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Fechar a conversa rápida/i }));
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
    });

    it("erro de microfone aparece na miniatura, sem abrir a tela cheia", async () => {
      setupAudio(vi.fn().mockRejectedValue(new DOMException("negado", "NotAllowedError")));
      render(<BinoChat />);
      swipeSideToComposer();
      fireEvent.click(screen.getByRole("button", { name: /Gravar áudio pro Bino/i }));
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(/Não consegui gravar o áudio/i);
      expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
    });

    it("deslizar pra baixo gravando descarta a gravação da miniatura", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      render(<BinoChat />);
      swipeSideToComposer();
      fireEvent.click(screen.getByRole("button", { name: /Gravar áudio pro Bino/i }));
      await screen.findByTestId("bino-chat-recording");
      const recorder = FakeMediaRecorder.instances[0];
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      const btn = screen.getByTestId("bino-chat-button");
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 500 }));
      fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 580 }));
      fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 600 }));
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
    });

    it("clicar no medalhão gravando abre a conversa com controles, não a lista", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      render(<BinoChat />);
      swipeSideToComposer();
      // O clique que o navegador dispara após o deslize é consumido.
      fireEvent.click(screen.getByTestId("bino-chat-button"));
      fireEvent.click(screen.getByRole("button", { name: /Gravar áudio pro Bino/i }));
      await screen.findByTestId("bino-chat-recording");
      fireEvent.click(screen.getByTestId("bino-chat-button"));
      expect(await screen.findByRole("dialog", { name: /Chat do Bino/i })).toBeInTheDocument();
      expect(screen.getByTestId("bino-chat-recording")).toBeInTheDocument();
    });
  });
});

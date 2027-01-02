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
  swipeSideToComposer,
  pointerEvent,
} from "./binoChatAudioTestSetup";
import { BinoChat } from "@/components/BinoChat";
import {
  act,
  fireEvent,
  render,
  screen,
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

    it("deslizar pra cancelar e voltar com o dedo desarma no chat expandido", async () => {
      vi.useFakeTimers();
      try {
        const getUserMedia = vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        });
        setupAudio(getUserMedia);
        openChat();
        const mic = screen.getByTestId("bino-chat-mic");
        fireEvent(mic, pointerEvent("pointerdown", 300, 12));
        await act(async () => { await Promise.resolve(); });
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
          vi.advanceTimersByTime(1500);
        });
        fireEvent(window, pointerEvent("pointermove", 200, 12));
        act(() => { vi.advanceTimersByTime(16); });
        expect(screen.getByTestId("bino-hold-record-hint")).toHaveTextContent(/Solta pra cancelar/i);
        fireEvent(window, pointerEvent("pointermove", 295, 12));
        act(() => { vi.advanceTimersByTime(16); });
        expect(screen.getByTestId("bino-hold-record-hint")).toHaveTextContent(/Desliza pra cancelar/i);
        fireEvent(window, pointerEvent("pointerup", 295, 12));
        await act(async () => { await Promise.resolve(); });
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("barra segue o dedo deslizando pra esquerda, 1:1", async () => {
      vi.useFakeTimers();
      try {
        const getUserMedia = vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        });
        setupAudio(getUserMedia);
        render(<BinoChat />);
        swipeSideToComposer();
        fireEvent(screen.getByTestId("bino-mini-mic"), pointerEvent("pointerdown", 300, 21));
        await act(async () => { await Promise.resolve(); });
        const bar = screen.getByTestId("bino-chat-recording");
        fireEvent(window, pointerEvent("pointermove", 260, 21));
        act(() => { vi.advanceTimersByTime(16); });
        expect(bar.style.transform).toContain("translate3d(-40px");
        fireEvent(window, pointerEvent("pointermove", 228, 21));
        act(() => { vi.advanceTimersByTime(16); });
        expect(bar.style.transform).toContain("translate3d(-72px");
        expect(screen.getByTestId("bino-hold-record-hint")).toHaveTextContent(/Solta pra cancelar/i);
        // Voltar com o dedo: barra volta junto e desarma.
        fireEvent(window, pointerEvent("pointermove", 290, 21));
        act(() => { vi.advanceTimersByTime(16); });
        expect(bar.style.transform).toContain("translate3d(-10px");
        expect(screen.getByTestId("bino-hold-record-hint")).toHaveTextContent(/Desliza pra cancelar/i);
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
          vi.advanceTimersByTime(1500);
        });
        fireEvent(window, pointerEvent("pointerup", 290, 21));
        await act(async () => { await Promise.resolve(); });
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("deslizar pra cima trava: soltar continua gravando sem segurar", async () => {
      vi.useFakeTimers();
      try {
        const getUserMedia = vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        });
        setupAudio(getUserMedia);
        openChat();
        fireEvent(screen.getByTestId("bino-chat-mic"), pointerEvent("pointerdown", 300, 22, 600));
        await act(async () => { await Promise.resolve(); });
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
          vi.advanceTimersByTime(1500);
        });
        fireEvent(window, pointerEvent("pointermove", 300, 22, 560));
        act(() => { vi.advanceTimersByTime(16); });
        expect(screen.getByTestId("bino-rec-lock")).toBeTruthy();
        fireEvent(window, pointerEvent("pointermove", 300, 22, 520));
        act(() => { vi.advanceTimersByTime(16); });
        expect(screen.getByTestId("bino-hold-record-hint")).toHaveTextContent(/Solta pra travar/i);
        fireEvent(window, pointerEvent("pointerup", 300, 22, 520));
        await act(async () => { await Promise.resolve(); });
        // Travado: nada enviado, barra continua com cadeado.
        expect(callBinoAudioMock).not.toHaveBeenCalled();
        expect(screen.getByTestId("bino-chat-recording")).toBeTruthy();
        expect(screen.getByTestId("bino-hold-record-hint")).toHaveTextContent(/Gravando travado/i);
        act(() => { vi.advanceTimersByTime(2000); });
        fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
        await act(async () => { await Promise.resolve(); });
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("cancelar armado vence o teto de 60 segundos: descarta, não envia", async () => {
      vi.useFakeTimers();
      try {
        const getUserMedia = vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        });
        setupAudio(getUserMedia);
        openChat();
        const mic = screen.getByTestId("bino-chat-mic");
        fireEvent(mic, pointerEvent("pointerdown", 300, 13));
        await act(async () => { await Promise.resolve(); });
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
        });
        fireEvent(window, pointerEvent("pointermove", 200, 13));
        act(() => { vi.advanceTimersByTime(16); });
        expect(screen.getByTestId("bino-hold-record-hint")).toHaveTextContent(/Solta pra cancelar/i);
        act(() => { vi.advanceTimersByTime(61_000); });
        await act(async () => { await Promise.resolve(); });
        expect(callBinoAudioMock).not.toHaveBeenCalled();
        expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
        fireEvent(window, pointerEvent("pointerup", 200, 13));
        await act(async () => { await Promise.resolve(); });
        expect(callBinoAudioMock).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("toque rápido no microfone mantém a barra com parar e cancelar", async () => {
      vi.useFakeTimers();
      try {
        const getUserMedia = vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        });
        setupAudio(getUserMedia);
        render(<BinoChat />);
        swipeSideToComposer();
        const mic = screen.getByTestId("bino-mini-mic");
        fireEvent.pointerDown(mic, { pointerId: 3, button: 0 });
        await act(async () => { await Promise.resolve(); });
        fireEvent.pointerUp(window, { pointerId: 3 });
        // Barra continua, nada enviado ainda, uma gravação só.
        expect(screen.getByTestId("bino-chat-recording")).toBeTruthy();
        expect(FakeMediaRecorder.instances).toHaveLength(1);
        expect(callBinoAudioMock).not.toHaveBeenCalled();
        const recorder = FakeMediaRecorder.instances[0];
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

    it("soltar com pouco captado não envia 0:00: vira barra de toque", async () => {
      vi.useFakeTimers();
      try {
        const getUserMedia = vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        });
        setupAudio(getUserMedia);
        render(<BinoChat />);
        swipeSideToComposer();
        fireEvent.pointerDown(screen.getByTestId("bino-mini-mic"), { pointerId: 4, button: 0 });
        await act(async () => { await Promise.resolve(); });
        act(() => { vi.advanceTimersByTime(450); });
        fireEvent.pointerUp(window, { pointerId: 4 });
        // Nada enviado vazio e a barra continua pra ele falar.
        expect(callBinoAudioMock).not.toHaveBeenCalled();
        expect(screen.getByTestId("bino-chat-recording")).toBeTruthy();
        const recorder = FakeMediaRecorder.instances[0];
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
          vi.advanceTimersByTime(1500);
        });
        fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
        await act(async () => { await Promise.resolve(); });
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("cancelamento do toque descarta a gravação, sem capturar escondido", async () => {
      vi.useFakeTimers();
      try {
        const getUserMedia = vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        });
        setupAudio(getUserMedia);
        render(<BinoChat />);
        swipeSideToComposer();
        fireEvent.pointerDown(screen.getByTestId("bino-mini-mic"), { pointerId: 5, button: 0 });
        await act(async () => { await Promise.resolve(); });
        fireEvent.pointerCancel(window, { pointerId: 5 });
        expect(screen.queryByTestId("bino-chat-recording")).toBeNull();
        expect(callBinoAudioMock).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

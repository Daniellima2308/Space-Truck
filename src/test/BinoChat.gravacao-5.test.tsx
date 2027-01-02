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
import { BINO_GREETING_FIRST } from "@/lib/binoChat";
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

    it("cancelar a gravação não envia áudio nenhum", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      openChat();
      await startFakeRecording();
      fireEvent.click(screen.getByRole("button", { name: /Cancelar gravação/i }));
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      expect(screen.queryByTestId("bino-chat-audio")).not.toBeInTheDocument();
    });

    it("fechar o chat descarta a gravação sem enviar", async () => {
      const trackStop = vi.fn();
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: trackStop }],
      });
      setupAudio(getUserMedia);
      openChat();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Fechar o chat do Bino/i }));
      // O microfone foi solto na hora — antes, fechar o chat deixava
      // ele ativo escondido até os 60 s, sem controle nenhum na tela.
      expect(trackStop).toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      // Sair sem escolher enviar descarta: nada foi ao Bino e nada
      // ficou na conversa.
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      // Reabre a MESMA conversa: nenhuma bolha [Áudio] guardada, e a
      // fila offline continua vazia.
      const saved = JSON.parse(
        localStorage.getItem("bino-chats:v1:conta-a") ?? "[]",
      ) as Array<{ messages: Array<{ text: string }> }>;
      expect(
        saved.flatMap((chat) => chat.messages.map((m) => m.text)),
      ).not.toContain("[Áudio]");
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
      expect(screen.queryByTestId("bino-chat-audio")).not.toBeInTheDocument();
    });

    it("voltar para a lista também para a gravação, sem deixar o microfone ativo", async () => {
      const trackStop = vi.fn();
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: trackStop }],
      });
      setupAudio(getUserMedia);
      openChat();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Voltar para as conversas/i }));
      expect(trackStop).toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      const saved = JSON.parse(
        localStorage.getItem("bino-chats:v1:conta-a") ?? "[]",
      ) as Array<{ messages: Array<{ text: string }> }>;
      expect(
        saved.flatMap((chat) => chat.messages.map((m) => m.text)),
      ).not.toContain("[Áudio]");
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
    });

    it("abrir as configurações também para a gravação, sem deixar o microfone ativo", async () => {
      const trackStop = vi.fn();
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: trackStop }],
      });
      setupAudio(getUserMedia);
      openChat();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Configurações do Bino/i }));
      expect(trackStop).toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "IA offline" })).toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      const saved = JSON.parse(
        localStorage.getItem("bino-chats:v1:conta-a") ?? "[]",
      ) as Array<{ messages: Array<{ text: string }> }>;
      expect(
        saved.flatMap((chat) => chat.messages.map((m) => m.text)),
      ).not.toContain("[Áudio]");
    });

    it("microfone negado mostra erro simples em vez de travar", async () => {
      const getUserMedia = vi.fn().mockRejectedValue(new Error("negado"));
      setupAudio(getUserMedia);
      openChat();
      fireEvent.click(screen.getByTestId("bino-chat-mic"));
      expect(await screen.findByText(/Não consegui acessar o microfone/i)).toBeInTheDocument();
    });

    it("microfone negado tem título de gravação e nenhum Tentar de novo", async () => {
      const getUserMedia = vi.fn().mockRejectedValue(new Error("negado"));
      setupAudio(getUserMedia);
      openChat();
      fireEvent.click(screen.getByTestId("bino-chat-mic"));
      expect(await screen.findByText("Não consegui gravar o áudio")).toBeInTheDocument();
      expect(screen.queryByTestId("bino-chat-retry")).not.toBeInTheDocument();
    });

    it("áudio longo fica só na sessão, sem virar data:", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      const createObjectURL = vi.fn().mockReturnValue("blob:audio-grande");
      URL.createObjectURL = createObjectURL;
      openChat();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({
          data: new Blob([new Uint8Array(900_000)], { type: "audio/webm" }),
        });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      expect(await screen.findByTestId("bino-chat-audio")).toBeInTheDocument();
      expect(createObjectURL).toHaveBeenCalled();
    });

    it("áudio de 150 KB já fica só na sessão: o limite de data: baixou para 100 KB", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      const createObjectURL = vi.fn().mockReturnValue("blob:audio-150k");
      URL.createObjectURL = createObjectURL;
      openChat();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({
          data: new Blob([new Uint8Array(150_000)], { type: "audio/webm" }),
        });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      expect(await screen.findByTestId("bino-chat-audio")).toBeInTheDocument();
      expect(createObjectURL).toHaveBeenCalled();
    });

    it("fila antiga com perguntas repetidas iguais entrega as duas", async () => {
      const seeded = [
        {
          id: "chat-1",
          title: "Tem blitz?",
          createdAt: "2026-12-11T00:00:00.000Z",
          updatedAt: "2026-12-11T00:02:00.000Z",
          messages: [
            { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
            { id: "m1", role: "user", text: "Tem blitz?", pending: true, createdAt: "2026-12-11T00:01:00.000Z" },
            { id: "m2", role: "user", text: "Tem blitz?", pending: true, createdAt: "2026-12-11T00:02:00.000Z" },
          ],
        },
      ];
      localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
      // Fila antiga, sem messageId, com o mesmo texto duas vezes.
      localStorage.setItem(
        "bino-chat-pendentes-v2:conta-a",
        JSON.stringify([
          { conversationId: "chat-1", text: "Tem blitz?" },
          { conversationId: "chat-1", text: "Tem blitz?" },
        ]),
      );
      openChat();
      await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(2));
      await waitFor(() => {
        expect(
          JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
        ).toEqual([]);
      });
    });

    it("sair com a permissão do microfone pendente não grava fora de vista", async () => {
      const trackStop = vi.fn();
      let releasePermission: (value: unknown) => void = () => {};
      const getUserMedia = vi.fn().mockImplementation(
        () => new Promise((resolve) => { releasePermission = resolve; }),
      );
      setupAudio(getUserMedia);
      openChat();
      fireEvent.click(screen.getByTestId("bino-chat-mic"));
      // Fecha o chat antes de a permissão voltar.
      fireEvent.click(screen.getByRole("button", { name: /Fechar o chat do Bino/i }));
      await act(async () => {
        releasePermission({ getTracks: () => [{ stop: trackStop }] });
      });
      expect(trackStop).toHaveBeenCalled();
      expect(FakeMediaRecorder.instances).toHaveLength(0);
      expect(callBinoAudioMock).not.toHaveBeenCalled();
    });

    it("usa o MIME do áudio gravado, não o esperado antes de gravar", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      openChat();
      const recorder = await startFakeRecording();
      recorder.mimeType = "audio/mp4";
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/mp4" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      await waitFor(() =>
        expect(callBinoAudioMock).toHaveBeenCalledWith(
          { data: "AAAA", mimeType: "audio/mp4" },
          expect.any(Array),
        ),
      );
    });
  });
});

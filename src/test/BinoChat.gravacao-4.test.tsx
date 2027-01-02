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

    it("áudio sem fala pede nova gravação, sem Tentar de novo do mesmo arquivo", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      callBinoAudioMock.mockRejectedValue(
        new BinoChatError(
          "Não ouvi fala nesse áudio. Grava de novo, falando perto do celular.",
          "audio_sem_fala",
        ),
      );
      openChat();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      expect(await screen.findByTestId("bino-chat-error")).toHaveTextContent(
        /Não ouvi fala nesse áudio/i,
      );
      // Reenviar os mesmos bytes daria o mesmo erro: sem retry.
      expect(screen.queryByTestId("bino-chat-retry")).not.toBeInTheDocument();
      expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
    });

    it("erro definitivo de configuração do áudio não oferece Tentar de novo", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      callBinoAudioMock.mockRejectedValue(
        new BinoChatError(
          "Não consegui ouvir seu áudio por um problema meu aqui. Tenta digitar a pergunta.",
          "audio_configuracao",
        ),
      );
      openChat();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      expect(await screen.findByTestId("bino-chat-error")).toHaveTextContent(
        /problema meu aqui/i,
      );
      // Repetir não resolve chave/modelo errado e só queimaria o
      // limite do dia: nenhum botão de retry.
      expect(screen.queryByTestId("bino-chat-retry")).not.toBeInTheDocument();
      expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
    });

    it("áudio com erro definitivo sai da fila e não trava a pergunta seguinte", async () => {
      const seeded = [
        {
          id: "chat-1",
          title: "Áudio",
          createdAt: "2026-12-11T00:00:00.000Z",
          updatedAt: "2026-12-11T00:02:00.000Z",
          messages: [
            { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
            { id: "m1", role: "user", text: "[Áudio]", pending: true, audioUrl: "data:audio/webm;base64,AAAA", audioDurationSeconds: 5, createdAt: "2026-12-11T00:01:00.000Z" },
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
        new BinoChatError(
          "Não consegui ouvir seu áudio por um problema meu aqui. Tenta digitar a pergunta.",
          "audio_configuracao",
        ),
      );
      callBinoChatMock.mockResolvedValue("Pedágio só depois de Porto Alegre.");
      openChat();
      fireEvent.click(screen.getAllByText("Áudio")[0]);
      expect(
        await screen.findByText("Pedágio só depois de Porto Alegre."),
      ).toBeInTheDocument();
      expect(screen.getByTestId("bino-chat-error")).toHaveTextContent(
        /problema meu aqui/i,
      );
      await waitFor(() => {
        expect(
          JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
        ).toEqual([]);
        expect(screen.queryByText(/^(Aguardando envio|Aguardando sinal)$/)).not.toBeInTheDocument();
      });
    });

    it("áudio guardado durante o envio da fila é enviado sem esperar outro envio", async () => {
      const seeded = [
        {
          id: "chat-1",
          title: "Áudio",
          createdAt: "2026-12-11T00:00:00.000Z",
          updatedAt: "2026-12-11T00:02:00.000Z",
          messages: [
            { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
            { id: "m1", role: "user", text: "[Áudio]", pending: true, audioUrl: "data:audio/webm;base64,AAAA", audioDurationSeconds: 5, createdAt: "2026-12-11T00:01:00.000Z" },
            { id: "m2", role: "user", text: "[Áudio]", pending: true, audioUrl: "data:audio/webm;base64,BBBB", audioDurationSeconds: 6, createdAt: "2026-12-11T00:02:00.000Z" },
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
      let releaseFirst: (value: { reply: string; transcript: string }) => void = () => {};
      callBinoAudioMock
        .mockImplementationOnce(
          () => new Promise((resolve) => { releaseFirst = resolve; }),
        )
        .mockResolvedValueOnce({ reply: "Só depois.", transcript: "E pedágio?" });
      openChat();
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
      // Segundo áudio entra na fila no meio do envio e o evento de
      // reconexão bate na trava do flush em andamento.
      const queue = JSON.parse(
        localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
      ) as unknown[];
      queue.push({
        conversationId: "chat-1",
        text: "[Áudio]",
        audio: { data: "BBBB", mimeType: "audio/webm" },
        messageId: "m2",
      });
      localStorage.setItem("bino-chat-pendentes-v2:conta-a", JSON.stringify(queue));
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      act(() => {
        releaseFirst({ reply: "Tem sim.", transcript: "Tem blitz?" });
      });
      // Sem esperar outro envio: o segundo áudio sai na mesma drenagem.
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(2));
      fireEvent.click((await screen.findAllByText("Tem blitz?"))[0]);
      expect(await screen.findByText("E pedágio?")).toBeInTheDocument();
      expect(await screen.findByText("Só depois.")).toBeInTheDocument();
      await waitFor(() => {
        expect(
          JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
        ).toEqual([]);
        expect(screen.queryByText(/^(Aguardando envio|Aguardando sinal)$/)).not.toBeInTheDocument();
      });
    });

    it("dois áudios guardados sem sinal: cada transcrição entra na sua bolha", async () => {
      const seeded = [
        {
          id: "chat-1",
          title: "Áudio",
          createdAt: "2026-12-11T00:00:00.000Z",
          updatedAt: "2026-12-11T00:02:00.000Z",
          messages: [
            { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
            { id: "m1", role: "user", text: "[Áudio]", pending: true, audioUrl: "data:audio/webm;base64,AAAA", audioDurationSeconds: 5, createdAt: "2026-12-11T00:01:00.000Z" },
            { id: "m2", role: "user", text: "[Áudio]", pending: true, audioUrl: "data:audio/webm;base64,BBBB", audioDurationSeconds: 6, createdAt: "2026-12-11T00:02:00.000Z" },
          ],
        },
      ];
      localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
      localStorage.setItem(
        "bino-chat-pendentes-v2:conta-a",
        JSON.stringify([
          { conversationId: "chat-1", text: "[Áudio]", audio: { data: "AAAA", mimeType: "audio/webm" }, messageId: "m1" },
          { conversationId: "chat-1", text: "[Áudio]", audio: { data: "BBBB", mimeType: "audio/webm" }, messageId: "m2" },
        ]),
      );
      callBinoAudioMock
        .mockResolvedValueOnce({ reply: "Tem sim.", transcript: "Tem blitz?" })
        .mockResolvedValueOnce({ reply: "Só depois.", transcript: "E pedágio?" });
      openChat();
      fireEvent.click(screen.getAllByText("Áudio")[0]);
      expect(await screen.findAllByText("Tem blitz?")).toHaveLength(1);
      expect(await screen.findByText("E pedágio?")).toBeInTheDocument();
      expect(await screen.findByText("Tem sim.")).toBeInTheDocument();
      expect(await screen.findByText("Só depois.")).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.queryByText(/^(Aguardando envio|Aguardando sinal)$/)).not.toBeInTheDocument();
      });
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
      // O segundo áudio recebe o contexto do primeiro.
      expect(callBinoAudioMock.mock.calls[1][1]).toEqual(
        expect.arrayContaining([
          { role: "user", text: "Tem blitz?" },
          { role: "bino", text: "Tem sim." },
        ]),
      );
    });

    it("áudio sem sinal e sem espaço para guardar: avisa e deixa tentar de novo", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key.includes("pendentes-v2")) throw new Error("QuotaExceededError");
        return original.call(this, key, value);
      };
      try {
        openChat();
        const recorder = await startFakeRecording();
        act(() => {
          recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
        });
        fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
        expect(await screen.findByTestId("bino-chat-error")).toHaveTextContent(
          /Sem espaço neste celular/i,
        );
        expect(screen.getByTestId("bino-chat-retry")).toBeInTheDocument();
        expect(callBinoAudioMock).not.toHaveBeenCalled();
      } finally {
        Storage.prototype.setItem = original;
      }
    });
  });
});

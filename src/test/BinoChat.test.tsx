// Testes do chat do Bino — chat do Bino (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import {
  authMock,
  callBinoChatMock,
  callBinoAudioMock,
  callBinoVoiceMock,
} from "./binoChatTestSetup";
import { BinoChat } from "@/components/BinoChat";
import {
  BINO_GREETING_FIRST,
  BINO_PENDING_NOTICE,
} from "@/lib/binoChat";
import {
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

describe("chat do Bino", () => {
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

  it("mostra o botão do Bino e abre o chat com a saudação da primeira vez", () => {
    render(<BinoChat />);

    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    expect(screen.getByRole("dialog", { name: /Chat do Bino/i })).toBeInTheDocument();
    expect(
      screen.getByText(/Opa, e aí\? Sou o Bino, seu copiloto aqui no Space-Truck/i),
    ).toBeInTheDocument();
    // A saudação usa "suas contas", nunca "dinheiro" solto.
    expect(screen.getAllByText(/suas contas/i)).toHaveLength(1);
  });

  it("caixa expandida segue o mesmo padrão da caixinha do gesto", () => {
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    const composer = screen.getByTestId("bino-chat-composer");
    expect(composer.className).toContain("border-border/60");
    expect(composer.className).toContain("bg-card");
    expect(composer.className).toContain("shadow-2xl");
    const input = screen.getByTestId("bino-chat-input");
    expect(input.className).toContain("bg-muted/70");
    const attach = screen.getByTestId("bino-chat-attach");
    const mic = screen.getByTestId("bino-chat-mic");
    const send = screen.getByTestId("bino-chat-send");
    // Ordem igual à miniatura: anexar, campo, microfone, enviar.
    expect(attach.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(input.compareDocumentPosition(mic) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mic.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(send.className).toContain("h-12 w-12");
    expect(send.className).toContain("bg-lime-400");
    fireEvent.change(input, { target: { value: "Oi" } });
    expect(send.className).toContain("bino-send-ready");
  });

  it("envia a pergunta e mostra a resposta do Bino", async () => {
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    // A pergunta não pode ser igual ao rótulo de uma sugestão ("Esse
    // frete vale a pena?"): quando o sorteio mostra esse chip, ele vira
    // um terceiro elemento com o mesmo texto e o teste falha às vezes.
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Esse frete vale a pena mesmo?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    // A pergunta aparece só no balão: o cabeçalho é o nome do Bino,
    // nunca o título da conversa (defeito do print de Daniel).
    expect(await screen.findAllByText("Esse frete vale a pena mesmo?")).toHaveLength(1);
    expect(screen.getByText("Bino")).toBeInTheDocument();
    // O Bino lembra da conversa: a saudação vai junto como histórico.
    expect(callBinoChatMock).toHaveBeenCalledWith(
      "Esse frete vale a pena mesmo?",
      [{ role: "bino", text: BINO_GREETING_FIRST }],
      expect.any(AbortSignal),
    );
    expect(
      await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
    ).toBeInTheDocument();
  });

  it("sem sinal, guarda a pergunta e avisa que será enviada sozinha", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Tem blitz na BR-101?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    // A pergunta aparece no título do chat e no balão da mensagem.
    expect(await screen.findAllByText("Tem blitz na BR-101?")).toHaveLength(1);
    expect(callBinoChatMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("bino-chat-pending-notice")).toHaveTextContent(
      `${BINO_PENDING_NOTICE} (1 guardada)`,
    );
    expect(screen.getByText("Aguardando sinal")).toBeInTheDocument();
    await waitFor(() => {
      const pending = JSON.parse(
        localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
      ) as Array<{ conversationId: string; text: string }>;
      expect(pending.map((item) => item.text)).toEqual(["Tem blitz na BR-101?"]);
    });
  });

  it("cancelar envio na fila tira a pergunta da bolha e da fila", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Tem blitz na BR-101?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    const cancel = await screen.findByTestId("bino-chat-cancel-queued");
    fireEvent.click(cancel);
    await waitFor(() => {
      expect(screen.queryByText("Tem blitz na BR-101?")).not.toBeInTheDocument();
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]"),
      ).toEqual([]);
    });
    expect(callBinoChatMock).not.toHaveBeenCalled();
  });

  it("erro de item legado sem bolha aparece no rodapé e o X descarta", async () => {
    const seeded = [{
      id: "chat-1", title: "Tem blitz na BR-101?",
      createdAt: "2026-12-11T00:00:00.000Z", updatedAt: "2026-12-11T00:01:00.000Z",
      messages: [{ id: "m0", role: "bino", text: "Opa, e aí?", createdAt: "2026-12-11T00:00:00.000Z" }],
    }];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem("bino-chat-pendentes-v2:conta-a",
      JSON.stringify([{ conversationId: "chat-1", text: "Tem blitz na BR-101?" }]));
    callBinoChatMock.mockRejectedValue(new Error("falha terminal"));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Tem blitz na BR-101?"));
    const error = await screen.findByTestId("bino-chat-error");
    expect(error).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Fechar erro/i }));
    await waitFor(() => {
      expect(screen.queryByTestId("bino-chat-error")).not.toBeInTheDocument();
      // Fechar o erro também tira a pergunta legada da fila guardada.
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]"),
      ).toEqual([]);
    });
  });

  it("menu da conversa fecha ao tocar fora", () => {
    const seeded = [{
      id: "chat-1", title: "Tem blitz na BR-101?",
      createdAt: "2026-12-11T00:00:00.000Z", updatedAt: "2026-12-11T00:01:00.000Z",
      messages: [{ id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:00:00.000Z" }],
    }];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByRole("button", { name: /Opções da conversa/i }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-chat-menu-backdrop"));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("bolha de áudio tem player próprio com transcrição e duração", () => {
    const seeded = [{
      id: "chat-1", title: "Áudio",
      createdAt: "2026-12-11T00:00:00.000Z", updatedAt: "2026-12-11T00:01:00.000Z",
      messages: [{
        id: "m1", role: "user", text: "Lança 300 de diesel",
        audioUrl: "data:audio/webm;base64,AAAA", audioDurationSeconds: 6,
        createdAt: "2026-12-11T00:00:00.000Z",
      }],
    }];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Áudio"));
    expect(screen.getByRole("button", { name: /Ouvir o áudio/i })).toBeInTheDocument();
    expect(screen.getByText(/Áudio • 0:06/)).toBeInTheDocument();
    expect(screen.getByText("Lança 300 de diesel")).toBeInTheDocument();
    expect(screen.getByTestId("bino-chat-audio")).not.toHaveAttribute("controls");
    const audio = screen.getByTestId("bino-chat-audio") as HTMLAudioElement;
    Object.defineProperty(audio, "duration", { value: 9, configurable: true });
    fireEvent.loadedMetadata(audio);
    expect(screen.getByText(/Áudio • 0:09/)).toBeInTheDocument();
    const play = vi.fn().mockResolvedValue(undefined);
    const pause = vi.fn();
    audio.play = play; audio.pause = pause;
    fireEvent.click(screen.getByRole("button", { name: /Ouvir o áudio/i }));
    expect(play).toHaveBeenCalled();
    Object.defineProperty(audio, "paused", { value: false, configurable: true });
    fireEvent.play(audio);
    fireEvent.click(screen.getByRole("button", { name: /Pausar o áudio/i }));
    expect(pause).toHaveBeenCalled();
    fireEvent.pause(audio);
    fireEvent.ended(audio);
  });

  it("nova conversa reaproveita a vazia de saudação em vez de duplicar", () => {
    const seeded = [{
      id: "chat-1", title: "Opa, e aí?",
      createdAt: "2026-12-11T00:00:00.000Z", updatedAt: "2026-12-11T00:01:00.000Z",
      messages: [
        { id: "m2", role: "bino", text: "Opa, e aí? De volta na estrada?", createdAt: "2026-12-11T00:00:30.000Z" },
      ],
    }];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByRole("button", { name: /Nova conversa/i }));
    const saved = JSON.parse(localStorage.getItem("bino-chats:v1:conta-a") ?? "[]") as unknown[];
    expect(saved).toHaveLength(1);
  });

  it("quando a IA falha, mostra frase simples e nunca o erro técnico", async () => {
    callBinoChatMock.mockRejectedValue(
      new Error("Edge Function returned a non-2xx status code"),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi, Bino" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByTestId("bino-chat-error")).toHaveTextContent(
      /Não consegui te responder agora/i,
    );
    expect(screen.queryByText(/non-2xx/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-chat-discard-failed"));
    await waitFor(() => {
      expect(screen.queryByTestId("bino-chat-error")).not.toBeInTheDocument();
    });
  });

  it("sem login, não chama a função e pede login", () => {
    authMock.user = null;
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    expect(screen.getByText("Entre na sua conta pra falar comigo.")).toBeInTheDocument();
    expect(callBinoChatMock).not.toHaveBeenCalled();
  });

  it("mostra as conversas recentes, pesquisa e abre uma antiga", () => {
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
      {
        id: "chat-2",
        title: "Quanto sobra desse frete?",
        createdAt: "2026-12-11T00:02:00.000Z",
        updatedAt: "2026-12-11T00:03:00.000Z",
        messages: [
          { id: "m3", role: "user", text: "Quanto sobra desse frete?", createdAt: "2026-12-11T00:02:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    expect(screen.getByTestId("bino-chat-list")).toBeInTheDocument();
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();
    // Título da conversa e última mensagem têm o mesmo texto.
    expect(screen.getAllByText("Quanto sobra desse frete?")).toHaveLength(2);

    fireEvent.change(screen.getByTestId("bino-chat-search"), {
      target: { value: "blitz" },
    });
    expect(screen.queryByText("Quanto sobra desse frete?")).not.toBeInTheDocument();
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();

    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    expect(screen.getByText("Tem sim, no km 120.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Voltar para as conversas/i })).toBeInTheDocument();
  });
});

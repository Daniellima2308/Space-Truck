import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BinoAudioBubble,
  BinoChat,
  BinoReplyActions,
} from "@/components/BinoChat";
import { AppContext, type AppContextType } from "@/context/app-context";
import {
  BINO_GREETING_FIRST,
  BINO_PENDING_NOTICE,
  BinoChatError,
} from "@/lib/binoChat";

const authMock = vi.hoisted(() => ({
  user: { id: "conta-a" } as { id: string } | null,
}));

const callBinoChatMock = vi.hoisted(() => vi.fn());
const callBinoChatWithProposalMock = vi.hoisted(() => vi.fn());
const callBinoAudioMock = vi.hoisted(() => vi.fn());
const callBinoVoiceMock = vi.hoisted(() => vi.fn());
const callBinoImageMock = vi.hoisted(() => vi.fn());
const compressBinoImageMock = vi.hoisted(() => vi.fn());
const confirmBinoProposalMock = vi.hoisted(() => vi.fn());
const undoBinoRecordMock = vi.hoisted(() => vi.fn());
const confirmBinoSkillMock = vi.hoisted(() => vi.fn());
const undoBinoSkillMock = vi.hoisted(() => vi.fn());
const confirmBinoBatchMock = vi.hoisted(() => vi.fn());
const undoBinoBatchMock = vi.hoisted(() => vi.fn());
const cancelBinoProposalMock = vi.hoisted(() =>
  vi.fn(async () => undefined),
);
const reprocessFuelingsMock = vi.hoisted(() =>
  vi.fn(async () => undefined),
);

vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({ user: authMock.user }),
}));

vi.mock("@/context/mutations/helpers", () => ({
  reprocessFuelingsForTrip: reprocessFuelingsMock,
}));

vi.mock("@/lib/binoChat", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/binoChat")>();
  // Sem proposta por padrão: delega para o mock de texto que os
  // testes já controlam. Os testes do cartão sobrescrevem.
  callBinoChatWithProposalMock.mockImplementation(
    async (text: string, history: unknown, signal?: AbortSignal) => ({
      reply: signal
        ? await callBinoChatMock(text, history, signal)
        : await callBinoChatMock(text, history),
    }),
  );
  return {
    ...actual,
    callBinoChat: callBinoChatMock,
    callBinoChatWithProposal: callBinoChatWithProposalMock,
    callBinoAudio: callBinoAudioMock,
    callBinoVoice: callBinoVoiceMock,
    callBinoImage: callBinoImageMock,
    compressBinoImage: compressBinoImageMock,
    confirmBinoProposal: confirmBinoProposalMock,
    undoBinoRecord: undoBinoRecordMock,
    confirmBinoSkill: confirmBinoSkillMock,
    undoBinoSkill: undoBinoSkillMock,
    confirmBinoBatch: confirmBinoBatchMock,
    undoBinoBatch: undoBinoBatchMock,
    cancelBinoProposal: cancelBinoProposalMock,
  };
});

vi.mock("@/lib/icons", () => ({
  FontAwesomeIcon: ({ className }: { className?: string }) => (
    <span aria-hidden="true" className={className} data-testid="bino-icon" />
  ),
  iconAlertTriangle: {},
  iconArrowLeft: {},
  iconCamera: {},
  iconChevronLeft: {},
  iconChevronRight: {},
  iconChevronDown: {},
  iconCheck: {},
  iconChevronUp: {},
  iconCircleCheck: {},
  iconCopyOutline: {},
  iconFuel: {},
  iconHistory: {},
  iconImage: {},
  iconLoader2: {},
  iconLock: {},
  iconMessageCircle: {},
  iconPlay: {}, iconPause: {}, iconMic: {},
  iconMoreVertical: {},
  iconPencil: {},
  iconPlus: {},
  iconReceipt: {},
  iconRefreshCw: {},
  iconRoute: {},
  iconSearch: {},
  iconSend: {},
  iconSettings: {},
  iconThumbsDown: {},
  iconThumbsDownOutline: {},
  iconThumbsUp: {},
  iconThumbsUpOutline: {},
  iconTrash2: {},
  iconTruck: {},
  iconVolume2: {},
  iconWallet: {},
  iconX: {},
}));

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

  it("a pesquisa não some com a lista: mostra quantas achou e limpa a busca", () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:00:00.000Z" },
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

    // A pesquisa é visivelmente uma pesquisa: campo "Buscar conversa".
    expect(screen.getByPlaceholderText("Buscar conversa")).toBeInTheDocument();

    // Uma frase que não existe igualzinha, com palavras de conversas
    // diferentes, não acha nada — e a tela explica e deixa voltar.
    fireEvent.change(screen.getByTestId("bino-chat-search"), {
      target: { value: "blitz frete" },
    });
    expect(screen.getByText("Nenhuma conversa com esse texto.")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Ver todas as conversas"));
    // Título e prévia da conversa têm o mesmo texto.
    expect(screen.getAllByText("Tem blitz na BR-101?")).toHaveLength(2);
    expect(screen.getAllByText("Quanto sobra desse frete?")).toHaveLength(2);

    // Busca por palavra acha e mostra quantas, e o botão limpar volta tudo.
    fireEvent.change(screen.getByTestId("bino-chat-search"), {
      target: { value: "blitz" },
    });
    expect(screen.getByText("1 conversa encontrada.")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-chat-search-clear"));
    expect(screen.getAllByText("Tem blitz na BR-101?")).toHaveLength(2);
    expect(screen.getAllByText("Quanto sobra desse frete?")).toHaveLength(2);
  });

  it("desenha o markdown da resposta do Bino em vez de mostrar os asteriscos", () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Onde lança o diesel?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m1", role: "user", text: "Onde lança o diesel?", createdAt: "2026-12-11T00:00:00.000Z" },
          { id: "m2", role: "bino", text: "Vai em **Operação** e abre o detalhe da viagem.", createdAt: "2026-12-11T00:01:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Onde lança o diesel?"));

    expect(document.body.textContent).not.toContain("**");
    const bold = screen.getByText("Operação");
    expect(bold.tagName).toBe("STRONG");
    expect(screen.getByText(/abre o detalhe da viagem/)).toBeInTheDocument();
  });

  it("exclui uma conversa da lista com confirmação", () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:00:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    fireEvent.click(
      screen.getByRole("button", { name: /Opções da conversa Tem blitz na BR-101\?/i }),
    );
    fireEvent.click(
      screen.getByRole("menuitem", { name: /Excluir conversa Tem blitz na BR-101\?/i }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Confirmar exclusão da conversa/i }),
    );

    expect(screen.queryByText("Tem blitz na BR-101?")).not.toBeInTheDocument();
    expect(screen.getByText(/Nenhuma conversa ainda/i)).toBeInTheDocument();
  });

  it("configurações mostram a IA offline preparada e apagam todas as conversas", () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:00:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByRole("button", { name: /Configurações do Bino/i }));

    expect(screen.getByRole("heading", { name: "IA offline" })).toBeInTheDocument();
    expect(screen.getByText(/Qwen3.5-2B/i)).toBeInTheDocument();
    expect(screen.getByText(/0,62 GB/i)).toBeInTheDocument();

    // A memória lista o que está guardado neste celular.
    expect(
      screen.getByRole("heading", { name: "O que eu guardo de ti" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Ainda não tenho memória no servidor/i)).toBeInTheDocument();
    expect(screen.getByTestId("bino-memory-item")).toHaveTextContent("Tem blitz na BR-101?");
    expect(screen.getByTestId("bino-memory-item")).toHaveTextContent("1 mensagem");

    fireEvent.click(screen.getByTestId("bino-chat-clear"));
    fireEvent.click(screen.getByTestId("bino-chat-clear-confirm"));

    expect(screen.getByTestId("bino-memory-empty")).toBeInTheDocument();
    expect(localStorage.getItem("bino-chats:v1:conta-a")).toBeNull();
  });
});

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

  it("renomeia uma conversa pela lista", () => {
    seedOneChat();
    openList();
    fireEvent.click(
      screen.getByRole("button", { name: /Opções da conversa Tem blitz na BR-101\?/i }),
    );
    fireEvent.click(
      screen.getByRole("menuitem", { name: /Renomear conversa Tem blitz na BR-101\?/i }),
    );
    fireEvent.change(screen.getByTestId("bino-chat-rename-input"), {
      target: { value: "Blitz na 101" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Salvar novo nome/i }));
    expect(screen.getByText("Blitz na 101")).toBeInTheDocument();
    expect(screen.queryByText("Tem blitz na BR-101?")).not.toBeInTheDocument();
  });

  it("cancelar a exclusão mantém a conversa na lista", () => {
    seedOneChat();
    openList();
    fireEvent.click(
      screen.getByRole("button", { name: /Opções da conversa Tem blitz na BR-101\?/i }),
    );
    fireEvent.click(
      screen.getByRole("menuitem", { name: /Excluir conversa Tem blitz na BR-101\?/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Cancelar exclusão/i }));
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();
  });

  it("exclui a conversa que estava aberta e volta para a lista", () => {
    seedOneChat();
    openList();
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    expect(screen.getByText("Tem sim, no km 120.")).toBeInTheDocument();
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
    expect(screen.getByText(/Nenhuma conversa ainda/i)).toBeInTheDocument();
  });

  it("configurações voltam para a lista e cancelar apagar mantém tudo", () => {
    seedOneChat();
    openList();
    fireEvent.click(screen.getByRole("button", { name: /Configurações do Bino/i }));
    fireEvent.click(screen.getByRole("button", { name: /Voltar para as conversas/i }));
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Configurações do Bino/i }));
    fireEvent.click(screen.getByTestId("bino-chat-clear"));
    fireEvent.click(screen.getByRole("button", { name: /Cancelar/i }));
    fireEvent.click(screen.getByRole("button", { name: /Voltar para as conversas/i }));
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();
  });

  it("na conversa, o botão de configurações abre as configurações", () => {
    seedOneChat();
    openList();
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    fireEvent.click(screen.getByRole("button", { name: /Configurações do Bino/i }));
    expect(screen.getByRole("heading", { name: "IA offline" })).toBeInTheDocument();
  });

  it("Enter envia a pergunta e Escape fecha o chat", async () => {
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    const input = screen.getByTestId("bino-chat-input");
    fireEvent.change(input, { target: { value: "Esse frete vale a pena?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("Pode deixar, vou te ajudar com esse frete.")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog", { name: /Chat do Bino/i }), {
      key: "Escape",
    });
    expect(screen.getByRole("button", { name: /Abrir o chat do Bino/i })).toBeInTheDocument();
  });

  it("rola até a última mensagem quando o chat abre", () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(window.HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });
    try {
      render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "end" });
    } finally {
      delete (window.HTMLElement.prototype as unknown as Record<string, unknown>)
        .scrollIntoView;
    }
  });

  it("falha de rede ao enviar guarda a pergunta na fila offline", async () => {
    callBinoChatMock.mockRejectedValue(new Error("sem sinal"));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Tem blitz na BR-101?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(await screen.findByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
    expect(screen.getByTestId("bino-chat-pending-notice")).toHaveTextContent(/guardada/i);
    await waitFor(() => {
      const pending = JSON.parse(
        localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
      ) as Array<{ conversationId: string; text: string }>;
      expect(pending.map((item) => item.text)).toEqual(["Tem blitz na BR-101?"]);
    });
  });

  it("sinal volta durante o envio: pergunta enfileirada depois drena na hora", async () => {
    let rejectFirst: (error: Error) => void = () => {};
    callBinoChatMock
      .mockImplementationOnce(
        () => new Promise((_, reject) => { rejectFirst = reject; }),
      )
      .mockResolvedValueOnce("Tem sim, no km 120.");
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Tem blitz na BR-101?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(1));
    // O sinal volta enquanto o envio está pendente: o evento drena a
    // fila ainda vazia e não volta mais.
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    // Só depois a falha de rede chega e a pergunta entra na fila.
    await act(async () => {
      rejectFirst(new BinoChatError(BINO_PENDING_NOTICE));
    });
    // Sem esperar outro envio/reconexão: ela sai na hora e responde.
    expect(await screen.findByText("Tem sim, no km 120.")).toBeInTheDocument();
    expect(callBinoChatMock).toHaveBeenCalledTimes(2);
    // A pergunta não vai duplicada: fora do histórico da drenagem.
    expect(callBinoChatMock.mock.calls[1][1]).not.toEqual(
      expect.arrayContaining([{ role: "user", text: "Tem blitz na BR-101?" }]),
    );
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
      expect(screen.queryByText(/^(Aguardando envio|Aguardando sinal)$/)).not.toBeInTheDocument();
    });
  });

  it("falha de rede sem reconexão não reenvia na hora (cota em dobro)", async () => {
    callBinoChatMock.mockRejectedValue(new BinoChatError(BINO_PENDING_NOTICE));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Tem blitz na BR-101?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(await screen.findByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
    // Navegador disse online o tempo todo: pode ser resposta
    // perdida — fica na fila, sem segunda chamada imediata.
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(1));
    const pending = JSON.parse(
      localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
    ) as Array<{ text: string }>;
    expect(pending.map((item) => item.text)).toEqual(["Tem blitz na BR-101?"]);
  });

  it("fila que falhou temporariamente: pergunta nova entra atrás, em ordem", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", pending: true, createdAt: "2026-12-11T00:01:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([{ conversationId: "chat-1", text: "Tem blitz na BR-101?", messageId: "m1" }]),
    );
    // Drenagem ao abrir falha temporariamente e a fila fica.
    callBinoChatMock
      .mockRejectedValueOnce(new BinoChatError(BINO_PENDING_NOTICE))
      .mockResolvedValueOnce("Tem sim, no km 120.")
      .mockResolvedValueOnce("Pedágio só depois de Porto Alegre.");
    openList();
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "E pedágio?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    // Não fura a fila: entra atrás e a drenagem sai em ordem —
    // primeiro a guardada, depois a nova, sem travar a conversa.
    expect(
      await screen.findByText("Pedágio só depois de Porto Alegre."),
    ).toBeInTheDocument();
    expect(callBinoChatMock.mock.calls.map((call) => call[0])).toEqual([
      "Tem blitz na BR-101?",
      "Tem blitz na BR-101?",
      "E pedágio?",
    ]);
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
    });
  });

  it("durante a drenagem da fila, pergunta nova não fura a ordem", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", pending: true, createdAt: "2026-12-11T00:01:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([{ conversationId: "chat-1", text: "Tem blitz na BR-101?", messageId: "m1" }]),
    );
    let releaseFlush: (value: string) => void = () => {};
    callBinoChatMock
      .mockImplementationOnce(
        () => new Promise((resolve) => { releaseFlush = resolve; }),
      )
      .mockResolvedValueOnce("Pedágio só depois de Porto Alegre.");
    openList();
    // A drenagem começou ao abrir com sinal.
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    // A drenagem conta como envio: o botão de enviar fica travado e
    // a pergunta nova não sai na frente da guardada.
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "E pedágio?" },
    });
    expect(screen.getByTestId("bino-chat-send")).toBeDisabled();
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(callBinoChatMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      releaseFlush("Tem sim, no km 120.");
    });
    expect(await screen.findByText("Tem sim, no km 120.")).toBeInTheDocument();
    // Depois da drenagem, enviar volta a funcionar — com o histórico
    // já incluindo a pergunta guardada e a resposta dela.
    await waitFor(() =>
      expect(screen.getByTestId("bino-chat-send")).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(
      await screen.findByText("Pedágio só depois de Porto Alegre."),
    ).toBeInTheDocument();
    expect(callBinoChatMock.mock.calls[1][0]).toBe("E pedágio?");
    expect(callBinoChatMock.mock.calls[1][1]).toEqual(
      expect.arrayContaining([
        { role: "user", text: "Tem blitz na BR-101?" },
        { role: "bino", text: "Tem sim, no km 120." },
      ]),
    );
  });

  it("ao abrir com sinal, envia as perguntas guardadas e limpa a fila", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", pending: true, createdAt: "2026-12-11T00:01:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([{ conversationId: "chat-1", text: "Tem blitz na BR-101?" }]),
    );
    callBinoChatMock.mockResolvedValue("Tem sim, no km 120.");
    openList();
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    expect(await screen.findByText("Tem sim, no km 120.")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText(/^(Aguardando envio|Aguardando sinal)$/)).not.toBeInTheDocument();
      expect(screen.queryByTestId("bino-chat-pending-notice")).not.toBeInTheDocument();
    });
    expect(
      JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
    ).toEqual([]);
  });

  it("quando o sinal volta com o chat aberto, envia as perguntas guardadas", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", pending: true, createdAt: "2026-12-11T00:01:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([{ conversationId: "chat-1", text: "Tem blitz na BR-101?" }]),
    );
    callBinoChatMock.mockResolvedValue("Tem sim, no km 120.");
    openList();
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    expect(callBinoChatMock).not.toHaveBeenCalled();
    expect(screen.getByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(await screen.findByText("Tem sim, no km 120.")).toBeInTheDocument();
  });

  it("envia duas perguntas guardadas da mesma conversa, uma de cada vez", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", pending: true, createdAt: "2026-12-11T00:01:00.000Z" },
          { id: "m2", role: "user", text: "E pedágio?", pending: true, createdAt: "2026-12-11T00:02:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([
        { conversationId: "chat-1", text: "Tem blitz na BR-101?" },
        { conversationId: "chat-1", text: "E pedágio?" },
      ]),
    );
    callBinoChatMock
      .mockResolvedValueOnce("Tem sim, no km 120.")
      .mockResolvedValueOnce("Pedágio só depois de Porto Alegre.");
    openList();
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    expect(await screen.findByText("Tem sim, no km 120.")).toBeInTheDocument();
    expect(await screen.findByText("Pedágio só depois de Porto Alegre.")).toBeInTheDocument();
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
    });
  });

  it("pergunta guardada de conversa apagada é descartada sem chamar a IA", async () => {
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([{ conversationId: "chat-fantasma", text: "Oi?" }]),
    );
    openList();
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
    });
    expect(callBinoChatMock).not.toHaveBeenCalled();
  });

  it("se o envio da fila falha, mostra erro simples e mantém a fila", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", pending: true, createdAt: "2026-12-11T00:01:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([{ conversationId: "chat-1", text: "Tem blitz na BR-101?" }]),
    );
    callBinoChatMock.mockRejectedValue(
      new Error("Edge Function returned a non-2xx status code"),
    );
    openList();
    // O erro só aparece na tela da conversa, não na lista.
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    expect(await screen.findByTestId("bino-chat-error")).toHaveTextContent(
      /Não consegui te responder agora/i,
    );
    expect(
      JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
    ).toHaveLength(1);
  });

  it("trocar de conta recarrega as conversas daquela conta", () => {
    seedOneChat();
    localStorage.setItem(
      "bino-chats:v1:conta-b",
      JSON.stringify([
        {
          id: "chat-b",
          title: "Frete para SP",
          createdAt: "2026-12-11T00:00:00.000Z",
          updatedAt: "2026-12-11T00:01:00.000Z",
          messages: [
            { id: "m1", role: "user", text: "Frete para SP", createdAt: "2026-12-11T00:00:00.000Z" },
          ],
        },
      ]),
    );
    const { rerender } = render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();
    authMock.user = { id: "conta-b" };
    rerender(<BinoChat />);
    // Título da conversa e prévia da última mensagem têm o mesmo texto.
    expect(screen.getAllByText("Frete para SP")).toHaveLength(2);
    expect(screen.queryByText("Tem blitz na BR-101?")).not.toBeInTheDocument();
  });

  it("mostra Pensando… enquanto espera e Digitando… quando a resposta chega", async () => {
    let resolveReply: (value: string) => void = () => {};
    callBinoChatMock.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveReply = resolve;
        }),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(screen.getByText("Pensando…")).toBeInTheDocument();
    // O campo não trava enquanto o Bino responde: dá para ir digitando.
    expect(screen.getByTestId("bino-chat-input")).not.toBeDisabled();

    act(() => {
      resolveReply("Pode deixar, vou te ajudar com esse frete.");
    });
    expect(await screen.findByText("Digitando…")).toBeInTheDocument();
    expect(
      await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
    ).toBeInTheDocument();
  });

  it("quando a resposta demora, avisa que está tentando por outro caminho", async () => {
    let resolveReply: (value: string) => void = () => {};
    callBinoChatMock.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveReply = resolve;
        }),
    );
    vi.useFakeTimers();
    try {
      render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      fireEvent.change(screen.getByTestId("bino-chat-input"), {
        target: { value: "Oi" },
      });
      fireEvent.click(screen.getByTestId("bino-chat-send"));
      expect(screen.getByText("Pensando…")).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(6000);
      });
      expect(screen.getByText(/tentando por outro caminho/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
    act(() => {
      resolveReply("Pode deixar, vou te ajudar com esse frete.");
    });
    expect(
      await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
    ).toBeInTheDocument();
  });

  it("erro mostra Tentar de novo e reenvia sem duplicar a pergunta", async () => {
    callBinoChatMock
      .mockRejectedValueOnce(new Error("503"))
      .mockResolvedValue("Pode deixar, vou te ajudar com esse frete.");
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByTestId("bino-chat-error")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-chat-retry"));
    expect(
      await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
    ).toBeInTheDocument();
    // A pergunta "Oi" aparece uma vez nas mensagens (o título da conversa
    // também usa "Oi", mas isso não é duplicar a pergunta).
    expect(
      within(screen.getByTestId("bino-chat-messages")).getAllByText("Oi"),
    ).toHaveLength(1);
  });

  it("sem sinal mostra o aviso offline dentro do chat", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    expect(screen.getByTestId("bino-chat-offline")).toHaveTextContent(/Sem sinal/);
  });

  it("mostra 3 sugestões sorteadas e o botão Mais troca elas", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      const suggestions = screen.getByTestId("bino-chat-suggestions");
      expect(suggestions.querySelectorAll("button")).toHaveLength(4);
      expect(screen.getByText("Quanto sobra do frete?")).toBeInTheDocument();
      // O sorteio é aleatório, não sequencial: com o aleatório fixo, o
      // "Mais" volta aos primeiros da lista — o que importa é que nenhuma
      // das 3 anteriores se repete.
      fireEvent.click(screen.getByTestId("bino-chat-more-suggestions"));
      expect(screen.queryByText("Quanto sobra do frete?")).not.toBeInTheDocument();
      expect(screen.getByText("Esse frete vale a pena?")).toBeInTheDocument();
    } finally {
      random.mockRestore();
    }
  });

  it("sugestões somem depois da primeira mensagem e só um Bino anima", async () => {
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    expect(screen.getByTestId("bino-chat-suggestions")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Opa eai" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(await screen.findByText("Pode deixar, vou te ajudar com esse frete.")).toBeInTheDocument();
    expect(screen.queryByTestId("bino-chat-suggestions")).not.toBeInTheDocument();
    // Cabeçalho identifica o Bino, não a primeira mensagem.
    expect(screen.getByText("Bino")).toBeInTheDocument();
    expect(screen.getAllByText("Opa eai")).toHaveLength(1);
    // Um Bino só na tela: o do cabeçalho, palco de todas as trocas.
    const dialog = screen.getByRole("dialog", { name: /Chat do Bino/i });
    expect(dialog.querySelectorAll("[data-bino-situation]")).toHaveLength(1);
  });

  it("tocar numa sugestão manda a pergunta dela para o Bino", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      fireEvent.click(screen.getByText("Quanto sobra do frete?"));
      expect(callBinoChatMock).toHaveBeenCalledWith(
        "Quanto sobra desse frete depois de diesel e pedágio?",
        expect.any(Array),
        expect.any(AbortSignal),
      );
      expect(
        await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
      ).toBeInTheDocument();
    } finally {
      random.mockRestore();
    }
  });

  it("sem suporte a áudio, o microfone explica em vez de travar", async () => {
    localStorage.removeItem("space-truck:bino-media-legal-v12");
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByTestId("bino-chat-mic"));
    expect(await screen.findByText("Antes de mandar foto ou áudio pro Bino")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Entendi, continuar" }));
    expect(await screen.findByText(/não grava áudio/i)).toBeInTheDocument();
  });

  it("mensagem de áudio mostra o player e a transcrição do que foi falado", () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Áudio",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "[Áudio]",
            audioUrl: "data:audio/webm;base64,AAAA",
            audioDurationSeconds: 12,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Áudio"));
    expect(screen.getByTestId("bino-chat-audio")).toBeInTheDocument();
    expect(screen.queryByText(/ainda não transcreve áudio/i)).not.toBeInTheDocument();
  });

  it("Tentar de novo falha de novo e mantém o erro simples", async () => {
    callBinoChatMock.mockRejectedValue(new Error("503"));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByTestId("bino-chat-error")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-chat-retry"));
    await waitFor(() => {
      expect(callBinoChatMock).toHaveBeenCalledTimes(2);
    });
    // O erro continua na tela, simples, sem detalhe técnico.
    expect(screen.getByTestId("bino-chat-error")).toBeInTheDocument();
    expect(screen.queryByText(/503/)).not.toBeInTheDocument();
  });

  it("Tentar de novo sem sinal guarda a pergunta na fila de verdade", async () => {
    callBinoChatMock
      .mockRejectedValueOnce(new Error("503"))
      .mockRejectedValueOnce(new Error("sem sinal"));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByTestId("bino-chat-error")).toBeInTheDocument();
    // Sem sinal de verdade: com sinal, a pergunta enfileirada drenaria
    // na hora em vez de ficar guardada.
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fireEvent.click(screen.getByTestId("bino-chat-retry"));
    // O aviso de entrega automática só aparece porque a pergunta foi
    // enfileirada de verdade — e a mensagem fica marcada como pendente.
    // Antes, o aviso aparecia sem enfileirar nada e a pergunta se perdia.
    expect(await screen.findByTestId("bino-chat-pending-notice")).toHaveTextContent(
      /Sem sinal/,
    );
    expect(screen.getByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
    expect(screen.queryByTestId("bino-chat-retry")).not.toBeInTheDocument();
    await waitFor(() => {
      const pending = JSON.parse(
        localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
      ) as Array<{ conversationId: string; text: string }>;
      expect(pending.map((item) => item.text)).toEqual(["Oi"]);
    });
  });

  it("trocar de conversa limpa o Tentar de novo: o erro não segue para a outra conversa", async () => {
    callBinoChatMock.mockRejectedValue(new Error("503"));
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:00:00.000Z" },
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
    fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(await screen.findByTestId("bino-chat-retry")).toBeInTheDocument();

    // Volta para a lista e abre a outra conversa: o erro e o retry eram
    // da conversa anterior e não podem aparecer aqui.
    fireEvent.click(screen.getByRole("button", { name: /Voltar para as conversas/i }));
    fireEvent.click(screen.getAllByText("Quanto sobra desse frete?")[0]);
    expect(screen.queryByTestId("bino-chat-retry")).not.toBeInTheDocument();
    expect(screen.queryByTestId("bino-chat-error")).not.toBeInTheDocument();

    // Um erro de microfone aqui não ressuscita o retry da conversa
    // anterior — e o título é de gravação, não de resposta.
    fireEvent.click(screen.getByTestId("bino-chat-mic"));
    expect(await screen.findByText("Não consegui gravar o áudio")).toBeInTheDocument();
    expect(screen.queryByTestId("bino-chat-retry")).not.toBeInTheDocument();
    expect(callBinoChatMock).toHaveBeenCalledTimes(1);
  });

  it("sem espaço no celular, o áudio é descartado, o texto fica salvo e o Bino avisa", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Áudio",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "[Áudio]",
            audioUrl: "data:audio/webm;base64,AAAA",
            audioDurationSeconds: 12,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Áudio"));
    expect(screen.getByTestId("bino-chat-audio")).toBeInTheDocument();

    // A partir daqui, o celular não aceita mais nada com áudio em base64.
    const originalSetItem = Storage.prototype.setItem;
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation((key: string, value: string) => {
        if (value.includes("data:audio")) throw new Error("QuotaExceededError");
        return originalSetItem.call(localStorage, key, value);
      });
    try {
      fireEvent.change(screen.getByTestId("bino-chat-input"), {
        target: { value: "Oi" },
      });
      fireEvent.click(screen.getByTestId("bino-chat-send"));
      expect(
        await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
      ).toBeInTheDocument();
      // O Bino avisou que o áudio não coube — e o aviso some ao fechar.
      expect(screen.getByTestId("bino-chat-audio-dropped")).toHaveTextContent(
        /não coube no celular/i,
      );
      fireEvent.click(screen.getByRole("button", { name: /Entendi, fechar aviso/i }));
      expect(screen.queryByTestId("bino-chat-audio-dropped")).not.toBeInTheDocument();
      // O texto ficou salvo, sem o áudio.
      const saved = JSON.parse(
        localStorage.getItem("bino-chats:v1:conta-a") ?? "[]",
      ) as Array<{ messages: Array<{ text: string; audioUrl?: string }> }>;
      expect(saved).toHaveLength(1);
      expect(saved[0].messages.map((message) => message.text)).toContain("Oi");
      expect(
        saved[0].messages.some((message) => message.audioUrl?.startsWith("data:")),
      ).toBe(false);
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it("sem espaço nem para o texto, avisa que nada foi salvo — sem falar que o texto ficou", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Áudio",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "[Áudio]",
            audioUrl: "data:audio/webm;base64,AAAA",
            audioDurationSeconds: 12,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Áudio"));

    // A partir daqui, o celular não aceita nada — nem o texto sem áudio.
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });
    try {
      fireEvent.change(screen.getByTestId("bino-chat-input"), {
        target: { value: "Oi" },
      });
      fireEvent.click(screen.getByTestId("bino-chat-send"));
      expect(
        await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
      ).toBeInTheDocument();
      // O aviso é honesto: nada foi salvo — e não aparece o aviso de
      // áudio descartado, que diria que o texto continua salvo.
      expect(screen.getByTestId("bino-chat-storage-full")).toHaveTextContent(
        /Não consegui salvar a conversa neste celular/i,
      );
      expect(screen.queryByTestId("bino-chat-audio-dropped")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Entendi, fechar aviso/i }));
      expect(screen.queryByTestId("bino-chat-storage-full")).not.toBeInTheDocument();
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it("apagar o erro inline limpa a mensagem sem reenviar", async () => {
    callBinoChatMock.mockRejectedValue(new Error("503"));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByTestId("bino-chat-error")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-chat-discard-failed"));
    expect(screen.queryByTestId("bino-chat-error")).not.toBeInTheDocument();
    expect(callBinoChatMock).toHaveBeenCalledTimes(1);
  });

  it("o botão Limpar busca do contador volta para a lista", () => {
    seedOneChat();
    openList();
    fireEvent.change(screen.getByTestId("bino-chat-search"), {
      target: { value: "blitz" },
    });
    expect(screen.getByText("1 conversa encontrada.")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Limpar busca"));
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();
    expect(screen.queryByText("1 conversa encontrada.")).not.toBeInTheDocument();
  });

  describe("gravação de áudio", () => {
    class FakeMediaRecorder {
      static instances: FakeMediaRecorder[] = [];
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;
      state = "inactive";
      mimeType = "";
      constructor(public stream: MediaStream) {
        FakeMediaRecorder.instances.push(this);
      }
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.onstop?.();
      }
    }

    class FakeFileReader {
      result: string | ArrayBuffer | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      readAsDataURL() {
        this.result = "data:audio/webm;base64,AAAA";
        this.onload?.();
      }
    }

    const originalMediaRecorder = window.MediaRecorder;
    const originalFileReader = window.FileReader;
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;

    const setupAudio = (
      getUserMedia: ReturnType<typeof vi.fn>,
      options: { audioContextState?: string; analyserValue?: number } = {},
    ) => {
      FakeMediaRecorder.instances = [];
      Object.defineProperty(window, "MediaRecorder", {
        configurable: true,
        value: FakeMediaRecorder,
      });
      Object.defineProperty(window, "FileReader", {
        configurable: true,
        value: FakeFileReader,
      });
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: { getUserMedia },
      });
      const audioContexts: Array<{
        state: string;
        onstatechange: (() => void) | null;
        resume: ReturnType<typeof vi.fn>;
      }> = [];
      class FakeAudioContext {
        state = options.audioContextState ?? "running";
        onstatechange: (() => void) | null = null;
        resume = vi.fn(() => Promise.resolve());
        constructor() {
          audioContexts.push(this);
        }
        createMediaStreamSource() { return { connect: vi.fn() }; }
        createAnalyser() {
          return {
            fftSize: 0, frequencyBinCount: 128,
            getByteTimeDomainData: (data: Uint8Array) =>
              data.fill(options.analyserValue ?? 200),
          };
        }
        close() { return Promise.resolve(); }
      }
      Object.defineProperty(window, "AudioContext", {
        configurable: true, value: FakeAudioContext,
      });
      return { audioContexts };
    };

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

    const openChat = () => {
      render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    };

    const startFakeRecording = async () => {
      fireEvent.click(screen.getByTestId("bino-chat-mic"));
      await screen.findByTestId("bino-chat-recording");
      // A gravação bruta vai ao Gemini antes de qualquer limpeza:
      // a tela avisa para não falar dado sensível no áudio.
      expect(
        screen.getByText("Evite falar dados pessoais, o seu áudio vai pro Google transcrever."),
      ).toBeInTheDocument();
      return FakeMediaRecorder.instances[0];
    };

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

    const swipeSideToComposer = () => {
      const btn = screen.getByTestId("bino-chat-button");
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
      fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
    };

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
      vi.useFakeTimers();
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
        expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
      } finally {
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

    // MouseEvent com pointerId: jsdom não tem PointerEvent com
    // clientX, e sem pointerId o filtro de dedo não é exercitado.
    const pointerEvent = (type: string, clientX: number, pointerId = 11, clientY = 600) => {
      const event = new MouseEvent(type, { bubbles: true, clientX, clientY });
      Object.defineProperty(event, "pointerId", { value: pointerId });
      return event;
    };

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

    it("áudio sem fala na fila sai e não trava a pergunta seguinte", async () => {
      const seeded = [
        {
          id: "chat-1",
          title: "Áudio",
          createdAt: "2026-12-11T00:00:00.000Z",
          updatedAt: "2026-12-11T00:02:00.000Z",
          messages: [
            { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
            { id: "m1", role: "user", text: "[Áudio]", pending: true, audioUrl: "data:audio/webm;base64,AAAA", createdAt: "2026-12-11T00:01:00.000Z" },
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
        new BinoChatError("Não ouvi fala nesse áudio.", "audio_sem_fala"),
      );
      callBinoChatMock.mockResolvedValue("Pedágio só depois de Porto Alegre.");
      openChat();
      fireEvent.click(screen.getAllByText("Áudio")[0]);
      expect(
        await screen.findByText("Pedágio só depois de Porto Alegre."),
      ).toBeInTheDocument();
      await waitFor(() => {
        expect(
          JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
        ).toEqual([]);
      });
    });

    it("se a remoção da fila não gravar, a drenagem para em vez de reenviar", async () => {
      const seeded = [
        {
          id: "chat-1",
          title: "Áudio",
          createdAt: "2026-12-11T00:00:00.000Z",
          updatedAt: "2026-12-11T00:01:00.000Z",
          messages: [
            { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
            { id: "m1", role: "user", text: "[Áudio]", pending: true, audioUrl: "data:audio/webm;base64,AAAA", createdAt: "2026-12-11T00:01:00.000Z" },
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
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key.includes("pendentes-v2")) throw new Error("QuotaExceededError");
        return original.call(this, key, value);
      };
      try {
        openChat();
        await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
        // Dá tempo de um loop reenviar, se existisse.
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 50));
        });
        expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      } finally {
        Storage.prototype.setItem = original;
      }
    });

    it("áudio novo entra atrás do Tentar de novo antigo de texto, sem apagá-lo", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      callBinoChatMock.mockRejectedValue(new Error("caiu"));
      callBinoAudioMock.mockRejectedValue(
        new BinoChatError("Não ouvi fala nesse áudio.", "audio_sem_fala"),
      );
      openChat();
      fireEvent.change(screen.getByTestId("bino-chat-input"), {
        target: { value: "Tem blitz?" },
      });
      fireEvent.click(screen.getByTestId("bino-chat-send"));
      expect(await screen.findByTestId("bino-chat-retry")).toBeInTheDocument();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      // Retry por mensagem: o áudio espera atrás do texto e o
      // botão antigo continua — nada é apagado pelo envio novo.
      expect(await screen.findByTestId("bino-chat-retry")).toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
    });

    it("stop sem escolher enviar não manda a gravação", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      openChat();
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
        // Trilhas terminaram sozinhas: o navegador emite stop sem o
        // usuário apertar "Parar e enviar".
        recorder.stop();
      });
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-audio")).not.toBeInTheDocument();
      // Os controles de gravação somem e o botão de gravar volta.
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      expect(screen.getByTestId("bino-chat-mic")).toBeInTheDocument();
    });

    it("trocar de conta durante a leitura do áudio não envia na conta nova", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      // Leitura do arquivo controlada pelo teste: o "Parar e enviar"
      // acontece, mas o base64 só fica pronto depois da troca.
      class DeferredFileReader {
        static instance: DeferredFileReader | null = null;
        result: string | ArrayBuffer | null = null;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        onabort: (() => void) | null = null;
        readAsDataURL() {
          DeferredFileReader.instance = this;
        }
      }
      Object.defineProperty(window, "FileReader", {
        configurable: true,
        value: DeferredFileReader,
      });
      const { rerender } = render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      expect(DeferredFileReader.instance).not.toBeNull();
      // Outra conta entra antes de a leitura terminar.
      authMock.user = { id: "conta-b" };
      rerender(<BinoChat />);
      act(() => {
        const reader = DeferredFileReader.instance;
        if (reader) {
          reader.result = "data:audio/webm;base64,AAAA";
          reader.onload?.();
        }
      });
      // O áudio de quem gravou não vai ao Gemini com a sessão (e a
      // cota) de quem entrou depois, nem vira bolha na conta nova.
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-audio")).not.toBeInTheDocument();
    });

    it("trocar de conta durante a gravação cancela gravador, timer e microfone", async () => {
      const trackStop = vi.fn();
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: trackStop }],
      });
      setupAudio(getUserMedia);
      const clearIntervalSpy = vi.spyOn(window, "clearInterval");
      const { rerender } = render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      expect(recorder.state).toBe("recording");
      // Outra conta entra no meio da gravação: voltar para a lista
      // não pode deixar o microfone capturando invisível.
      authMock.user = { id: "conta-b" };
      rerender(<BinoChat />);
      expect(recorder.state).toBe("inactive");
      expect(trackStop).toHaveBeenCalled();
      expect(clearIntervalSpy).toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-audio")).not.toBeInTheDocument();
    });

    it("trocar de conta com permissão pendente não começa a gravar depois", async () => {
      const trackStop = vi.fn();
      let resolveStream: ((stream: unknown) => void) | null = null;
      const getUserMedia = vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveStream = resolve;
          }),
      );
      setupAudio(getUserMedia);
      const { rerender } = render(<BinoChat />);
      fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
      fireEvent.click(screen.getByTestId("bino-chat-mic"));
      // A permissão ainda não voltou quando a conta troca.
      authMock.user = { id: "conta-b" };
      rerender(<BinoChat />);
      await act(async () => {
        resolveStream?.({ getTracks: () => [{ stop: trackStop }] });
      });
      // Pedido invalidado: solta o microfone e não grava fora de vista.
      expect(FakeMediaRecorder.instances).toHaveLength(0);
      expect(trackStop).toHaveBeenCalled();
      expect(screen.queryByTestId("bino-chat-recording")).not.toBeInTheDocument();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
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

    // Leitura do arquivo controlada pelo teste: o "Parar e enviar"
    // acontece, mas o base64 só fica pronto quando o teste libera.
    class DeferredFileReader {
      static instance: DeferredFileReader | null = null;
      result: string | ArrayBuffer | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      readAsDataURL() {
        DeferredFileReader.instance = this;
      }
      release() {
        this.result = "data:audio/webm;base64,AAAA";
        this.onload?.();
      }
    }

    const setupDeferredReader = () => {
      DeferredFileReader.instance = null;
      Object.defineProperty(window, "FileReader", {
        configurable: true,
        value: DeferredFileReader,
      });
    };

    const seedChatForAudio = () => {
      localStorage.setItem(
        "bino-chats:v1:conta-a",
        JSON.stringify([
          {
            id: "chat-1",
            title: "Tem blitz na BR-101?",
            createdAt: "2026-12-11T00:00:00.000Z",
            updatedAt: "2026-12-11T00:01:00.000Z",
            messages: [
              { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
              { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:01:00.000Z" },
            ],
          },
        ]),
      );
    };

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

    const recordAndStop = async (index: number) => {
      fireEvent.click(screen.getByTestId("bino-chat-mic"));
      await screen.findByTestId("bino-chat-recording");
      const recorder = FakeMediaRecorder.instances[index];
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
    };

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

    it("fila legada sem messageId drena e falha dela ganha o próprio Tentar de novo", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      seedChatForAudio();
      // Entrada de versão antiga: sem messageId, só texto.
      localStorage.setItem(
        "bino-chat-pendentes-v2:conta-a",
        JSON.stringify([{ conversationId: "chat-1", text: "Pergunta legada" }]),
      );
      callBinoChatMock.mockRejectedValueOnce(
        new BinoChatError("Você já falou bastante comigo hoje. Amanhã a gente continua.", "limite_diario"),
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
      // A legada sai primeiro (não fica presa atrás do retry novo) e
      // a falha dela aparece separada: o aviso principal continua o
      // de falta de espaço, que é o do botão "Tentar de novo".
      await waitFor(() =>
        expect(callBinoChatMock).toHaveBeenCalledWith(
          "Pergunta legada",
          expect.any(Array),
        ),
      );
      // Retry por mensagem: os dois avisos e os dois botões
      // coexistem, o da legada (mais antiga) primeiro.
      await waitFor(() =>
        expect(screen.getAllByTestId("bino-chat-retry")).toHaveLength(2),
      );
      const errors = screen.getAllByTestId("bino-chat-error");
      expect(errors.some((el) => /já falou bastante comigo hoje/i.test(el.textContent ?? ""))).toBe(true);
      expect(errors.some((el) => /Sem espaço neste celular/i.test(el.textContent ?? ""))).toBe(true);
      expect(callBinoAudioMock).not.toHaveBeenCalled();
    });

    it("reconexão não drena o áudio de trás enquanto o retry da frente espera", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      let failA: (error: Error) => void = () => {};
      callBinoAudioMock
        .mockImplementationOnce(
          () => new Promise((_, reject) => { failA = reject; }),
        )
        .mockResolvedValueOnce({ reply: "Resposta A.", transcript: "Pergunta A" })
        .mockResolvedValueOnce({ reply: "Resposta B.", transcript: "Pergunta B" });
      openChat();
      await recordAndStop(0);
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
      await recordAndStop(1);
      expect(await screen.findByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
      await act(async () => {
        failA(
          new BinoChatError(
            "Não consegui ouvir seu áudio agora. Tenta de novo em alguns minutos.",
            "audio_indisponivel",
          ),
        );
      });
      expect(await screen.findByTestId("bino-chat-retry")).toBeInTheDocument();
      // Reconexão posterior também não pode furar A.
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByTestId("bino-chat-retry"));
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(3));
      expect(callBinoAudioMock.mock.calls[2][1]).toEqual(
        expect.arrayContaining([
          { role: "user", text: "Pergunta A" },
          { role: "bino", text: "Resposta A." },
        ]),
      );
      expect(await screen.findByText("Resposta B.")).toBeInTheDocument();
    });

    it("falha recuperável numa conversa não bloqueia a fila de outra", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      localStorage.setItem(
        "bino-chats:v1:conta-a",
        JSON.stringify([
          {
            id: "chat-1",
            title: "Conversa A",
            createdAt: "2026-12-11T00:00:00.000Z",
            updatedAt: "2026-12-11T00:01:00.000Z",
            messages: [
              { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
            ],
          },
          {
            id: "chat-2",
            title: "Conversa B",
            createdAt: "2026-12-11T00:00:00.000Z",
            updatedAt: "2026-12-11T00:02:00.000Z",
            messages: [
              { id: "n0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
              { id: "n1", role: "user", text: "Pergunta da outra conversa", pending: true, createdAt: "2026-12-11T00:02:00.000Z" },
            ],
          },
        ]),
      );
      let failA: (error: Error) => void = () => {};
      callBinoAudioMock.mockImplementationOnce(
        () => new Promise((_, reject) => { failA = reject; }),
      );
      openChat();
      fireEvent.click(screen.getByText("Conversa A"));
      await recordAndStop(0);
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
      localStorage.setItem(
        "bino-chat-pendentes-v2:conta-a",
        JSON.stringify([
          { conversationId: "chat-2", text: "Pergunta da outra conversa", messageId: "n1" },
        ]),
      );
      await act(async () => {
        failA(
          new BinoChatError(
            "Não consegui ouvir seu áudio agora. Tenta de novo em alguns minutos.",
            "audio_indisponivel",
          ),
        );
      });
      await waitFor(() =>
        expect(callBinoChatMock).toHaveBeenCalledWith(
          "Pergunta da outra conversa",
          expect.any(Array),
        ),
      );
      expect(screen.getByTestId("bino-chat-retry")).toBeInTheDocument();
    });

    it("retry que falha por rede preserva a posição original antes do áudio de trás", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      let failA: (error: Error) => void = () => {};
      callBinoAudioMock
        .mockImplementationOnce(
          () => new Promise((_, reject) => { failA = reject; }),
        )
        .mockRejectedValueOnce(new BinoChatError(BINO_PENDING_NOTICE));
      openChat();
      await recordAndStop(0);
      await waitFor(() => expect(callBinoAudioMock).toHaveBeenCalledTimes(1));
      await recordAndStop(1);
      expect(await screen.findByText(/^(Aguardando envio|Aguardando sinal)$/)).toBeInTheDocument();
      await act(async () => {
        failA(
          new BinoChatError(
            "Não consegui ouvir seu áudio agora. Tenta de novo em alguns minutos.",
            "audio_indisponivel",
          ),
        );
      });
      fireEvent.click(await screen.findByTestId("bino-chat-retry"));
      await waitFor(() => {
        const queued = JSON.parse(
          localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
        ) as Array<{ messageId?: string }>;
        expect(queued).toHaveLength(2);
      });
      const chats = JSON.parse(
        localStorage.getItem("bino-chats:v1:conta-a") ?? "[]",
      ) as Array<{ messages: Array<{ id: string; pending?: boolean }> }>;
      const pendingIds = chats[0].messages
        .filter((message) => message.pending)
        .map((message) => message.id);
      const queued = JSON.parse(
        localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
      ) as Array<{ messageId?: string }>;
      expect(queued.map((item) => item.messageId)).toEqual(pendingIds);
    });

    it("apagar conversa revoga o endereço blob do player grande", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      seedChatForAudio();
      URL.createObjectURL = vi.fn(() => "blob:audio-grande");
      URL.revokeObjectURL = vi.fn();
      openChat();
      fireEvent.click(screen.getAllByText("Tem blitz na BR-101?")[0]);
      const recorder = await startFakeRecording();
      act(() => {
        recorder.ondataavailable?.({
          data: new Blob(["x".repeat(100_001)], { type: "audio/webm" }),
        });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      expect(await screen.findByTestId("bino-chat-audio")).toBeInTheDocument();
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
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:audio-grande");
    });

    it("áudio da frente que falha por rede volta para a fila antes do de trás", async () => {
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
      await act(async () => {
        failA(new BinoChatError(BINO_PENDING_NOTICE));
      });
      // Ordem na fila: A (que estava em andamento) antes de B.
      await waitFor(() => {
        const pending = JSON.parse(
          localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
        ) as Array<{ messageId?: string }>;
        expect(pending).toHaveLength(2);
      });
      const chats = JSON.parse(
        localStorage.getItem("bino-chats:v1:conta-a") ?? "[]",
      ) as Array<{ messages: Array<{ id: string; pending?: boolean }> }>;
      const pendingIds = chats[0].messages
        .filter((message) => message.pending)
        .map((message) => message.id);
      const queued = JSON.parse(
        localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
      ) as Array<{ messageId?: string }>;
      expect(queued.map((item) => item.messageId)).toEqual(pendingIds);
      expect(callBinoAudioMock).toHaveBeenCalledTimes(1);
    });

    it("gravação e transcrição são anunciadas para tecnologia assistiva", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      openChat();
      const recorder = await startFakeRecording();
      expect(
        screen.getByText(/Gravando áudio\. Ao atingir 1 minuto/i),
      ).toHaveAttribute("aria-live", "polite");
      act(() => {
        recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
      });
      fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
      const transcript = await screen.findByText("Pergunta em áudio", {
        selector: "span",
      });
      expect(transcript).toHaveAttribute("aria-live", "polite");
      expect(
        screen.queryByText(/Áudio vai ao Google para transcrever/i),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(/Fica guardado neste celular/i),
      ).not.toBeInTheDocument();
    });

    it("duas gravações sem espaço na fila ficam as duas com Tentar de novo", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      openChat();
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
        await recordAndStop(1);
        await waitFor(() =>
          expect(screen.getAllByTestId("bino-chat-retry")).toHaveLength(2),
        );
        // A segunda espera a primeira: ordem preservada.
        expect(screen.getAllByTestId("bino-chat-retry")[1]).toBeDisabled();
      } finally {
        setItemSpy.mockRestore();
      }
    });

    it("limite diário não enfileira para reenvio automático", async () => {
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: vi.fn() }],
      });
      setupAudio(getUserMedia);
      callBinoChatMock.mockRejectedValue(
        new BinoChatError(
          "Você já falou bastante comigo hoje. Amanhã a gente continua.",
          "limite_diario",
        ),
      );
      openChat();
      fireEvent.change(screen.getByTestId("bino-chat-input"), {
        target: { value: "Tem blitz?" },
      });
      fireEvent.click(screen.getByTestId("bino-chat-send"));
      expect(await screen.findByTestId("bino-chat-error")).toHaveTextContent(
        /já falou bastante comigo hoje/i,
      );
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]") as unknown[],
      ).toEqual([]);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      expect(callBinoChatMock).toHaveBeenCalledTimes(1);
    });

  });

  it("deslizar pra cima abre as opções rápidas da tela", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 540 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 520 }));
    expect(screen.getByRole("region", { name: /Opções rápidas/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Resumo geral/i })).toBeTruthy();
  });

  it("deslizar pro lado abre a caixa de digitar ou gravar", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
    expect(screen.getByPlaceholderText(/^Fala ou digita…$/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Gravar áudio/i })).toBeTruthy();
  });

  const swipeSideToComposer = () => {
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
    return btn;
  };

  it("caixa de digitar envia de verdade ao confirmar", async () => {
    render(<BinoChat />);
    swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), { target: { value: "Quanto sobrou?" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalled());
  });

  it("enviar pela caixinha NÃO abre a tela cheia: responde na conversa compacta", async () => {
    render(<BinoChat />);
    swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), { target: { value: "Opa" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    // Miniatura junto ao medalhão, com a mensagem e a resposta.
    const mini = await screen.findByTestId("bino-mini");
    expect(mini.className).toContain("bino-mini-in");
    expect(within(mini).getByText("Opa")).toBeTruthy();
    expect(await within(mini).findByText(/Pode deixar, vou te ajudar/i)).toBeTruthy();
    // A tela cheia do clique não abriu, e a caixinha continua pra seguir.
    expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
    expect(screen.getByPlaceholderText(/^Fala ou digita…$/i)).toBeTruthy();
  });

  it("conversa compacta continua ali e tocar na resposta expande pro chat cheio", async () => {
    render(<BinoChat />);
    swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), { target: { value: "Opa" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    const mini = await screen.findByTestId("bino-mini");
    await within(mini).findByText(/Pode deixar, vou te ajudar/i);
    // Segunda mensagem na mesma conversa compacta, sem tela cheia.
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), { target: { value: "E o pedágio?" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
    // Tocar na resposta abre a conversa inteira, com o histórico.
    await waitFor(() =>
      expect(
        within(screen.getByTestId("bino-mini")).getAllByRole("button", {
          name: /Abrir a conversa inteira/i,
        }),
      ).toHaveLength(2),
    );
    const replies = within(screen.getByTestId("bino-mini")).getAllByRole("button", { name: /Abrir a conversa inteira/i });
    fireEvent.click(replies[replies.length - 1]);
    expect(await screen.findByRole("dialog", { name: /Chat do Bino/i })).toBeTruthy();
    expect(screen.getAllByText("E o pedágio?").length).toBeGreaterThan(0);
  });

  it("enviar de novo enquanto o Bino responde não perde nenhuma pergunta", async () => {
    let release: (value: string) => void = () => {};
    callBinoChatMock.mockImplementationOnce(
      () => new Promise<string>((resolve) => { release = resolve; }),
    );
    render(<BinoChat />);
    swipeSideToComposer();
    const send = (text: string) => {
      fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), { target: { value: text } });
      fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    };
    send("Primeira?");
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(1));
    send("Segunda?");
    send("Terceira?");
    release("Resposta um.");
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(3));
    expect(callBinoChatMock.mock.calls.map((call) => call[0])).toEqual([
      "Primeira?",
      "Segunda?",
      "Terceira?",
    ]);
  });

  it("expandir leva o rascunho da miniatura pro chat cheio", async () => {
    render(<BinoChat />);
    swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), { target: { value: "Opa" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    const mini = await screen.findByTestId("bino-mini");
    await within(mini).findByText(/Pode deixar, vou te ajudar/i);
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), { target: { value: "rascunho importante" } });
    fireEvent.click(within(mini).getByRole("button", { name: /^Abrir conversa$/i }));
    expect(await screen.findByRole("dialog", { name: /Chat do Bino/i })).toBeTruthy();
    expect(screen.getByTestId("bino-chat-input")).toHaveValue("rascunho importante");
  });

  it("fechar a caixinha só esconde: deslizar de novo restaura o rascunho", () => {
    render(<BinoChat />);
    const btn = swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), {
      target: { value: "rascunho que não some" },
    });
    // Toque fora acidental fecha sem descartar.
    fireEvent.click(screen.getByTestId("bino-dismiss"));
    expect(screen.queryByPlaceholderText(/^Fala ou digita…$/i)).toBeNull();
    swipeSideToComposer();
    expect(screen.getByPlaceholderText(/^Fala ou digita…$/i)).toHaveValue(
      "rascunho que não some",
    );
    // X também só esconde.
    fireEvent.click(
      screen.getByRole("button", { name: /Fechar a caixa de digitar/i }),
    );
    swipeSideToComposer();
    expect(screen.getByPlaceholderText(/^Fala ou digita…$/i)).toHaveValue(
      "rascunho que não some",
    );
    expect(btn).toBeTruthy();
  });

  it("clicar no medalhão com rascunho abre direto na conversa, sem lista", async () => {
    render(<BinoChat />);
    const btn = swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), {
      target: { value: "legenda guardada" },
    });
    fireEvent.click(screen.getByTestId("bino-dismiss"));
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent.click(btn);
    expect(
      await screen.findByRole("dialog", { name: /Chat do Bino/i }),
    ).toBeTruthy();
    expect(screen.getByTestId("bino-chat-input")).toHaveValue(
      "legenda guardada",
    );
  });

  it("rascunho do chat cheio não mistura com o texto da caixinha", async () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent.click(btn);
    fireEvent.change(await screen.findByTestId("bino-chat-input"), {
      target: { value: "rascunho da conversa antiga" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Fechar o chat do Bino/i }),
    );
    swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), {
      target: { value: "texto da caixinha" },
    });
    fireEvent.click(screen.getByTestId("bino-dismiss"));
    const medallion = screen.getByTestId("bino-chat-button");
    fireEvent(medallion, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(medallion, new MouseEvent("pointerup", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent.click(medallion);
    expect(btn).toBeTruthy();
    expect(await screen.findByTestId("bino-chat-input")).toHaveValue(
      "texto da caixinha",
    );
  });

  it("fechar a miniatura e deslizar de novo volta pra mesma conversa", async () => {
    render(<BinoChat />);
    swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), {
      target: { value: "Opa" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    const mini = await screen.findByTestId("bino-mini");
    await within(mini).findByText(/Pode deixar, vou te ajudar/i);
    fireEvent.click(screen.getByTestId("bino-dismiss"));
    expect(screen.queryByTestId("bino-mini")).toBeNull();
    swipeSideToComposer();
    const restored = await screen.findByTestId("bino-mini");
    expect(within(restored).getByText("Opa")).toBeTruthy();
    expect(
      within(restored).getByText(/Pode deixar, vou te ajudar/i),
    ).toBeTruthy();
  });

  it("medalhão acompanha o dedo no deslize e volta ao soltar", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 250, clientY: 602 }));
    const wrap = screen.getByTestId("bino-medallion-wrap");
    expect(wrap.style.transform).toContain("translate(-17.5px");
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
    expect(screen.getByTestId("bino-medallion-wrap").style.transform).toContain("translate(0px, 0px)");
  });

  it("bolinha mostra dica permanente de deslize: setinha pra cima e pro lado", () => {
    render(<BinoChat />);
    const up = screen.getByTestId("bino-hint-up");
    const side = screen.getByTestId("bino-hint-side");
    expect(up.className).toContain("bino-hint-up");
    expect(side.className).toContain("bino-hint-side-left");
    // Dica é só visual: quem usa leitor de tela ouve os gestos no botão.
    expect(screen.getByTestId("bino-chat-button")).toHaveAccessibleName(
      /deslize para cima para opções rápidas, deslize para o lado/i,
    );
  });

  it("dica de deslize sai quando o painel abre e volta na bolinha", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 540 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 520 }));
    expect(screen.queryByTestId("bino-hint-up")).toBeNull();
    expect(screen.queryByTestId("bino-hint-side")).toBeNull();
    // Aberto, a flechinha vira pra baixo: deslizar pra baixo fecha.
    const down = screen.getByTestId("bino-hint-down");
    expect(down.className).toContain("bino-hint-down");
  });

  it("cancelar o deslize: tocar fora fecha o painel de opções", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 540 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 520 }));
    expect(screen.getByRole("region", { name: /Opções rápidas/i })).toBeTruthy();
    fireEvent.click(screen.getByTestId("bino-dismiss"));
    expect(screen.queryByRole("region", { name: /Opções rápidas/i })).toBeNull();
    expect(screen.getByTestId("bino-hint-up")).toBeTruthy();
  });

  it("cancelar o deslize: deslizar pra baixo fecha a caixa de digitar", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
    expect(screen.getByPlaceholderText(/^Fala ou digita…$/i)).toBeTruthy();
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 670 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 690 }));
    expect(screen.queryByPlaceholderText(/^Fala ou digita…$/i)).toBeNull();
  });

  it("cancelar o deslize: botão fechar e repetir o gesto fecham o painel", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    const swipeUp = () => {
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 540 }));
      fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 520 }));
    };
    swipeUp();
    fireEvent.click(screen.getByRole("button", { name: /Fechar opções rápidas/i }));
    expect(screen.queryByRole("region", { name: /Opções rápidas/i })).toBeNull();
    swipeUp();
    expect(screen.getByRole("region", { name: /Opções rápidas/i })).toBeTruthy();
    swipeUp();
    expect(screen.queryByRole("region", { name: /Opções rápidas/i })).toBeNull();
  });

  it("dica durante o gesto diz fechar quando soltar vai fechar", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    const swipeUp = (release: boolean) => {
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 540 }));
      if (release) fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 520 }));
    };
    swipeUp(true);
    expect(screen.getByRole("region", { name: /Opções rápidas/i })).toBeTruthy();
    swipeUp(false);
    expect(screen.getByText(/Solta pra fechar as opções/i)).toBeTruthy();
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 520 }));
    expect(screen.queryByRole("region", { name: /Opções rápidas/i })).toBeNull();
  });

  it("cancelar o deslize: X e repetir pro lado fecham a caixa de digitar", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    const swipeSide = () => {
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
      fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
    };
    swipeSide();
    fireEvent.click(screen.getByRole("button", { name: /Fechar a caixa de digitar/i }));
    expect(screen.queryByPlaceholderText(/^Fala ou digita…$/i)).toBeNull();
    swipeSide();
    expect(screen.getByPlaceholderText(/^Fala ou digita…$/i)).toBeTruthy();
    swipeSide();
    expect(screen.queryByPlaceholderText(/^Fala ou digita…$/i)).toBeNull();
  });

  it("segurar entra em modo arrastar: arrasta, solta, salva e não abre nada", () => {
    vi.useFakeTimers();
    try {
      render(<BinoChat />);
      const btn = screen.getByTestId("bino-chat-button");
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      act(() => { vi.advanceTimersByTime(350); });
      // Feedback claro do modo arrastar, sem abrir chat nem voz.
      expect(screen.getByTestId("bino-drag-hint")).toBeTruthy();
      expect(btn.getAttribute("data-dragging")).toBe("true");
      expect(screen.queryByTestId("bino-hint-up")).toBeNull();
      expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
      fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 500, clientY: 400 }));
      fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 500, clientY: 400 }));
      fireEvent.click(btn);
      // Soltou: dica some, posição salva, clique suprimido.
      expect(screen.queryByTestId("bino-drag-hint")).toBeNull();
      expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
      const saved = JSON.parse(localStorage.getItem("bino-medallion-pos") ?? "null") as { x: number; y: number } | null;
      expect(saved).not.toBeNull();
      expect(saved?.x).toBeGreaterThan(8);
      // Dicas de deslize voltam na bolinha.
      expect(screen.getByTestId("bino-hint-up")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("segurar e soltar sem arrastar não abre o chat nem grava voz", () => {
    vi.useFakeTimers();
    try {
      render(<BinoChat />);
      const btn = screen.getByTestId("bino-chat-button");
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      act(() => { vi.advanceTimersByTime(600); });
      expect(screen.getByTestId("bino-drag-hint")).toBeTruthy();
      fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 300, clientY: 600 }));
      fireEvent.click(btn);
      expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      // Sem arrastar, nada é fixado/salvo.
      expect(localStorage.getItem("bino-medallion-pos")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("dica de arrasto fica fora do fluxo: medalhão não salta no lado esquerdo", () => {
    vi.useFakeTimers();
    try {
      render(<BinoChat />);
      const btn = screen.getByTestId("bino-chat-button");
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      act(() => { vi.advanceTimersByTime(350); });
      expect(screen.getByTestId("bino-drag-hint").className).toContain("absolute");
      fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 300, clientY: 600 }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancelar o arrasto não consome o próximo clique", () => {
    vi.useFakeTimers();
    try {
      render(<BinoChat />);
      const btn = screen.getByTestId("bino-chat-button");
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      act(() => { vi.advanceTimersByTime(350); });
      fireEvent(btn, new MouseEvent("pointercancel", { bubbles: true, clientX: 300, clientY: 600 }));
      expect(screen.queryByTestId("bino-drag-hint")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
    fireEvent.click(screen.getByTestId("bino-chat-button"));
    expect(screen.getByRole("dialog", { name: /Chat do Bino/i })).toBeTruthy();
  });

  it("setas do teclado reposicionam o medalhão e salvam", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    btn.focus();
    fireEvent.keyDown(btn, { key: "ArrowRight" });
    const saved = JSON.parse(localStorage.getItem("bino-medallion-pos") ?? "null") as { x: number; y: number } | null;
    // jsdom: medalhão nasce em 0,0; uma seta anda 16 px e salva.
    expect(saved?.x).toBe(16);
    // O jsdom não recalcula a geometria depois da primeira seta.
    vi.spyOn(btn, "getBoundingClientRect").mockReturnValue({
      x: 16, y: 8, left: 16, top: 8, right: 86, bottom: 78, width: 70, height: 70,
      toJSON: () => ({}),
    });
    fireEvent.keyDown(btn, { key: "ArrowRight" });
    const saved2 = JSON.parse(localStorage.getItem("bino-medallion-pos") ?? "null") as { x: number; y: number } | null;
    expect(saved2?.x).toBe(32);
    expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
  });

  it("abrir clicando NÃO abre o teclado sozinho; enviar fecha o teclado", async () => {
    render(<BinoChat />);
    fireEvent.click(screen.getByTestId("bino-chat-button"));
    const input = await screen.findByTestId("bino-chat-input");
    expect(document.activeElement).not.toBe(input);
    // Usuário toca pra digitar, envia: teclado fecha (blur).
    input.focus();
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "Opa" } });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalled());
    expect(document.activeElement).not.toBe(input);
  });

  it("caixinha do deslize não abre teclado sozinha; enviar fecha", async () => {
    render(<BinoChat />);
    swipeSideToComposer();
    const composer = screen.getByPlaceholderText(/^Fala ou digita…$/i);
    expect(document.activeElement).not.toBe(composer);
    composer.focus();
    fireEvent.change(composer, { target: { value: "Opa" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    await screen.findByTestId("bino-mini");
    expect(document.activeElement).not.toBe(composer);
  });

  it("opção rápida abre o chat com o pedido pronto", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 540 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 520 }));
    fireEvent.click(screen.getByRole("button", { name: /Resumo geral/i }));
    expect(screen.getByDisplayValue(/resumo geral/i)).toBeTruthy();
  });

  it("ações da resposta: copiar, gostei, refazer e mais curta", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const speak = vi.fn();
    const cancelSpeech = vi.fn();
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak,
        cancel: cancelSpeech,
        getVoices: () => [{ lang: "pt-BR", name: "Voz BR" }],
      },
    });
    class UtteranceMock {
      lang = "";
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(public text: string) {}
    }
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: UtteranceMock,
    });
    // O componente lê o construtor global, igual ao navegador.
    vi.stubGlobal("SpeechSynthesisUtterance", UtteranceMock);
    // Bip de PX do fallback: conta os osciladores que tocaram.
    const beepStarts: number[] = [];
    class FakeBeepContext {
      state = "running";
      currentTime = 0;
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      createOscillator() {
        return {
          type: "",
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: (when: number) => beepStarts.push(when),
          stop: vi.fn(),
        };
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
      }
    }
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: FakeBeepContext,
    });
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Quanto gasto de diesel?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    await screen.findByText("Pode deixar, vou te ajudar com esse frete.");

    const copies = screen.getAllByTestId("bino-action-copy");
    fireEvent.click(copies[copies.length - 1]);
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        "Pode deixar, vou te ajudar com esse frete.",
      ),
    );
    expect(await screen.findByText("Resposta copiada")).toBeInTheDocument();
    expect(copies[copies.length - 1]).toHaveAttribute("aria-label", "Copiado");

    const listens = screen.getAllByTestId("bino-action-listen");
    const listen = listens[listens.length - 1];
    fireEvent.click(listen);
    // Minha voz (Gemini) falhou no mock: aviso honesto e texto na
    // tela — voz genérica do celular nunca fala no lugar do Bino.
    expect(
      await screen.findByText(/Minha voz não carregou com esse sinal/i),
    ).toBeInTheDocument();
    expect(callBinoVoiceMock).toHaveBeenCalledWith(
      "Pode deixar, vou te ajudar com esse frete.",
      expect.any(AbortSignal),
    );
    expect(speak).not.toHaveBeenCalled();
    expect(cancelSpeech).not.toHaveBeenCalled();
    expect(beepStarts).toHaveLength(0);
    expect(listen).toHaveAttribute("aria-label", "Ouvir resposta");
    await waitFor(() =>
      expect(listen).toHaveAttribute("aria-label", "Ouvir resposta"),
    );

    const likes = screen.getAllByTestId("bino-action-like");
    fireEvent.click(likes[likes.length - 1]);
    await waitFor(() =>
      expect(likes[likes.length - 1]).toHaveAttribute("aria-pressed", "true"),
    );
    await waitFor(() => {
      const saved = localStorage.getItem("bino-chats:v1:conta-a") ?? "";
      expect(saved).toContain('"feedback":"gostei"');
    });

    callBinoChatMock.mockResolvedValueOnce("Resposta refeita, parceiro.");
    const menus = screen.getAllByTestId("bino-action-redo-menu");
    fireEvent.click(menus[menus.length - 1]);
    const redos = screen.getAllByTestId("bino-action-redo");
    fireEvent.click(redos[redos.length - 1]);
    expect(await screen.findByText("Resposta refeita, parceiro.")).toBeInTheDocument();
    expect(callBinoChatMock).toHaveBeenLastCalledWith(
      expect.stringContaining("Quanto gasto de diesel?"),
      expect.anything(),
      expect.any(AbortSignal),
    );

    callBinoChatMock.mockResolvedValueOnce("Curta.");
    const menus2 = screen.getAllByTestId("bino-action-redo-menu");
    fireEvent.click(menus2[menus2.length - 1]);
    const shorters = screen.getAllByTestId("bino-action-shorter");
    fireEvent.click(shorters[shorters.length - 1]);
    expect(await screen.findByText("Curta.")).toBeInTheDocument();
    expect(callBinoChatMock).toHaveBeenLastCalledWith(
      expect.stringContaining("bem mais curto"),
      expect.anything(),
      expect.any(AbortSignal),
    );
  });

  it("Parar cancela a espera e a pergunta fica com Tentar de novo", async () => {
    callBinoChatMock.mockImplementation(
      (_text: string, _history: unknown, signal?: AbortSignal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () =>
            reject(
              new BinoChatError(
                "Parei por aqui. Sua pergunta está guardada, é só tentar de novo quando quiser.",
                "cancelado",
              ),
            ),
          );
        }),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Pergunta demorada" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    fireEvent.click(await screen.findByTestId("bino-action-stop"));
    expect(await screen.findByTestId("bino-chat-retry")).toBeInTheDocument();
    expect(screen.getAllByText("Pergunta demorada").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("bino-action-stop")).not.toBeInTheDocument();
  });

  it("não gostei marca e desmarca; copiar falhando avisa sem travar", async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("sem permissão")) },
    });
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "E esse pedágio?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    await screen.findByText("Pode deixar, vou te ajudar com esse frete.");

    const dislikes = screen.getAllByTestId("bino-action-dislike");
    const dislike = dislikes[dislikes.length - 1];
    fireEvent.click(dislike);
    await waitFor(() => expect(dislike).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(dislike);
    await waitFor(() => expect(dislike).toHaveAttribute("aria-pressed", "false"));

    const copies = screen.getAllByTestId("bino-action-copy");
    fireEvent.click(copies[copies.length - 1]);
    expect(await screen.findByText(/Não consegui copiar agora/i)).toBeInTheDocument();
  });

  it("menu da conversa: setas navegam e Escape fecha só o menu", () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:00:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /Opções da conversa Tem blitz na BR-101\?/i }),
    );
    const menu = screen.getByRole("menu", { name: /Opções da conversa/i });
    expect(document.activeElement).toBe(menu);
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(
      screen.getByRole("menuitem", { name: /Renomear conversa/i }),
    );
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" });
    expect(document.activeElement).toBe(
      screen.getByRole("menuitem", { name: /Excluir conversa/i }),
    );
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowUp" });
    expect(document.activeElement).toBe(
      screen.getByRole("menuitem", { name: /Renomear conversa/i }),
    );
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: /Opções da conversa/i })).toBeNull();
    // O chat continua aberto: Escape local não fecha a janela inteira.
    expect(screen.getByRole("dialog", { name: /Chat do Bino/i })).toBeInTheDocument();
  });

  it("movimento reduzido ligado no sistema troca o vídeo pelo pôster", () => {
    let listener: ((event: { matches: boolean }) => void) | undefined;
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: (_: string, cb: typeof listener) => {
        listener = cb;
      },
      removeEventListener: () => undefined,
    })) as typeof window.matchMedia;
    try {
      const { container } = render(<BinoChat />);
      expect(container.querySelectorAll("video")).toHaveLength(2);
      act(() => listener?.({ matches: true }));
      expect(container.querySelectorAll("video")).toHaveLength(0);
      expect(container.querySelector("img")?.getAttribute("src")).toBe(
        "/branding/bino/animacoes/00_poster_bino.webp",
      );
    } finally {
      window.matchMedia = original;
    }
  });
});

describe("cartão de lançamento do Bino", () => {
  const proposal = {
    kind: "despesa" as const,
    idempotencyKey: "22222222-2222-4222-8222-222222222222",
    tripId: "11111111-1111-4111-8111-111111111111",
    tripLabel: "Osório → São Paulo",
    value: 85,
    category: "alimentacao",
    categoryLabel: "Alimentação",
    description: "Almoço no posto",
    date: "2026-12-15",
  };

  const sendAndGetCard = async (refreshData?: () => Promise<void>) => {
    render(
      refreshData ? (
        <AppContext.Provider
          value={{ refreshData } as unknown as AppContextType}
        >
          <BinoChat />
        </AppContext.Provider>
      ) : (
        <BinoChat />
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Gastei 85 no almoço" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    return screen.findByTestId("bino-proposal-card");
  };

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
    authMock.user = { id: "conta-a" };
    callBinoChatWithProposalMock.mockReset();
    callBinoChatWithProposalMock.mockResolvedValue({
      reply: "Montei a despesa pra ti. Confere aí:",
      proposal,
    });
    confirmBinoProposalMock.mockReset();
    confirmBinoProposalMock.mockResolvedValue({
      record: { table: "expenses", id: "exp-1" },
      alreadySaved: false,
    });
    undoBinoRecordMock.mockReset();
    undoBinoRecordMock.mockResolvedValue(undefined);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    // Volta a delegação padrão para não vazar proposta pros outros testes.
    callBinoChatWithProposalMock.mockReset();
    callBinoChatWithProposalMock.mockImplementation(
      async (text: string, history: unknown, signal?: AbortSignal) => ({
        reply: signal
          ? await callBinoChatMock(text, history, signal)
          : await callBinoChatMock(text, history),
      }),
    );
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
  });

  it("medalhão toca MP4 3D sobre o pôster, dual-video sem flash", () => {
    const { container } = render(<BinoChat />);
    const avatar = container.querySelector("[data-bino-situation]") as HTMLElement;
    expect(avatar.dataset.binoSituation).toBe("repouso");
    expect(avatar.dataset.binoAnimated).toBe("true");
    // Pôster neutro sempre por baixo; dois vídeos empilhados.
    const poster = avatar.querySelector("img");
    expect(poster?.getAttribute("src")).toBe(
      "/branding/bino/animacoes/00_poster_bino.webp",
    );
    const videos = avatar.querySelectorAll("video");
    expect(videos).toHaveLength(2);
    expect(videos[0].getAttribute("src")).toBe(
      "/branding/bino/animacoes/01_idle_neutro.mp4",
    );
    expect(videos[0].className).toContain("opacity-100");
    expect(videos[1].className).toContain("opacity-0");
    // Erro de playback não trava nem pisca preto: cai pro pôster.
    fireEvent.error(videos[0]);
    const after = container.querySelector("[data-bino-situation]") as HTMLElement;
    expect(after.dataset.binoAnimated).toBe("false");
    expect(after.querySelectorAll("video")).toHaveLength(0);
    expect(after.querySelector("img")?.getAttribute("src")).toContain(
      "00_poster_bino.webp",
    );
  });

  it("mostra o cartão com valor, categoria, data e viagem", async () => {
    const card = await sendAndGetCard();
    expect(within(card).getByText("Lançar despesa")).toBeInTheDocument();
    expect(within(card).getByTestId("bino-proposal-value")).toHaveTextContent(
      /85,00/,
    );
    expect(within(card).getByText("Alimentação")).toBeInTheDocument();
    expect(within(card).getByText("Almoço no posto")).toBeInTheDocument();
    expect(within(card).getByText(/15 de dez\. de 2026/)).toBeInTheDocument();
    expect(within(card).getByText("Osório → São Paulo")).toBeInTheDocument();
    expect(
      within(card).getByRole("button", { name: /Confirmar lançamento/i }),
    ).toBeInTheDocument();
    expect(
      within(card).getByRole("button", { name: /Cancelar lançamento/i }),
    ).toBeInTheDocument();
    // Nada foi lançado só por mostrar o cartão.
    expect(confirmBinoProposalMock).not.toHaveBeenCalled();
  });

  it("cartão de abastecimento pergunta tanque e só confirma depois de escolher", async () => {
    callBinoChatWithProposalMock.mockResolvedValue({
      reply: "Montei o abastecimento pra ti. Confere aí:",
      proposal: {
        ...proposal,
        kind: "abastecimento",
        category: undefined,
        categoryLabel: undefined,
        description: undefined,
        station: "Graal",
        liters: 150,
        value: 700,
      },
    });
    const card = await sendAndGetCard();
    expect(within(card).getByText("Foi tanque cheio?")).toBeInTheDocument();
    expect(within(card).getByTestId("bino-proposal-confirm")).toBeDisabled();
    expect(within(card).getByTestId("bino-proposal-tank-full")).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(within(card).getByTestId("bino-proposal-tank-full"));
    // Sem km do painel também não confirma.
    expect(within(card).getByTestId("bino-proposal-confirm")).toBeDisabled();
    fireEvent.change(within(card).getByTestId("bino-proposal-km"), {
      target: { value: "100900" },
    });
    expect(within(card).getByTestId("bino-proposal-confirm")).toBeEnabled();
    fireEvent.click(within(card).getByTestId("bino-proposal-confirm"));
    expect(await within(card).findByText(/Tá lançado/i)).toBeInTheDocument();
    expect(confirmBinoProposalMock).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "abastecimento", fullTank: true, kmCurrent: 100900 }),
    );
    expect(within(card).getByText("Cheio")).toBeInTheDocument();
  });

  it("confirmar lança, mostra Lançado com Desfazer, e desfazer volta", async () => {
    const card = await sendAndGetCard();
    fireEvent.click(within(card).getByTestId("bino-proposal-confirm"));

    expect(
      await within(card).findByText(/Tá lançado/i),
    ).toBeInTheDocument();
    expect(confirmBinoProposalMock).toHaveBeenCalledWith(proposal);
    expect(
      within(card).queryByTestId("bino-proposal-confirm"),
    ).not.toBeInTheDocument();

    fireEvent.click(within(card).getByTestId("bino-proposal-undo"));
    expect(
      await within(card).findByText(/^Desfeito$/i),
    ).toBeInTheDocument();
    expect(undoBinoRecordMock).toHaveBeenCalledWith({
      table: "expenses",
      id: "exp-1",
    });
  });

  it("cancelar esmaece o cartão e não lança nada", async () => {
    const card = await sendAndGetCard();
    fireEvent.click(within(card).getByTestId("bino-proposal-cancel"));

    expect(
      await within(card).findByText(/^Cancelado$/i),
    ).toBeInTheDocument();
    expect(card.className).toContain("opacity-60");
    expect(confirmBinoProposalMock).not.toHaveBeenCalled();
    expect(
      within(card).queryByTestId("bino-proposal-confirm"),
    ).not.toBeInTheDocument();
  });

  it("erro ao confirmar mostra frase simples e tentar de novo lança", async () => {
    confirmBinoProposalMock.mockRejectedValueOnce(
      new BinoChatError(
        "Não sei se esse lançamento chegou. Toca em tentar de novo — se já tiver lançado, não lança duas vezes.",
      ),
    );
    const card = await sendAndGetCard();
    fireEvent.click(within(card).getByTestId("bino-proposal-confirm"));

    expect(await within(card).findByTestId("bino-proposal-error")).toHaveTextContent(
      /Não sei se esse lançamento chegou/i,
    );
    // Resultado desconhecido: sem Cancelar afirmando que não lançou.
    expect(within(card).queryByTestId("bino-proposal-cancel")).not.toBeInTheDocument();
    expect(within(card).getByText(/Não sei se lançou/i)).toBeInTheDocument();
    fireEvent.click(
      within(card).getByRole("button", { name: /Tentar de novo lançar/i }),
    );
    expect(
      await within(card).findByText(/Tá lançado/i),
    ).toBeInTheDocument();
    expect(confirmBinoProposalMock).toHaveBeenCalledTimes(2);
  });

  it("confirmar sem sinal não enfileira: pede sinal no próprio cartão", async () => {
    const card = await sendAndGetCard();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fireEvent.click(within(card).getByTestId("bino-proposal-confirm"));

    expect(await within(card).findByTestId("bino-proposal-error")).toHaveTextContent(
      /Sem sinal agora, então não lancei nada/i,
    );
    expect(confirmBinoProposalMock).not.toHaveBeenCalled();
    // Antes do 1º envio nada foi mandado: cancelar continua normal.
    fireEvent.click(within(card).getByTestId("bino-proposal-cancel"));
    expect(await within(card).findByText(/^Cancelado$/i)).toBeInTheDocument();
  });

  it("desconhecido não vira \"não lancei\" quando o sinal cai no tentar de novo", async () => {
    confirmBinoProposalMock.mockRejectedValueOnce(
      new BinoChatError("Não sei se esse lançamento chegou."),
    );
    const card = await sendAndGetCard();
    fireEvent.click(within(card).getByTestId("bino-proposal-confirm"));
    await within(card).findByTestId("bino-proposal-error");
    expect(within(card).queryByTestId("bino-proposal-cancel")).not.toBeInTheDocument();

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fireEvent.click(within(card).getByTestId("bino-proposal-confirm"));
    expect(await within(card).findByTestId("bino-proposal-error")).toHaveTextContent(
      /Não sei se esse lançamento chegou/i,
    );
    expect(within(card).queryByTestId("bino-proposal-cancel")).not.toBeInTheDocument();
    expect(confirmBinoProposalMock).toHaveBeenCalledTimes(1);
  });

  it("incerteza anterior não some se o retry falha por login", async () => {
    confirmBinoProposalMock
      .mockRejectedValueOnce(
        new BinoChatError("Não sei se esse lançamento chegou."),
      )
      .mockRejectedValueOnce(
        new BinoChatError(
          "Entre na sua conta pra eu mexer nos seus lançamentos.",
          "nao_autenticado",
        ),
      );
    const card = await sendAndGetCard();
    fireEvent.click(within(card).getByTestId("bino-proposal-confirm"));
    await within(card).findByTestId("bino-proposal-error");
    expect(within(card).queryByTestId("bino-proposal-cancel")).not.toBeInTheDocument();

    fireEvent.click(within(card).getByTestId("bino-proposal-confirm"));
    expect(await within(card).findByTestId("bino-proposal-error")).toHaveTextContent(
      /Entre na sua conta/i,
    );
    // A 1ª tentativa pode ter lançado: continua sem Cancelar.
    expect(within(card).getByText(/Não sei se lançou/i)).toBeInTheDocument();
    expect(within(card).queryByTestId("bino-proposal-cancel")).not.toBeInTheDocument();
    expect(
      within(card).getByRole("button", { name: /Tentar de novo lançar/i }),
    ).toBeInTheDocument();
  });

  it("incerteza anterior se resolve quando o retry prova que nada gravou", async () => {
    confirmBinoProposalMock
      .mockRejectedValueOnce(
        new BinoChatError("Não sei se esse lançamento chegou."),
      )
      .mockRejectedValueOnce(
        new BinoChatError(
          "Essa viagem já foi encerrada, então não lancei nada nela. Abre uma viagem nova e me pede de novo.",
          "viagem_encerrada",
        ),
      );
    const card = await sendAndGetCard();
    fireEvent.click(within(card).getByTestId("bino-proposal-confirm"));
    await within(card).findByTestId("bino-proposal-error");
    expect(within(card).queryByTestId("bino-proposal-cancel")).not.toBeInTheDocument();

    fireEvent.click(within(card).getByTestId("bino-proposal-confirm"));
    // O servidor provou que não existe registro: cartão recusado,
    // sem ficar preso em "não sei se lançou".
    expect(await within(card).findByText(/^Não lançado$/i)).toBeInTheDocument();
    expect(within(card).queryByText(/Não sei se lançou/i)).not.toBeInTheDocument();
    expect(within(card).queryByTestId("bino-proposal-confirm")).not.toBeInTheDocument();
  });

  it("cartão salvo fica guardado na conversa com o registro", async () => {
    const card = await sendAndGetCard();
    fireEvent.click(within(card).getByTestId("bino-proposal-confirm"));
    await within(card).findByText(/Tá lançado/i);

    await waitFor(() => {
      const saved = JSON.parse(
        localStorage.getItem("bino-chats:v1:conta-a") ?? "[]",
      ) as Array<{ messages: Array<Record<string, unknown>> }>;
      const withCard = saved
        .flatMap((chat) => chat.messages)
        .find((message) => message.proposal);
      expect(withCard).toMatchObject({
        proposalStatus: "salvo",
        savedRecord: { table: "expenses", id: "exp-1" },
      });
    });
  });

  it("recusa definitiva mostra o motivo e não oferece Tentar de novo", async () => {
    confirmBinoProposalMock.mockRejectedValueOnce(
      new BinoChatError(
        "Essa viagem já foi encerrada, então não lancei nada nela. Abre uma viagem nova e me pede de novo.",
        "viagem_encerrada",
      ),
    );
    const card = await sendAndGetCard();
    fireEvent.click(within(card).getByTestId("bino-proposal-confirm"));

    expect(await within(card).findByTestId("bino-proposal-error")).toHaveTextContent(
      /viagem já foi encerrada/i,
    );
    expect(await within(card).findByText(/^Não lançado$/i)).toBeInTheDocument();
    expect(within(card).queryByTestId("bino-proposal-confirm")).not.toBeInTheDocument();
    expect(within(card).queryByText(/Tentar de novo/i)).not.toBeInTheDocument();
  });

  it("confirmar e desfazer reconciliam o app; falha do refresh não derruba o lançamento", async () => {
    const refreshData = vi
      .fn()
      .mockRejectedValue(new Error("refresh caiu"));
    const card = await sendAndGetCard(refreshData);
    fireEvent.click(within(card).getByTestId("bino-proposal-confirm"));

    expect(await within(card).findByText(/Tá lançado/i)).toBeInTheDocument();
    await waitFor(() => expect(refreshData).toHaveBeenCalledTimes(1));
    expect(within(card).queryByTestId("bino-proposal-error")).not.toBeInTheDocument();

    fireEvent.click(within(card).getByTestId("bino-proposal-undo"));
    expect(await within(card).findByText(/^Desfeito$/i)).toBeInTheDocument();
    await waitFor(() => expect(refreshData).toHaveBeenCalledTimes(2));
  });

  it("refazer a resposta traz o cartão novo da proposta refeita", async () => {
    const card = await sendAndGetCard();
    expect(within(card).getByTestId("bino-proposal-value")).toHaveTextContent(/85,00/);

    callBinoChatWithProposalMock.mockResolvedValueOnce({
      reply: "Refiz: montei de novo pra ti.",
      proposal: { ...proposal, idempotencyKey: "33333333-3333-4333-8333-333333333333", value: 92 },
    });
    const menus = screen.getAllByTestId("bino-action-redo-menu");
    fireEvent.click(menus[menus.length - 1]);
    const redos = screen.getAllByTestId("bino-action-redo");
    fireEvent.click(redos[redos.length - 1]);

    expect(await screen.findByText("Refiz: montei de novo pra ti.")).toBeInTheDocument();
    const newCard = await screen.findByTestId("bino-proposal-card");
    expect(within(newCard).getByTestId("bino-proposal-value")).toHaveTextContent(/92,00/);
    expect(
      within(newCard).getByRole("button", { name: /Confirmar lançamento/i }),
    ).toBeInTheDocument();
  });
  it("refazer durante o salvamento não troca o cartão; sucesso marca a proposta certa", async () => {
    const card = await sendAndGetCard();
    expect(within(card).getByTestId("bino-proposal-value")).toHaveTextContent(/85,00/);

    // Refazer começa e fica pendente…
    let resolveRedo: (value: unknown) => void = () => {};
    callBinoChatWithProposalMock.mockImplementationOnce(
      () => new Promise((resolve) => { resolveRedo = resolve; }),
    );
    const menus = screen.getAllByTestId("bino-action-redo-menu");
    fireEvent.click(menus[menus.length - 1]);
    const redos = screen.getAllByTestId("bino-action-redo");
    fireEvent.click(redos[redos.length - 1]);

    // …e enquanto ele voa, o motorista confirma o cartão original,
    // que também fica salvando.
    let resolveConfirm: (value: unknown) => void = () => {};
    confirmBinoProposalMock.mockImplementationOnce(
      () => new Promise((resolve) => { resolveConfirm = resolve; }),
    );
    fireEvent.click(within(card).getByTestId("bino-proposal-confirm"));
    expect(await within(card).findByText(/Lançando/i)).toBeInTheDocument();

    // A resposta refeita chega com outro cartão: o em salvamento
    // fica, não é trocado pela proposta nova.
    await act(async () => {
      resolveRedo({
        reply: "Refiz: montei de novo pra ti.",
        proposal: {
          ...proposal,
          idempotencyKey: "33333333-3333-4333-8333-333333333333",
          value: 92,
        },
      });
    });
    expect(await screen.findByText("Refiz: montei de novo pra ti.")).toBeInTheDocument();
    const sameCard = await screen.findByTestId("bino-proposal-card");
    expect(within(sameCard).getByTestId("bino-proposal-value")).toHaveTextContent(/85,00/);
    expect(within(sameCard).getByText(/Lançando/i)).toBeInTheDocument();

    // O sucesso do confirmar marca ESTA proposta (85) como salva.
    await act(async () => {
      resolveConfirm({
        record: { table: "expenses", id: "exp-1" },
        alreadySaved: false,
      });
    });
    expect(await within(sameCard).findByText(/Tá lançado/i)).toBeInTheDocument();
    expect(within(sameCard).getByTestId("bino-proposal-value")).toHaveTextContent(/85,00/);
  });

});

describe("foto e memória do Bino", () => {
  const compressed = {
    payload: { data: "AAAA", mimeType: "image/jpeg" as const },
    dataUrl: "data:image/jpeg;base64,AAAA",
    width: 1280,
    height: 960,
    bytes: 120_000,
  };

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
    authMock.user = { id: "conta-a" };
    callBinoChatMock.mockReset();
    callBinoChatMock.mockResolvedValue("Pode deixar.");
    callBinoImageMock.mockReset();
    callBinoImageMock.mockResolvedValue({ reply: "Olhei a foto: é o painel." });
    compressBinoImageMock.mockReset();
    compressBinoImageMock.mockResolvedValue(compressed);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
  });

  const openNewChat = () => {
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
  };

  const attachFromGallery = async () => {
    fireEvent.click(screen.getByTestId("bino-chat-attach"));
    expect(screen.getByTestId("bino-attach-menu")).toBeInTheDocument();
    expect(screen.getByTestId("bino-attach-camera")).toBeInTheDocument();
    const file = new File(["foto"], "painel.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByTestId("bino-image-gallery-input"), {
      target: { files: [file] },
    });
    expect(await screen.findByTestId("bino-image-preview")).toBeInTheDocument();
  };

  it("anexa com prévia e aviso de privacidade, remove e envia com legenda", async () => {
    openNewChat();
    await attachFromGallery();
    expect(
      screen.getByText(/Evita foto com CPF, placa ou banco\. Mando a foto pro Google analisar\./i),
    ).toBeInTheDocument();
    expect(compressBinoImageMock).toHaveBeenCalledTimes(1);

    // Remover antes de enviar não manda nada.
    fireEvent.click(screen.getByTestId("bino-image-remove"));
    expect(screen.queryByTestId("bino-image-preview")).not.toBeInTheDocument();
    expect(callBinoImageMock).not.toHaveBeenCalled();

    await attachFromGallery();
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Que luz é essa?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledWith(
      compressed.payload,
      "Que luz é essa?",
      [{ role: "bino", text: BINO_GREETING_FIRST }],
      expect.any(AbortSignal),
    );
    // A bolha do usuário mostra a foto e a legenda; a prévia saiu.
    expect(screen.getByTestId("bino-chat-image")).toHaveAttribute(
      "src",
      compressed.dataUrl,
    );
    expect(screen.getByText("Que luz é essa?")).toBeInTheDocument();
    expect(screen.queryByTestId("bino-image-preview")).not.toBeInTheDocument();
    // Guardada neste celular junto da conversa.
    await waitFor(() => {
      expect(localStorage.getItem("bino-chats:v1:conta-a")).toContain(
        "data:image/jpeg;base64,AAAA",
      );
    });
  });

  it("tocar na prévia amplia a foto e fechar volta com legenda intacta", async () => {
    openNewChat();
    await attachFromGallery();
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "nota do diesel" },
    });
    fireEvent.click(screen.getByTestId("bino-image-preview-open"));
    expect(await screen.findByTestId("bino-image-viewer")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-image-viewer-close"));
    expect(screen.queryByTestId("bino-image-viewer")).not.toBeInTheDocument();
    expect(screen.getByTestId("bino-image-preview")).toBeInTheDocument();
    expect(screen.getByTestId("bino-chat-input")).toHaveValue(
      "nota do diesel",
    );
    // Depois de enviada, a foto da bolha amplia no mesmo visualizador.
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(await screen.findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Ampliar a foto que você me mandou/i }),
    );
    expect(await screen.findByTestId("bino-image-viewer")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-image-viewer-close"));
    expect(screen.queryByTestId("bino-image-viewer")).not.toBeInTheDocument();
  });

  it("foto na caixinha: fechar só esconde, deslizar restaura e remover revoga o original", async () => {
    const createObjectURL = vi.fn(() => "blob:foto-original");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    try {
      render(<BinoChat />);
      const btn = screen.getByTestId("bino-chat-button");
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
      fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
      fireEvent.click(screen.getByTestId("bino-mini-attach"));
      const file = new File(["foto"], "nota.jpg", { type: "image/jpeg" });
      fireEvent.change(screen.getByTestId("bino-image-gallery-input"), {
        target: { files: [file] },
      });
      expect(await screen.findByTestId("bino-image-preview")).toBeInTheDocument();
      // Ampliar mostra o arquivo original, não a versão comprimida.
      fireEvent.click(screen.getByTestId("bino-image-preview-open"));
      expect(screen.getByTestId("bino-image-viewer-img")).toHaveAttribute(
        "src",
        "blob:foto-original",
      );
      fireEvent.click(screen.getByTestId("bino-image-viewer-close"));
      // Toque fora acidental: foto continua guardada.
      fireEvent.click(screen.getByTestId("bino-dismiss"));
      expect(screen.queryByTestId("bino-image-preview")).not.toBeInTheDocument();
      const medallion = screen.getByTestId("bino-chat-button");
      fireEvent(medallion, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      fireEvent(medallion, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
      fireEvent(medallion, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
      expect(await screen.findByTestId("bino-image-preview")).toBeInTheDocument();
      fireEvent.click(screen.getByTestId("bino-image-remove"));
      expect(screen.queryByTestId("bino-image-preview")).not.toBeInTheDocument();
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:foto-original");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("envia foto sem legenda e não mostra placeholder como texto", async () => {
    openNewChat();
    await attachFromGallery();
    const send = screen.getByTestId("bino-chat-send");
    expect(send).not.toBeDisabled();
    fireEvent.click(send);
    expect(await screen.findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledWith(
      compressed.payload,
      undefined,
      expect.anything(),
      expect.any(AbortSignal),
    );
    expect(screen.getByTestId("bino-chat-image")).toBeInTheDocument();
    expect(screen.queryByText("[Foto]")).not.toBeInTheDocument();
  });

  it("sem sinal, a foto entra na fila e envia sozinha quando o sinal volta", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    openNewChat();
    await attachFromGallery();
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Olha esse painel" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByTestId("bino-chat-image")).toBeInTheDocument();
    expect(screen.getByText(/Aguardando sinal/i)).toBeInTheDocument();
    expect(callBinoImageMock).not.toHaveBeenCalled();
    const queue = JSON.parse(
      localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
    ) as Array<{ text: string; image?: unknown }>;
    expect(queue).toHaveLength(1);
    expect(queue[0].text).toBe("Olha esse painel");
    expect(queue[0].image).toEqual(compressed.payload);

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    fireEvent(window, new Event("online"));
    expect(await screen.findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledWith(
      compressed.payload,
      "Olha esse painel",
      expect.anything(),
    );
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]"),
      ).toEqual([]);
    });
  });

  it("erro recuperável mantém a foto no Tentar de novo; terminal não oferece retry", async () => {
    callBinoImageMock
      .mockRejectedValueOnce(
        new BinoChatError(
          "Não consegui olhar sua foto agora. Tenta de novo em alguns minutos.",
          "imagem_indisponivel",
        ),
      )
      .mockResolvedValueOnce({ reply: "Agora consegui olhar." });
    openNewChat();
    await attachFromGallery();
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    const retry = await screen.findByTestId("bino-chat-retry");
    fireEvent.click(retry);
    expect(await screen.findByText("Agora consegui olhar.")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledTimes(2);
    expect(callBinoImageMock.mock.calls[1][0]).toEqual(compressed.payload);
  });

  it("foto recusada de vez mostra o motivo sem Tentar de novo da mesma foto", async () => {
    callBinoImageMock.mockRejectedValue(
      new BinoChatError(
        "Não consegui olhar essa foto. Tenta mandar de novo, com ela bem nítida.",
        "imagem_invalida",
      ),
    );
    openNewChat();
    await attachFromGallery();
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(
      await screen.findByText(/Não consegui olhar essa foto/i),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("bino-chat-retry")).not.toBeInTheDocument();
    expect(screen.getByTestId("bino-chat-image")).toBeInTheDocument();
  });

  it("memória lista, renomeia e apaga item a item com confirmação", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:00:00.000Z" },
          { id: "m2", role: "bino", text: "Tem sim.", createdAt: "2026-12-11T00:01:00.000Z" },
        ],
      },
      {
        id: "chat-2",
        title: "Foto do painel",
        createdAt: "2026-12-10T00:00:00.000Z",
        updatedAt: "2026-12-10T00:01:00.000Z",
        messages: [
          {
            id: "m3",
            role: "user",
            text: "[Foto]",
            imageUrl: "data:image/jpeg;base64,AAAA",
            imageAttached: true,
            pending: true,
            createdAt: "2026-12-10T00:00:00.000Z",
          },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([
        {
          conversationId: "chat-2",
          text: "[Foto]",
          image: compressed.payload,
          messageId: "m3",
        },
      ]),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByRole("button", { name: /Configurações do Bino/i }));

    expect(
      screen.getByRole("heading", { name: "O que eu guardo de ti" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/só neste celular/i)).toBeInTheDocument();
    expect(screen.getByText(/Ainda não tenho memória no servidor/i)).toBeInTheDocument();
    const items = screen.getAllByTestId("bino-memory-item");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Tem blitz na BR-101?");
    expect(items[0]).toHaveTextContent("2 mensagens");
    expect(items[0]).toHaveTextContent("11/12/2026");
    expect(items[1]).toHaveTextContent("Foto do painel");
    expect(items[1]).toHaveTextContent("1 mensagem");
    expect(items[1]).toHaveTextContent(/Guardada sem sinal/i);

    // Renomear item a item.
    fireEvent.click(
      screen.getByRole("button", { name: /Renomear conversa guardada Tem blitz/i }),
    );
    fireEvent.change(screen.getByTestId("bino-memory-rename-input"), {
      target: { value: "Blitz na 101" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Salvar novo nome da conversa guardada/i }),
    );
    expect(await screen.findByText("Blitz na 101")).toBeInTheDocument();

    // Cancelar apagar mantém; confirmar apaga conversa, foto e fila dela.
    fireEvent.click(
      screen.getByRole("button", { name: /Apagar conversa guardada Foto do painel/i }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Cancelar apagar conversa guardada/i }),
    );
    expect(screen.getByText("Foto do painel")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Apagar conversa guardada Foto do painel/i }),
    );
    fireEvent.click(screen.getByTestId("bino-memory-delete-confirm"));
    await waitFor(() => {
      expect(screen.queryByText("Foto do painel")).not.toBeInTheDocument();
    });
    expect(
      JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]"),
    ).toEqual([]);
    expect(localStorage.getItem("bino-chats:v1:conta-a")).not.toContain(
      "data:image/jpeg",
    );
    expect(screen.getByText("Blitz na 101")).toBeInTheDocument();
  });

  it("miniatura também anexa e envia foto sem abrir a tela cheia", async () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));

    fireEvent.click(await screen.findByTestId("bino-mini-attach"));
    const file = new File(["foto"], "painel.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByTestId("bino-image-gallery-input"), {
      target: { files: [file] },
    });
    expect(await screen.findByTestId("bino-image-preview")).toBeInTheDocument();
    fireEvent.change(document.getElementById("bino-composer") as HTMLInputElement, {
      target: { value: "Olha isso" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));

    const mini = await screen.findByTestId("bino-mini");
    expect(await within(mini).findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    expect(within(mini).getByTestId("bino-chat-image")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledWith(
      compressed.payload,
      "Olha isso",
      expect.anything(),
      expect.any(AbortSignal),
    );
    expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).not.toBeInTheDocument();
  });

  it("limite diário com foto recria o Tentar de novo ao reabrir, sem enviar sozinho", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Foto",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "[Foto]",
            imageUrl: "data:image/jpeg;base64,AAAA",
            imageAttached: true,
            pending: true,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([
        {
          conversationId: "chat-1",
          text: "[Foto]",
          image: compressed.payload,
          messageId: "m1",
          manualOnly: true,
        },
      ]),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getAllByText("Foto")[0]);
    // Não drena sozinho: só o botão manual, com a foto preservada.
    expect(callBinoImageMock).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId("bino-chat-retry"));
    expect(await screen.findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledWith(
      compressed.payload,
      undefined,
      expect.anything(),
    );
  });
  it("'[Foto]' digitado sem anexo, guardado sem sinal, vai como texto quando o sinal volta", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    openNewChat();
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "[Foto]" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    // Sem marcador de anexo na fila: é pergunta digitada, não foto.
    const queue = JSON.parse(
      localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
    ) as Array<Record<string, unknown>>;
    expect(queue).toHaveLength(1);
    expect(queue[0].text).toBe("[Foto]");
    expect(queue[0]).not.toHaveProperty("image");
    expect(queue[0]).not.toHaveProperty("imageAttached");
    expect(screen.getByText("[Foto]")).toBeInTheDocument();

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    fireEvent(window, new Event("online"));
    expect(await screen.findByText("Pode deixar.")).toBeInTheDocument();
    expect(callBinoChatMock).toHaveBeenCalledWith("[Foto]", expect.anything());
    expect(callBinoImageMock).not.toHaveBeenCalled();
    expect(
      screen.queryByText(/Não consegui olhar essa foto/i),
    ).not.toBeInTheDocument();
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]"),
      ).toEqual([]);
    });
  });

  it("foto real sem bytes na fila avisa e não trava a pergunta de trás", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Foto do painel",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:03:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "[Foto]",
            imageAttached: true,
            pending: true,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
          {
            id: "m2",
            role: "user",
            text: "Olha esse painel",
            imageAttached: true,
            pending: true,
            createdAt: "2026-12-11T00:01:00.000Z",
          },
          {
            id: "m3",
            role: "user",
            text: "E o diesel, tá caro?",
            pending: true,
            createdAt: "2026-12-11T00:02:00.000Z",
          },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([
        // Marcador no item da fila, bytes perdidos.
        { conversationId: "chat-1", text: "[Foto]", imageAttached: true, messageId: "m1" },
        // Item legado sem marcador: quem prova a foto é a bolha.
        { conversationId: "chat-1", text: "Olha esse painel", messageId: "m2" },
        { conversationId: "chat-1", text: "E o diesel, tá caro?", messageId: "m3" },
      ]),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Foto do painel"));

    // Avisa da foto, não manda placeholder/legenda como texto e a
    // pergunta de trás drena na mesma volta.
    expect(
      await screen.findByText(/Não consegui olhar essa foto que ficou guardada/i),
    ).toBeInTheDocument();
    expect(await screen.findByText("Pode deixar.")).toBeInTheDocument();
    expect(callBinoImageMock).not.toHaveBeenCalled();
    expect(callBinoChatMock).toHaveBeenCalledTimes(1);
    expect(callBinoChatMock).toHaveBeenCalledWith(
      "E o diesel, tá caro?",
      expect.anything(),
    );
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]"),
      ).toEqual([]);
    });
    expect(screen.queryByText(/Aguardando envio/i)).not.toBeInTheDocument();
  });

  it("foto legada na fila sem messageId drena e limpa a bolha pendente", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Foto antiga",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "[Foto]",
            imageUrl: compressed.dataUrl,
            imageAttached: true,
            pending: true,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([
        { conversationId: "chat-1", text: "[Foto]", image: compressed.payload },
      ]),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Foto antiga"));
    expect(await screen.findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledWith(
      compressed.payload,
      undefined,
      expect.anything(),
    );
    expect(screen.queryByText(/Aguardando envio/i)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]"),
      ).toEqual([]);
    });
  });

  it("limite diário com foto sem bytes: Tentar de novo avisa em vez de mandar texto", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Foto",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "[Foto]",
            imageAttached: true,
            pending: true,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([
        {
          conversationId: "chat-1",
          text: "[Foto]",
          imageAttached: true,
          messageId: "m1",
          manualOnly: true,
        },
      ]),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getAllByText("Foto")[0]);
    fireEvent.click(await screen.findByTestId("bino-chat-retry"));
    expect(
      await screen.findByText(/Não consegui olhar essa foto que ficou guardada/i),
    ).toBeInTheDocument();
    expect(callBinoImageMock).not.toHaveBeenCalled();
    expect(callBinoChatMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("bino-chat-retry")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]"),
      ).toEqual([]);
    });
  });

  it("foto que não abre na compressão avisa em pt-BR e não anexa nada", async () => {
    compressBinoImageMock.mockRejectedValue(
      new BinoChatError(
        "Não consegui abrir essa foto neste celular. Tenta uma em JPG ou PNG.",
        "imagem_formato_nao_suportado",
      ),
    );
    openNewChat();
    fireEvent.click(screen.getByTestId("bino-chat-attach"));
    const file = new File(["foto"], "painel.heic", { type: "image/heic" });
    fireEvent.change(screen.getByTestId("bino-image-gallery-input"), {
      target: { files: [file] },
    });
    expect(
      (await screen.findAllByText(/Não consegui abrir essa foto/i)).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByTestId("bino-image-preview")).not.toBeInTheDocument();
    expect(callBinoImageMock).not.toHaveBeenCalled();
  });

  it("menu de anexo: Escape fecha, câmera e galeria abrem o seletor certo", async () => {
    openNewChat();
    fireEvent.click(screen.getByTestId("bino-chat-attach"));
    fireEvent.keyDown(screen.getByTestId("bino-attach-menu"), { key: "Escape" });
    expect(screen.queryByTestId("bino-attach-menu")).not.toBeInTheDocument();

    const galleryClick = vi.spyOn(
      screen.getByTestId("bino-image-gallery-input"),
      "click",
    );
    const cameraClick = vi.spyOn(
      screen.getByTestId("bino-image-camera-input"),
      "click",
    );
    fireEvent.click(screen.getByTestId("bino-chat-attach"));
    fireEvent.click(screen.getByTestId("bino-attach-gallery"));
    expect(galleryClick).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("bino-attach-camera"));
    expect(cameraClick).toHaveBeenCalledTimes(1);

    // Foto tirada na câmera entra na prévia igual à da galeria.
    const file = new File(["foto"], "camera.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByTestId("bino-image-camera-input"), {
      target: { files: [file] },
    });
    expect(await screen.findByTestId("bino-image-preview")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-image-remove"));
    expect(screen.queryByTestId("bino-image-preview")).not.toBeInTheDocument();
  });

  it("memória: renomear com Escape, cancelar e nome vazio não mudam o título", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:00:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByRole("button", { name: /Configurações do Bino/i }));

    const rename = () =>
      fireEvent.click(
        screen.getByRole("button", { name: /Renomear conversa guardada Tem blitz/i }),
      );
    rename();
    fireEvent.change(screen.getByTestId("bino-memory-rename-input"), {
      target: { value: "Outro nome" },
    });
    fireEvent.keyDown(screen.getByTestId("bino-memory-rename-input"), {
      key: "Escape",
    });
    expect(screen.queryByTestId("bino-memory-rename-input")).not.toBeInTheDocument();
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();

    rename();
    fireEvent.click(
      screen.getByRole("button", { name: /Cancelar renomear conversa guardada/i }),
    );
    expect(screen.queryByTestId("bino-memory-rename-input")).not.toBeInTheDocument();
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();

    rename();
    fireEvent.change(screen.getByTestId("bino-memory-rename-input"), {
      target: { value: "   " },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Salvar novo nome da conversa guardada/i }),
    );
    expect(screen.queryByTestId("bino-memory-rename-input")).not.toBeInTheDocument();
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();
    expect(localStorage.getItem("bino-chats:v1:conta-a")).toContain(
      "Tem blitz na BR-101?",
    );
  });

  it("sem espaço, a foto guardada é solta, o resto fica e o Bino avisa", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Foto do painel",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "Olha esse painel",
            imageUrl: compressed.dataUrl,
            imageAttached: true,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
          {
            id: "m2",
            role: "bino",
            text: "A luz do óleo tá acesa.",
            createdAt: "2026-12-11T00:01:00.000Z",
          },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Foto do painel"));
    expect(screen.getByTestId("bino-chat-image")).toBeInTheDocument();

    const originalSetItem = Storage.prototype.setItem;
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation((key: string, value: string) => {
        if (value.includes("data:image")) throw new Error("QuotaExceededError");
        return originalSetItem.call(localStorage, key, value);
      });
    try {
      fireEvent.change(screen.getByTestId("bino-chat-input"), {
        target: { value: "E agora?" },
      });
      fireEvent.click(screen.getByTestId("bino-chat-send"));
      expect(await screen.findByText("Pode deixar.")).toBeInTheDocument();
      expect(screen.getByTestId("bino-chat-image-dropped")).toHaveTextContent(
        /A foto não coube no celular/i,
      );
      fireEvent.click(screen.getByRole("button", { name: /Entendi, fechar aviso/i }));
      expect(screen.queryByTestId("bino-chat-image-dropped")).not.toBeInTheDocument();
      const saved = JSON.parse(
        localStorage.getItem("bino-chats:v1:conta-a") ?? "[]",
      ) as Array<{
        messages: Array<{ text: string; imageUrl?: string; imageAttached?: boolean }>;
      }>;
      expect(saved[0].messages.map((message) => message.text)).toContain(
        "Olha esse painel",
      );
      expect(saved[0].messages.some((message) => message.imageUrl)).toBe(false);
      expect(saved[0].messages[0].imageAttached).toBe(true);
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it("refazer resposta de foto: com foto guardada olha de novo; sem ela, pede outra", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Foto do painel",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "[Foto]",
            imageUrl: compressed.dataUrl,
            imageAttached: true,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
          { id: "m2", role: "bino", text: "É a luz do óleo.", createdAt: "2026-12-11T00:01:00.000Z" },
        ],
      },
      {
        id: "chat-2",
        title: "Foto perdida",
        createdAt: "2026-12-10T00:00:00.000Z",
        updatedAt: "2026-12-10T00:01:00.000Z",
        messages: [
          {
            id: "m3",
            role: "user",
            text: "[Foto]",
            imageAttached: true,
            createdAt: "2026-12-10T00:00:00.000Z",
          },
          { id: "m4", role: "bino", text: "Era a luz do óleo.", createdAt: "2026-12-10T00:01:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Foto do painel"));

    const redo = async () => {
      const menus = screen.getAllByTestId("bino-action-redo-menu");
      fireEvent.click(menus[menus.length - 1]);
      const redos = screen.getAllByTestId("bino-action-redo");
      fireEvent.click(redos[redos.length - 1]);
    };
    await redo();
    expect(await screen.findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledWith(
      compressed.payload,
      "(Refaça sua resposta, de outro jeito.)",
      expect.anything(),
      expect.any(AbortSignal),
    );

    // Volta pra lista e abre a conversa cuja foto não coube guardada.
    fireEvent.click(screen.getByRole("button", { name: /Voltar/i }));
    fireEvent.click(screen.getByText("Foto perdida"));
    await redo();
    expect(
      await screen.findByText(/Não guardei essa foto neste celular/i),
    ).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledTimes(1);
    expect(callBinoChatMock).not.toHaveBeenCalled();
  });

});

describe("cartões de habilidade e resumo do Bino", () => {
  const skill = {
    name: "abrir_viagem" as const,
    idempotencyKey: "77777777-7777-4777-8777-777777777777",
    vehicleId: "88888888-8888-4888-8888-888888888888",
    vehicleLabel: "1513 truck grade baixa",
  };
  const summary = {
    tripLabel: "Osório → São Paulo",
    freightsCount: 3,
    freightsTotal: 12450,
    commissionsTotal: 2116.5,
    expensesCount: 7,
    expensesTotal: 843.2,
    fuelingsCount: 4,
    fuelingsTotal: 2890.4,
    litersTotal: 462,
    balance: 6599.9,
    averageKmPerLiter: 3.2,
    distanceKm: 1478,
    distanceSource: "rodada" as const,
    personalExpensesTotal: 45,
  };

  const send = async (text: string, refreshData?: () => Promise<void>) => {
    render(
      refreshData ? (
        <AppContext.Provider
          value={{ refreshData } as unknown as AppContextType}
        >
          <BinoChat />
        </AppContext.Provider>
      ) : (
        <BinoChat />
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: text },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
  };

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
    authMock.user = { id: "conta-a" };
    callBinoChatWithProposalMock.mockReset();
    confirmBinoSkillMock.mockReset();
    confirmBinoSkillMock.mockResolvedValue({
      record: { table: "trips", id: "99999999-9999-4999-8999-999999999999" },
      alreadySaved: false,
    });
    undoBinoSkillMock.mockReset();
    undoBinoSkillMock.mockResolvedValue(undefined);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    callBinoChatWithProposalMock.mockReset();
    callBinoChatWithProposalMock.mockImplementation(
      async (text: string, history: unknown, signal?: AbortSignal) => ({
        reply: signal
          ? await callBinoChatMock(text, history, signal)
          : await callBinoChatMock(text, history),
      }),
    );
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
  });

  it("mostra o cartão Abrir viagem, confirmar abre e desfazer volta", async () => {
    callBinoChatWithProposalMock.mockResolvedValue({
      reply: "Montei a abertura da viagem pra ti. Confere aí:",
      skillProposal: skill,
    });
    const refreshData = vi.fn().mockResolvedValue(undefined);
    await send("Abre uma viagem pra mim", refreshData);
    const card = await screen.findByTestId("bino-skill-card");
    expect(within(card).getByText("Abrir viagem")).toBeInTheDocument();
    expect(within(card).getByTestId("bino-skill-vehicle")).toHaveTextContent(
      "1513 truck grade baixa",
    );
    // Nada foi aberto só por mostrar o cartão.
    expect(confirmBinoSkillMock).not.toHaveBeenCalled();

    fireEvent.click(within(card).getByTestId("bino-skill-confirm"));
    expect(await within(card).findByText(/Tá aberta/i)).toBeInTheDocument();
    expect(confirmBinoSkillMock).toHaveBeenCalledWith(skill);
    expect(refreshData).toHaveBeenCalled();

    fireEvent.click(within(card).getByTestId("bino-skill-undo"));
    expect(await within(card).findByText(/^Desfeito$/i)).toBeInTheDocument();
    expect(undoBinoSkillMock).toHaveBeenCalledWith(
      {
        table: "trips",
        id: "99999999-9999-4999-8999-999999999999",
      },
      "abrir_viagem",
    );
  });

  it("mostra o cartão Fechar viagem com planejados e desfaz o fechamento", async () => {
    const closeSkill = {
      name: "fechar_viagem" as const,
      idempotencyKey: "66666666-6666-4666-8666-666666666666",
      tripId: "22222222-2222-4222-8222-222222222222",
      tripLabel: "Osório → São Paulo",
      vehicleLabel: "1513 truck grade baixa",
      arrivalKm: 202000,
      plannedFreights: [
        {
          id: "55555555-5555-4555-8555-555555555555",
          label: "São Paulo → Curitiba",
        },
      ],
      activeFreightLabel: "Osório → São Paulo",
    };
    callBinoChatWithProposalMock.mockResolvedValue({
      reply: "Montei o resumo final aí embaixo. Confere antes de fechar.",
      skillProposal: closeSkill,
      summary,
    });
    await send("Fecha a viagem, km de chegada 202000");
    const card = await screen.findByTestId("bino-skill-card");
    expect(within(card).getAllByText("Fechar viagem").length).toBeGreaterThan(0);
    expect(
      within(card).getByText(/Confere o resumo antes de eu fechar/),
    ).toBeInTheDocument();
    expect(within(card).getByTestId("bino-skill-arrival-km")).toHaveTextContent(
      /202[.,]000 km/,
    );
    const planned = within(card).getByTestId("bino-skill-planned");
    expect(planned).toHaveTextContent("São Paulo → Curitiba");
    expect(planned).toHaveTextContent(/fora do consolidado final/);
    expect(planned).toHaveTextContent(/Nada é apagado/);
    expect(confirmBinoSkillMock).not.toHaveBeenCalled();

    fireEvent.click(within(card).getByTestId("bino-skill-confirm"));
    expect(
      (await within(card).findAllByText(/Viagem fechada/i)).length,
    ).toBeGreaterThan(0);
    expect(confirmBinoSkillMock).toHaveBeenCalledWith(closeSkill);
    expect(
      within(card).queryByTestId("bino-skill-open-trip"),
    ).not.toBeInTheDocument();

    fireEvent.click(within(card).getByTestId("bino-skill-undo"));
    expect(await within(card).findByText(/^Desfeito$/i)).toBeInTheDocument();
    expect(undoBinoSkillMock).toHaveBeenCalledWith(
      { table: "trips", id: "99999999-9999-4999-8999-999999999999" },
      "fechar_viagem",
    );
  });

  it("abrir viagem traz o lançamento preservado como cartão novo", async () => {
    callBinoChatWithProposalMock.mockResolvedValue({
      reply: "Guardei esse lançamento. Confere o cartão de abertura:",
      skillProposal: skill,
    });
    confirmBinoSkillMock.mockResolvedValue({
      record: { table: "trips", id: skill.idempotencyKey },
      alreadySaved: false,
      proposal: {
        kind: "despesa",
        idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        tripId: skill.idempotencyKey,
        tripLabel: "1513 truck grade baixa",
        value: 85,
        category: "alimentacao",
        date: "2026-12-24",
      },
    });
    await send("Lança 85 de almoço");
    const card = await screen.findByTestId("bino-skill-card");
    fireEvent.click(within(card).getByTestId("bino-skill-confirm"));
    expect(
      await screen.findByText(/Trouxe aquele lançamento que estava guardado/),
    ).toBeInTheDocument();
    expect(await screen.findByTestId("bino-proposal-card")).toBeInTheDocument();
  });

  it("cancelar o cartão de viagem não abre nada", async () => {
    callBinoChatWithProposalMock.mockResolvedValue({
      reply: "Montei a abertura da viagem pra ti. Confere aí:",
      skillProposal: skill,
    });
    await send("Abre uma viagem pra mim");
    const card = await screen.findByTestId("bino-skill-card");
    fireEvent.click(within(card).getByTestId("bino-skill-cancel"));
    expect(await within(card).findByText(/^Cancelado$/i)).toBeInTheDocument();
    expect(card.className).toContain("opacity-60");
    expect(confirmBinoSkillMock).not.toHaveBeenCalled();
  });

  it("erro incerto ao abrir tira o Cancelar e tentar de novo abre", async () => {
    callBinoChatWithProposalMock.mockResolvedValue({
      reply: "Montei a abertura da viagem pra ti. Confere aí:",
      skillProposal: skill,
    });
    confirmBinoSkillMock.mockRejectedValueOnce(
      new BinoChatError(
        "Não sei se abri essa viagem. Toca em tentar de novo — se já tiver aberto, não abre duas vezes.",
      ),
    );
    await send("Abre uma viagem pra mim");
    const card = await screen.findByTestId("bino-skill-card");
    fireEvent.click(within(card).getByTestId("bino-skill-confirm"));
    expect(await within(card).findByTestId("bino-skill-error")).toHaveTextContent(
      /Não sei se abri essa viagem/i,
    );
    expect(within(card).queryByTestId("bino-skill-cancel")).not.toBeInTheDocument();
    expect(within(card).getByText(/Não sei se abriu/i)).toBeInTheDocument();

    fireEvent.click(within(card).getByTestId("bino-skill-confirm"));
    expect(await within(card).findByText(/Tá aberta/i)).toBeInTheDocument();
    expect(confirmBinoSkillMock).toHaveBeenCalledTimes(2);
  });

  it("recusa definitiva ao abrir mostra o motivo e fica recusado, sem incerteza", async () => {
    callBinoChatWithProposalMock.mockResolvedValue({
      reply: "Montei a abertura da viagem pra ti. Confere aí:",
      skillProposal: skill,
    });
    confirmBinoSkillMock.mockRejectedValueOnce(
      new BinoChatError(
        "Esse caminhão já tá com uma viagem aberta, então não abri outra nele. Encerra aquela primeiro e me pede de novo.",
        "veiculo_com_viagem_aberta",
      ),
    );
    await send("Abre uma viagem pra mim");
    const card = await screen.findByTestId("bino-skill-card");
    fireEvent.click(within(card).getByTestId("bino-skill-confirm"));

    expect(await within(card).findByTestId("bino-skill-error")).toHaveTextContent(
      /já tá com uma viagem aberta/i,
    );
    expect(await within(card).findByText(/^Não aberta$/i)).toBeInTheDocument();
    expect(within(card).queryByText(/Não sei se abriu/i)).not.toBeInTheDocument();
    // Recusado não oferece Tentar de novo inútil nem Cancelar.
    expect(within(card).queryByTestId("bino-skill-confirm")).not.toBeInTheDocument();
    expect(within(card).queryByTestId("bino-skill-cancel")).not.toBeInTheDocument();
  });

  it("incerteza ao abrir se resolve quando o retry recusa de forma definitiva", async () => {
    callBinoChatWithProposalMock.mockResolvedValue({
      reply: "Montei a abertura da viagem pra ti. Confere aí:",
      skillProposal: skill,
    });
    confirmBinoSkillMock
      .mockRejectedValueOnce(
        new BinoChatError(
          "Não sei se abri essa viagem. Toca em tentar de novo — se já tiver aberto, não abre duas vezes.",
        ),
      )
      .mockRejectedValueOnce(
        new BinoChatError(
          "Não achei esse caminhão na sua conta, então não abri nada. Confere em Veículos e me pede de novo.",
          "veiculo_nao_encontrado",
        ),
      );
    await send("Abre uma viagem pra mim");
    const card = await screen.findByTestId("bino-skill-card");
    fireEvent.click(within(card).getByTestId("bino-skill-confirm"));
    await within(card).findByTestId("bino-skill-error");
    expect(within(card).queryByTestId("bino-skill-cancel")).not.toBeInTheDocument();

    fireEvent.click(within(card).getByTestId("bino-skill-confirm"));
    // O servidor confere a idempotência antes de recusar: provou
    // que este cartão não abriu nada, sem ficar preso na incerteza.
    expect(await within(card).findByText(/^Não aberta$/i)).toBeInTheDocument();
    expect(within(card).getByTestId("bino-skill-error")).toHaveTextContent(
      /Não achei esse caminhão/i,
    );
    expect(within(card).queryByText(/Não sei se abriu/i)).not.toBeInTheDocument();
    expect(within(card).queryByTestId("bino-skill-confirm")).not.toBeInTheDocument();
  });

  it("mostra o resumo com saldo, linhas e média", async () => {
    callBinoChatWithProposalMock.mockResolvedValue({
      reply: "Fechei as contas da viagem pra ti. Olha como tá:",
      summary,
    });
    await send("Como tá a viagem?");
    const card = await screen.findByTestId("bino-summary-card");
    expect(within(card).getByText("Resumo da viagem")).toBeInTheDocument();
    expect(within(card).getByText("Osório → São Paulo")).toBeInTheDocument();
    expect(within(card).getByTestId("bino-summary-balance")).toHaveTextContent(
      /\+.*6\.599,90/,
    );
    // Dinheiro positivo usa o token profit do tema, como os
    // componentes de resumo existentes — não o primary (limão).
    expect(within(card).getByTestId("bino-summary-balance").className).toContain(
      "text-profit",
    );
    expect(within(card).getByText("Fretes (3)")).toBeInTheDocument();
    expect(within(card).getByText(/12\.450,00/).className).toContain(
      "text-profit",
    );
    expect(within(card).getByText("Comissões")).toBeInTheDocument();
    expect(within(card).getByText("Despesas (7)")).toBeInTheDocument();
    expect(within(card).getByText("Abastecimentos (4)")).toBeInTheDocument();
    expect(within(card).getByText(/462 L/)).toBeInTheDocument();
    expect(within(card).getByText("Média")).toBeInTheDocument();
    expect(within(card).getByText(/3,2 km\/L/)).toBeInTheDocument();
    expect(within(card).getByText("Distância rodada")).toBeInTheDocument();
    expect(within(card).getByText(/1\.478 km/)).toBeInTheDocument();
    expect(within(card).getByText("Diário de Gastos (fora do saldo)")).toBeInTheDocument();
    expect(within(card).getByText(/45,00/)).toBeInTheDocument();
  });

  it("resumo sem média não mostra média nem distância; saldo negativo tem sinal", async () => {
    callBinoChatWithProposalMock.mockResolvedValue({
      reply: "Olha como tá:",
      summary: {
        ...summary,
        balance: -1409.6,
        averageKmPerLiter: null,
        distanceKm: null,
      },
    });
    await send("Como tá a viagem?");
    const card = await screen.findByTestId("bino-summary-card");
    expect(within(card).getByTestId("bino-summary-balance")).toHaveTextContent(
      /−.*1\.409,60/,
    );
    // Saldo negativo usa o token de despesa do tema, não destructive.
    expect(within(card).getByTestId("bino-summary-balance").className).toContain(
      "text-expense",
    );
    expect(within(card).queryByText("Média")).not.toBeInTheDocument();
    expect(within(card).queryByText(/km\/L/)).not.toBeInTheDocument();
    expect(within(card).queryByText("Distância")).not.toBeInTheDocument();
  });

  it("refazer troca o resumo junto do texto, sem duplicar cartão", async () => {
    callBinoChatWithProposalMock
      .mockResolvedValueOnce({ reply: "Olha como tá:", summary })
      .mockResolvedValueOnce({
        reply: "Refiz as contas:",
        summary: { ...summary, balance: 7000, freightsTotal: 12850.1 },
      });
    await send("Como tá a viagem?");
    const card = await screen.findByTestId("bino-summary-card");
    expect(within(card).getByTestId("bino-summary-balance")).toHaveTextContent(
      /6\.599,90/,
    );

    const menus = screen.getAllByTestId("bino-action-redo-menu");
    fireEvent.click(menus[menus.length - 1]);
    const redos = screen.getAllByTestId("bino-action-redo");
    fireEvent.click(redos[redos.length - 1]);

    expect(await screen.findByText("Refiz as contas:")).toBeInTheDocument();
    const cards = screen.getAllByTestId("bino-summary-card");
    expect(cards).toHaveLength(1);
    expect(within(cards[0]).getByTestId("bino-summary-balance")).toHaveTextContent(
      /7\.000,00/,
    );
  });
});

describe("voz do Bino: uma por vez", () => {
  it("começar outro player pausa o que tá tocando", () => {
    const pauseSpy = vi
      .spyOn(window.HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => undefined);
    const playSpy = vi
      .spyOn(window.HTMLMediaElement.prototype, "play")
      .mockResolvedValue(undefined);
    try {
      render(
        <>
          <BinoAudioBubble src="a.wav" durationSeconds={3} transcript="um" voiceLabel="Minha voz" />
          <BinoAudioBubble src="b.wav" durationSeconds={3} transcript="dois" voiceLabel="Minha voz" />
        </>,
      );
      const buttons = screen.getAllByRole("button", { name: "Ouvir o áudio" });
      fireEvent.click(buttons[0]);
      expect(playSpy).toHaveBeenCalledTimes(1);
      fireEvent.click(buttons[1]);
      expect(pauseSpy).toHaveBeenCalledTimes(1);
      expect(playSpy).toHaveBeenCalledTimes(2);
    } finally {
      pauseSpy.mockRestore();
      playSpy.mockRestore();
    }
  });
});

describe("voz do Bino: botão Ouvir", () => {
  const speak = vi.fn();
  const cancelSpeech = vi.fn();
  let audioInstances: FakeAudio[] = [];
  let playImpl: () => Promise<void> = () => Promise.resolve();

  class FakeAudio {
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    pause = vi.fn();
    play = vi.fn(() => playImpl());
    constructor(public src: string) {
      audioInstances.push(this);
    }
  }

  class UtteranceMock {
    lang = "";
    voice: unknown = null;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(public text: string) {}
  }

  const renderActions = (
    extra: Record<string, unknown> = {},
    onSpeakingChange?: (speaking: boolean) => void,
  ) =>
    render(
      <BinoReplyActions
        message={{
          id: "m-voz",
          role: "bino",
          text: "Pode deixar, vou te ajudar com esse frete.",
          createdAt: new Date().toISOString(),
          ...extra,
        }}
        copied={false}
        redoDisabled={false}
        onCopy={() => undefined}
        onRate={() => undefined}
        onRegenerate={() => undefined}
        onSpeakingChange={onSpeakingChange}
      />,
    );

  beforeEach(() => {
    speak.mockReset();
    cancelSpeech.mockReset();
    audioInstances = [];
    playImpl = () => Promise.resolve();
    callBinoVoiceMock.mockReset();
    vi.stubGlobal("Audio", FakeAudio);
    vi.stubGlobal("SpeechSynthesisUtterance", UtteranceMock);
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak,
        cancel: cancelSpeech,
        getVoices: () => [{ lang: "pt-BR", name: "Voz BR" }],
      },
    });
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("parar durante o play() da voz gerada não avisa erro nem usa voz estranha", async () => {
    let rejectPlay: (error: Error) => void = () => undefined;
    playImpl = () =>
      new Promise<void>((_resolve, reject) => {
        rejectPlay = reject;
      });
    callBinoVoiceMock.mockResolvedValue({
      dataUrl: "data:audio/wav;base64,AAAA",
      durationSeconds: 2,
    });
    renderActions();
    const listen = screen.getByTestId("bino-action-listen");
    fireEvent.click(listen);
    await waitFor(() =>
      expect(listen).toHaveAttribute("aria-label", "Parar de ouvir"),
    );
    // Voz chegou antes do limiar: a espera nem entrou, só o principal.
    expect(audioInstances).toHaveLength(1);

    // Ele mandou parar com o play() ainda pendente: a rejeição que
    // vem depois é cancelamento, não falha — sem aviso de erro.
    fireEvent.click(listen);
    expect(audioInstances[0].pause).toHaveBeenCalled();
    await act(async () => {
      rejectPlay(new Error("AbortError"));
    });
    expect(speak).not.toHaveBeenCalled();
    expect(listen).toHaveAttribute("aria-label", "Ouvir resposta");
  });

  it("play() da voz gerada rejeitando sozinho avisa honesto, sem voz estranha", async () => {
    playImpl = () => Promise.reject(new Error("NotAllowedError"));
    callBinoVoiceMock.mockResolvedValue({
      dataUrl: "data:audio/wav;base64,AAAA",
      durationSeconds: 2,
    });
    renderActions();
    const listen = screen.getByTestId("bino-action-listen");
    fireEvent.click(listen);
    expect(
      await screen.findByText(/Minha voz não carregou com esse sinal/i),
    ).toBeInTheDocument();
    expect(speak).not.toHaveBeenCalled();
    expect(listen).toHaveAttribute("aria-label", "Ouvir resposta");
  });

  it("erro no áudio gerado avisa honesto, sem voz estranha", async () => {
    callBinoVoiceMock.mockResolvedValue({
      dataUrl: "data:audio/wav;base64,AAAA",
      durationSeconds: 2,
    });
    renderActions();
    const listen = screen.getByTestId("bino-action-listen");
    fireEvent.click(listen);
    await waitFor(() =>
      expect(listen).toHaveAttribute("aria-label", "Parar de ouvir"),
    );
    act(() => audioInstances[0].onerror?.());
    expect(
      await screen.findByText(/Minha voz não carregou com esse sinal/i),
    ).toBeInTheDocument();
    expect(speak).not.toHaveBeenCalled();
  });

  it("parar durante a geração corta a espera e não toca a voz", async () => {
    let resolveVoice: (voice: { dataUrl: string; durationSeconds: number }) => void =
      () => undefined;
    callBinoVoiceMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveVoice = resolve;
        }),
    );
    renderActions();
    const listen = screen.getByTestId("bino-action-listen");
    fireEvent.click(listen);
    await waitFor(() =>
      expect(listen).toHaveAttribute("aria-label", "Gerando minha voz"),
    );
    fireEvent.click(listen);
    await act(async () => {
      resolveVoice({ dataUrl: "data:audio/wav;base64,AAAA", durationSeconds: 2 });
    });
    // Parou antes do limiar da espera: nenhum áudio tocou.
    expect(audioInstances).toHaveLength(0);
    expect(speak).not.toHaveBeenCalled();
    expect(listen).toHaveAttribute("aria-label", "Ouvir resposta");
  });

  it("fila da voz: espera só depois do limiar e sai antes do principal, sem sobrepor", async () => {
    vi.useFakeTimers();
    try {
      let resolveVoice: (voice: { dataUrl: string; durationSeconds: number }) => void =
        () => undefined;
      callBinoVoiceMock.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveVoice = resolve;
          }),
      );
      const fetchMock = vi
        .fn()
        .mockResolvedValue(new Response(null, { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      renderActions();
      const listen = screen.getByTestId("bino-action-listen");
      // Encostar/focar aquece a voz uma vez só (trava de 1 min).
      fireEvent.pointerDown(listen);
      fireEvent.focus(listen);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      fireEvent.click(listen);
      // Texto de espera é imediato, antes de qualquer áudio.
      expect(screen.getByText("Tô carregando minha voz…")).toBeInTheDocument();
      // Antes de ~1s: nenhum áudio, espera falada ainda não entrou.
      await act(async () => {
        vi.advanceTimersByTime(900);
      });
      expect(audioInstances).toHaveLength(0);
      // Passou de ~1s com a voz ainda carregando: espera entra.
      await act(async () => {
        vi.advanceTimersByTime(200);
      });
      expect(audioInstances).toHaveLength(1);
      expect(audioInstances[0].play).toHaveBeenCalled();
      // Voz chegou: corta a espera na hora e o principal toca já,
      // sem esperar frase/fade.
      await act(async () => {
        resolveVoice({ dataUrl: "data:audio/wav;base64,AAAA", durationSeconds: 2 });
      });
      expect(audioInstances[0].pause).toHaveBeenCalled();
      expect(
        screen.queryByText("Tô carregando minha voz…"),
      ).not.toBeInTheDocument();
      expect(audioInstances).toHaveLength(2);
      expect(audioInstances[1].play).toHaveBeenCalled();
      // Parar mata o principal também.
      fireEvent.click(listen);
      expect(audioInstances[1].pause).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("áudio já guardado toca direto e avisa falando/parou", async () => {
    const onSpeakingChange = vi.fn();
    renderActions(
      { voiceAudioUrl: "data:audio/wav;base64,AAAA", voiceDurationSeconds: 3 },
      onSpeakingChange,
    );
    const listen = screen.getByTestId("bino-action-listen");
    fireEvent.click(listen);
    await waitFor(() =>
      expect(listen).toHaveAttribute("aria-label", "Parar de ouvir"),
    );
    expect(callBinoVoiceMock).not.toHaveBeenCalled();
    act(() => audioInstances[0].onended?.());
    expect(listen).toHaveAttribute("aria-label", "Ouvir resposta");
    expect(onSpeakingChange.mock.calls).toEqual([[true], [false]]);
  });

  it("parar durante o play() do áudio guardado não avisa erro", async () => {
    let rejectPlay: (error: Error) => void = () => undefined;
    playImpl = () =>
      new Promise<void>((_resolve, reject) => {
        rejectPlay = reject;
      });
    renderActions({ voiceAudioUrl: "data:audio/wav;base64,AAAA" });
    const listen = screen.getByTestId("bino-action-listen");
    fireEvent.click(listen);
    await waitFor(() =>
      expect(listen).toHaveAttribute("aria-label", "Parar de ouvir"),
    );
    fireEvent.click(listen);
    await act(async () => {
      rejectPlay(new Error("AbortError"));
    });
    expect(speak).not.toHaveBeenCalled();
    expect(listen).toHaveAttribute("aria-label", "Ouvir resposta");
  });

  it("play() do áudio guardado rejeitando sozinho avisa honesto", async () => {
    playImpl = () => Promise.reject(new Error("NotAllowedError"));
    renderActions({ voiceAudioUrl: "data:audio/wav;base64,AAAA" });
    fireEvent.click(screen.getByTestId("bino-action-listen"));
    expect(
      await screen.findByText(/Minha voz não carregou com esse sinal/i),
    ).toBeInTheDocument();
    expect(speak).not.toHaveBeenCalled();
  });

  it("erro no áudio guardado avisa honesto, sem voz estranha", async () => {
    renderActions({ voiceAudioUrl: "data:audio/wav;base64,AAAA" });
    const listen = screen.getByTestId("bino-action-listen");
    fireEvent.click(listen);
    await waitFor(() =>
      expect(listen).toHaveAttribute("aria-label", "Parar de ouvir"),
    );
    act(() => audioInstances[0].onerror?.());
    expect(
      await screen.findByText(/Minha voz não carregou com esse sinal/i),
    ).toBeInTheDocument();
    expect(speak).not.toHaveBeenCalled();
  });

  it("Ouvir no limite da voz avisa o limite, sem culpar o sinal", async () => {
    callBinoVoiceMock.mockRejectedValue(
      new BinoChatError(
        "Minha voz bateu no limite de uso agora.",
        "voz_limite",
      ),
    );
    renderActions();
    fireEvent.click(screen.getByTestId("bino-action-listen"));
    expect(
      await screen.findByText(/bateu no limite de uso/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/não carregou com esse sinal/i),
    ).not.toBeInTheDocument();
    expect(speak).not.toHaveBeenCalled();
  });

  it("Ouvir com a cota do dia esgotada avisa sem culpar o sinal", async () => {
    callBinoVoiceMock.mockRejectedValue(
      new BinoChatError("Já falei bastante hoje.", "limite_voz"),
    );
    renderActions();
    fireEvent.click(screen.getByTestId("bino-action-listen"));
    expect(
      await screen.findByText(/Já falei bastante hoje/i),
    ).toBeInTheDocument();
    expect(speak).not.toHaveBeenCalled();
  });

  it("sem sinal, Ouvir avisa honesto sem pedir minha voz nem usar voz estranha", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderActions();
    fireEvent.click(screen.getByTestId("bino-action-listen"));
    expect(
      await screen.findByText(/Minha voz não carregou com esse sinal/i),
    ).toBeInTheDocument();
    expect(callBinoVoiceMock).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();
  });

  it("player da bolha avisa tocando/pausado/terminou e desmontar tocando", () => {
    const pauseSpy = vi
      .spyOn(window.HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => undefined);
    const playSpy = vi
      .spyOn(window.HTMLMediaElement.prototype, "play")
      .mockResolvedValue(undefined);
    const onPlayingChange = vi.fn();
    const { unmount } = render(
      <BinoAudioBubble
        src="voz.wav"
        durationSeconds={3}
        transcript=""
        voiceLabel="Minha voz"
        onPlayingChange={onPlayingChange}
      />,
    );
    const audio = screen.getByTestId("bino-chat-audio");
    fireEvent.play(audio);
    fireEvent.pause(audio);
    fireEvent.play(audio);
    fireEvent.ended(audio);
    expect(onPlayingChange.mock.calls).toEqual([
      [true],
      [false],
      [true],
      [false],
    ]);
    // Tocando e desmontou: avisa pra o cabeçalho não travar falando.
    fireEvent.play(audio);
    unmount();
    expect(onPlayingChange).toHaveBeenLastCalledWith(false);
    expect(playSpy).not.toHaveBeenCalled();
    expect(pauseSpy).not.toHaveBeenCalled();
  });
});

describe("cartão de lote do Bino no chat (PR4A)", () => {
  const tripId = "11111111-1111-4111-8111-111111111111";
  const batchProposal = {
    idempotencyKey: "66666666-6666-4666-8666-666666666666",
    tripId,
    tripLabel: "Osório → São Paulo",
    version: 1,
    items: [
      {
        kind: "despesa" as const,
        idempotencyKey: "77777777-7777-4777-8777-777777777777",
        tripId,
        tripLabel: "Osório → São Paulo",
        value: 85,
        categoryLabel: "Alimentação",
        date: "2026-12-15",
      },
      {
        kind: "abastecimento" as const,
        idempotencyKey: "88888888-8888-4888-8888-888888888888",
        tripId,
        tripLabel: "Osório → São Paulo",
        value: 742.8,
        station: "Posto Renascença",
        liters: 120,
        fullTank: true,
        kmCurrent: 123456,
        date: "2026-12-15",
      },
    ],
  };
  const records = [
    { table: "expenses", id: "77777777-7777-4777-8777-777777777777" },
    { table: "fuelings", id: "88888888-8888-4888-8888-888888888888" },
  ];

  const sendAndGetBatchCard = async () => {
    render(<BinoChat />);
    fireEvent.click(
      screen.getByRole("button", { name: /Abrir o chat do Bino/i }),
    );
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Lança o almoço e o diesel" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    return screen.findByTestId("bino-batch-card");
  };

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
    authMock.user = { id: "conta-a" };
    callBinoChatWithProposalMock.mockReset();
    callBinoChatWithProposalMock.mockResolvedValue({
      reply: "Montei os lançamentos para você. Confere aí embaixo:",
      batchProposal,
    });
    confirmBinoBatchMock.mockReset();
    confirmBinoBatchMock.mockResolvedValue({ records, alreadySaved: false });
    undoBinoBatchMock.mockReset();
    undoBinoBatchMock.mockResolvedValue({
      removed: 2,
      alreadyUndone: false,
      needsReprocess: true,
      tripId,
    });
    cancelBinoProposalMock.mockReset();
    cancelBinoProposalMock.mockResolvedValue(undefined);
    reprocessFuelingsMock.mockReset();
    reprocessFuelingsMock.mockResolvedValue(undefined);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    callBinoChatWithProposalMock.mockReset();
    callBinoChatWithProposalMock.mockImplementation(
      async (text: string, history: unknown, signal?: AbortSignal) => ({
        reply: signal
          ? await callBinoChatMock(text, history, signal)
          : await callBinoChatMock(text, history),
      }),
    );
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
  });

  it("confirmar edita, salva o lote, recalcula o abastecimento e desfaz inteiro", async () => {
    const card = await sendAndGetBatchCard();
    fireEvent.change(within(card).getByTestId("bino-batch-value-1"), {
      target: { value: "90,50" },
    });
    fireEvent.click(within(card).getByTestId("bino-batch-confirm"));

    expect(
      await within(card).findByText("Lançados na viagem"),
    ).toBeInTheDocument();
    expect(confirmBinoBatchMock).toHaveBeenCalledTimes(1);
    const sent = confirmBinoBatchMock.mock.calls[0][0];
    expect(sent.version).toBe(2);
    expect(sent.items[0].value).toBe(90.5);
    expect(sent.items[1]).toEqual(batchProposal.items[1]);
    expect(reprocessFuelingsMock).toHaveBeenCalledWith({
      userId: "conta-a",
      tripId,
    });

    fireEvent.click(within(card).getByTestId("bino-batch-undo"));
    expect(await within(card).findByText("Desfeito")).toBeInTheDocument();
    expect(undoBinoBatchMock).toHaveBeenCalledWith(records);
    expect(reprocessFuelingsMock).toHaveBeenCalledTimes(2);
  });

  it("cancelar registra a chave do lote e não lança nada", async () => {
    const card = await sendAndGetBatchCard();
    fireEvent.click(within(card).getByTestId("bino-batch-cancel"));
    expect(await within(card).findByText("Cancelado")).toBeInTheDocument();
    expect(cancelBinoProposalMock).toHaveBeenCalledWith(
      batchProposal.idempotencyKey,
      batchProposal.version,
    );
    expect(confirmBinoBatchMock).not.toHaveBeenCalled();
  });

  it("cartão corrigido substitui o pendente anterior", async () => {
    const first = await sendAndGetBatchCard();
    const corrected = {
      ...batchProposal,
      idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      version: 2,
      items: [
        { ...batchProposal.items[0], value: 95 },
        batchProposal.items[1],
      ],
    };
    callBinoChatWithProposalMock.mockResolvedValueOnce({
      reply: "Corrigi o item 1. Confere o cartão novo:",
      batchProposal: corrected,
    });
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "corrige o item 1 para 95" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(
      await screen.findByText(/Corrigi o item 1/),
    ).toBeInTheDocument();
    const cards = screen.getAllByTestId("bino-batch-card");
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByText("Cancelado")).toBeInTheDocument();
    expect(
      within(cards[0]).queryByTestId("bino-batch-confirm"),
    ).not.toBeInTheDocument();
    expect(within(cards[1]).getByTestId("bino-batch-confirm")).toBeInTheDocument();
    expect(first).toBe(cards[0]);
  });

  it("edição do lote fica guardada e preço por litro acompanha o valor", async () => {
    const card = await sendAndGetBatchCard();
    fireEvent.change(within(card).getByTestId("bino-batch-value-2"), {
      target: { value: "600,00" },
    });
    expect(within(card).getByText(/120 L · R\$ 5,00\/L/)).toBeInTheDocument();
    const stored = Object.values(localStorage)
      .join("\n");
    expect(stored).toContain('"valueText":"600,00"');
    fireEvent.change(within(card).getByTestId("bino-batch-value-2"), {
      target: { value: "abc" },
    });
    expect(within(card).queryByText(/\/L/)).not.toBeInTheDocument();
  });

  it("desfazer lote só com frete também recalcula o rateio", async () => {
    const freightBatch = {
      ...batchProposal,
      items: [
        batchProposal.items[0],
        {
          kind: "frete" as const,
          idempotencyKey: "99999999-9999-4999-8999-999999999999",
          tripId,
          tripLabel: "Osório → São Paulo",
          value: 4500,
          origin: "Osório, RS",
          destination: "São Paulo, SP",
          date: "2026-12-15",
        },
      ],
    };
    const freightRecords = [
      records[0],
      { table: "freights", id: "99999999-9999-4999-8999-999999999999" },
    ];
    callBinoChatWithProposalMock.mockResolvedValueOnce({
      reply: "Montei os lançamentos para você. Confere aí embaixo:",
      batchProposal: freightBatch,
    });
    confirmBinoBatchMock.mockResolvedValueOnce({
      records: freightRecords,
      alreadySaved: false,
    });
    // Sem needsReprocess do servidor: o recálculo tem de sair do
    // fallback pelo frete presente no lote.
    undoBinoBatchMock.mockResolvedValueOnce({
      removed: 2,
      alreadyUndone: false,
      needsReprocess: false,
      tripId,
    });
    const card = await sendAndGetBatchCard();
    fireEvent.click(within(card).getByTestId("bino-batch-confirm"));
    expect(
      await within(card).findByText("Lançados na viagem"),
    ).toBeInTheDocument();
    reprocessFuelingsMock.mockClear();
    fireEvent.click(within(card).getByTestId("bino-batch-undo"));
    expect(await within(card).findByText("Desfeito")).toBeInTheDocument();
    expect(reprocessFuelingsMock).toHaveBeenCalledWith({
      userId: "conta-a",
      tripId,
    });
  });

  it("erro incerto ao confirmar mantém o lote sem cancelar", async () => {
    confirmBinoBatchMock.mockRejectedValue(
      new BinoChatError(
        "Não sei se esses lançamentos chegaram. Toca em tentar de novo — se já tiver lançado, não lança duas vezes.",
      ),
    );
    const card = await sendAndGetBatchCard();
    fireEvent.click(within(card).getByTestId("bino-batch-confirm"));
    expect(
      await within(card).findByTestId("bino-batch-error"),
    ).toHaveTextContent(/Não sei se esses lançamentos chegaram/);
    expect(
      within(card).queryByTestId("bino-batch-cancel"),
    ).not.toBeInTheDocument();
    expect(within(card).getByTestId("bino-batch-confirm")).toHaveTextContent(
      "Tentar de novo",
    );
  });
});

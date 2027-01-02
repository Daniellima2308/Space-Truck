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

// Testes do chat do Bino — cartão de lançamento do Bino (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import {
  authMock,
  callBinoChatMock,
  callBinoChatWithProposalMock,
  confirmBinoProposalMock,
  undoBinoRecordMock,
} from "./binoChatTestSetup";
import { BinoChat } from "@/components/BinoChat";
import {
  AppContext,
  type AppContextType,
} from "@/context/app-context";
import { BinoChatError } from "@/lib/binoChat";
import {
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
});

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

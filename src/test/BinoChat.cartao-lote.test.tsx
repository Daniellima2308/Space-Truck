// Testes do chat do Bino — cartão de lote do Bino no chat (PR4A) (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import {
  authMock,
  callBinoChatMock,
  callBinoChatWithProposalMock,
  confirmBinoBatchMock,
  undoBinoBatchMock,
  cancelBinoProposalMock,
  reprocessFuelingsMock,
} from "./binoChatTestSetup";
import { BinoChat } from "@/components/BinoChat";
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

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BinoBatchProposalCard } from "@/components/BinoChat";
import type { BinoBatchProposal, BinoChatMessage } from "@/lib/binoChat";

const tripId = "11111111-1111-4111-8111-111111111111";
const batch: BinoBatchProposal = {
  idempotencyKey: "66666666-6666-4666-8666-666666666666",
  tripId,
  tripLabel: "Osório → São Paulo",
  version: 1,
  items: [
    {
      kind: "despesa",
      idempotencyKey: "77777777-7777-4777-8777-777777777777",
      tripId,
      tripLabel: "Osório → São Paulo",
      value: 85,
      category: "alimentacao",
      categoryLabel: "Alimentação",
      description: "Almoço no posto",
      date: "2026-12-15",
    },
    {
      kind: "abastecimento",
      idempotencyKey: "88888888-8888-4888-8888-888888888888",
      tripId,
      tripLabel: "Osório → São Paulo",
      value: 742.8,
      station: "Posto Renascença",
      liters: 120,
      date: "2026-12-15",
    },
    {
      kind: "frete",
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

function messageWith(
  patch: Partial<BinoChatMessage> = {},
): BinoChatMessage {
  return {
    id: "m-lote",
    role: "bino",
    text: "Montei os lançamentos para você.",
    createdAt: "2026-12-15T00:00:00.000Z",
    batchProposal: batch,
    proposalStatus: "pendente",
    ...patch,
  };
}

describe("cartão de lote do Bino (PR4A)", () => {
  it("lista numerada com viagem, totais e líquido claros", () => {
    render(
      <BinoBatchProposalCard
        message={messageWith()}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
        onUndo={vi.fn()}
      />,
    );
    const card = screen.getByTestId("bino-batch-card");
    expect(within(card).getByText(/Lançar em lote \(3 itens\)/)).toBeInTheDocument();
    expect(within(card).getByTestId("bino-batch-trip")).toHaveTextContent(
      "Osório → São Paulo",
    );
    expect(within(card).getByTestId("bino-batch-item-1")).toHaveTextContent(
      /Despesa/,
    );
    expect(within(card).getByTestId("bino-batch-item-2")).toHaveTextContent(
      /Abastecimento/,
    );
    expect(within(card).getByTestId("bino-batch-item-3")).toHaveTextContent(
      /Frete/,
    );
    // Saídas 85 + 742,80; fretes 4.500; líquido 3.672,20.
    expect(within(card).getByTestId("bino-batch-total-expenses")).toHaveTextContent(
      /827,80/,
    );
    expect(within(card).getByTestId("bino-batch-total-freights")).toHaveTextContent(
      /4\.500,00/,
    );
    expect(within(card).getByTestId("bino-batch-total-net")).toHaveTextContent(
      /3\.672,20/,
    );
  });

  it("abastecimento sem tanque/km bloqueia o confirmar até escolher", () => {
    const onConfirm = vi.fn();
    render(
      <BinoBatchProposalCard
        message={messageWith()}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        onUndo={vi.fn()}
      />,
    );
    const confirm = screen.getByTestId("bino-batch-confirm");
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByTestId("bino-batch-tank-full-2"));
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByTestId("bino-batch-km-2"), {
      target: { value: "123456" },
    });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    const sent = onConfirm.mock.calls[0][0] as BinoBatchProposal;
    expect(sent.version).toBe(2);
    expect(sent.items[1]).toMatchObject({ fullTank: true, kmCurrent: 123456 });
    expect(sent.items[0]).toEqual(batch.items[0]);
    expect(sent.items[2]).toEqual(batch.items[2]);
  });

  it("editar o valor de um item preserva os demais e o payload é o exibido", () => {
    const onConfirm = vi.fn();
    render(
      <BinoBatchProposalCard
        message={messageWith({
          batchProposal: {
            ...batch,
            items: batch.items.map((item) =>
              item.kind === "abastecimento"
                ? { ...item, fullTank: false, kmCurrent: 100000 }
                : item,
            ),
          },
        })}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        onUndo={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByTestId("bino-batch-value-1"), {
      target: { value: "90,50" },
    });
    // Totais acompanham a edição: saídas 90,50 + 742,80.
    expect(screen.getByTestId("bino-batch-total-expenses")).toHaveTextContent(
      /833,30/,
    );
    expect(screen.getByTestId("bino-batch-value-2")).toHaveValue("742,80");
    expect(screen.getByTestId("bino-batch-value-3")).toHaveValue("4500,00");
    fireEvent.click(screen.getByTestId("bino-batch-confirm"));
    const sent = onConfirm.mock.calls[0][0] as BinoBatchProposal;
    expect(sent.version).toBe(2);
    expect(sent.items[0].value).toBe(90.5);
    expect(sent.items[1]).toMatchObject({
      value: 742.8,
      fullTank: false,
      kmCurrent: 100000,
    });
    expect(sent.items[2].value).toBe(4500);
  });

  it("valor inválido bloqueia o confirmar e o total não finge número", () => {
    const onConfirm = vi.fn();
    render(
      <BinoBatchProposalCard
        message={messageWith({
          batchProposal: {
            ...batch,
            items: batch.items.map((item) =>
              item.kind === "abastecimento"
                ? { ...item, fullTank: true, kmCurrent: 100000 }
                : item,
            ),
          },
        })}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        onUndo={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByTestId("bino-batch-value-3"), {
      target: { value: "abc" },
    });
    expect(screen.getByTestId("bino-batch-confirm")).toBeDisabled();
    expect(screen.getByTestId("bino-batch-total-net")).toHaveTextContent("—");
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("sem edição, confirma o lote como veio, sem subir a version", () => {
    const onConfirm = vi.fn();
    const ready: BinoBatchProposal = {
      ...batch,
      items: batch.items.map((item) =>
        item.kind === "abastecimento"
          ? { ...item, fullTank: true, kmCurrent: 100000 }
          : item,
      ),
    };
    render(
      <BinoBatchProposalCard
        message={messageWith({ batchProposal: ready })}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        onUndo={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId("bino-batch-confirm"));
    expect(onConfirm).toHaveBeenCalledWith(ready);
  });

  it("resultado desconhecido não oferece cancelar nem editar, só tentar de novo", () => {
    render(
      <BinoBatchProposalCard
        message={messageWith({
          proposalStatus: "erro",
          proposalUncertain: true,
          proposalError:
            "Não sei se esses lançamentos chegaram. Toca em tentar de novo — se já tiver lançado, não lança duas vezes.",
        })}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
        onUndo={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("bino-batch-cancel")).not.toBeInTheDocument();
    expect(screen.queryByTestId("bino-batch-value-1")).not.toBeInTheDocument();
    expect(screen.getByTestId("bino-batch-confirm")).toHaveTextContent(
      "Tentar de novo",
    );
    expect(screen.getByTestId("bino-batch-error")).toHaveTextContent(
      /Não sei se esses lançamentos chegaram/,
    );
  });

  it("salvo vira recibo com desfazer; cancelar chama o cancelamento", () => {
    const onUndo = vi.fn();
    const { rerender } = render(
      <BinoBatchProposalCard
        message={messageWith({
          proposalStatus: "salvo",
          savedRecords: [
            {
              table: "expenses",
              id: "77777777-7777-4777-8777-777777777777",
            },
            {
              table: "fuelings",
              id: "88888888-8888-4888-8888-888888888888",
            },
            {
              table: "freights",
              id: "99999999-9999-4999-8999-999999999999",
            },
          ],
        })}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
        onUndo={onUndo}
      />,
    );
    expect(screen.getByText("Lançados na viagem")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-batch-undo"));
    expect(onUndo).toHaveBeenCalledTimes(1);

    const onCancel = vi.fn();
    rerender(
      <BinoBatchProposalCard
        message={messageWith()}
        onConfirm={vi.fn()}
        onCancel={onCancel}
        onUndo={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId("bino-batch-cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

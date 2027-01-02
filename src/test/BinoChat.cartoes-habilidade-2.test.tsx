// Testes do chat do Bino — cartões de habilidade e resumo do Bino (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import {
  authMock,
  callBinoChatMock,
  callBinoChatWithProposalMock,
  confirmBinoSkillMock,
  undoBinoSkillMock,
} from "./binoChatTestSetup";
import { BinoChat } from "@/components/BinoChat";
import {
  AppContext,
  type AppContextType,
} from "@/context/app-context";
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

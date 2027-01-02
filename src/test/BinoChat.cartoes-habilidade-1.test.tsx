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
});

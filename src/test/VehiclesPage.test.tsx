import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import VehiclesPage from "@/pages/VehiclesPage";
import type { AppData, Trip, Vehicle } from "@/types";

const toastMock = vi.hoisted(() => vi.fn());
async function decide(count = 0, accept = true) {
  const box = within(await screen.findByRole("alertdialog"));
  expect(box.getByRole("heading", { name: "Excluir veículo?" })).toBeInTheDocument();
  const action = count ? "Excluir veículo e histórico" : "Excluir veículo";
  const button = await box.findByRole("button", { name: action });
  if (count) {
    expect(box.getByText(`Este veículo tem ${count} ${count === 1 ? "viagem finalizada" : "viagens finalizadas"} no histórico. Excluir o veículo apagará esse histórico.`)).toBeInTheDocument();
  }
  fireEvent.click(accept ? button : box.getByRole("button", { name: "Cancelar" }));
}
const deleteVehicleMock = vi.hoisted(() => vi.fn());
const refreshDataMock = vi.hoisted(() => vi.fn());
const getVehicleTripCountsMock = vi.hoisted(() => vi.fn());

const appMock = vi.hoisted(() => ({
  useApp: vi.fn(),
}));

vi.mock("@/context/app-context", () => ({
  useApp: appMock.useApp,
}));

vi.mock("@/hooks/use-toast", () => ({
  toast: toastMock,
  useToast: () => ({ toast: toastMock }),
}));

const vehicle: Vehicle = {
  id: "vehicle-1",
  brand: "Volvo",
  model: "FH",
  year: 2022,
  plate: "ABC1234",
  operationProfile: "driver_owner",
  currentKm: 100,
};

function trip(id: string, status: Trip["status"]): Trip {
  return {
    id,
    vehicleId: "vehicle-1",
    status,
    freights: [],
    fuelings: [],
    expenses: [],
    personalExpenses: [],
    createdAt: "2026-03-22T10:00:00.000Z",
    estimatedDistance: 0,
  };
}

function renderPage(
  trips: Trip[],
  remoteCounts?: { openCount: number; finishedCount: number },
) {
  const data: AppData = {
    vehicles: [vehicle],
    trips,
    maintenanceServices: [],
  };
  // Por padrão a contagem remota coincide com o cache local; passe
  // remoteCounts para simular um cache desatualizado.
  const counts = remoteCounts ?? {
    openCount: trips.filter((t) => t.status === "open").length,
    finishedCount: trips.filter((t) => t.status === "finished").length,
  };
  getVehicleTripCountsMock.mockResolvedValue(counts);
  appMock.useApp.mockReturnValue({
    data,
    addVehicle: vi.fn(),
    updateVehicle: vi.fn(),
    deleteVehicle: deleteVehicleMock,
    getVehicleTripCounts: getVehicleTripCountsMock,
    refreshData: refreshDataMock,
  });
  return render(
    <MemoryRouter>
      <VehiclesPage />
    </MemoryRouter>,
  );
}

function getDeleteButton() {
  const plateEl = screen.getByText(/ABC1234/);
  const card = plateEl.closest("div.gradient-card") as HTMLElement;
  const buttons = within(card).getAllByRole("button");
  const del = buttons.find((b) => !b.getAttribute("title"));
  if (!del) throw new Error("botão excluir não encontrado");
  return del;
}

describe("VehiclesPage — exclusão de veículo (B1)", () => {
  beforeEach(() => {
    toastMock.mockReset();
    deleteVehicleMock.mockReset();
    refreshDataMock.mockReset();
    getVehicleTripCountsMock.mockReset();
    deleteVehicleMock.mockResolvedValue(undefined);
    refreshDataMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("excluir veículo sem viagens pede confirmação e chama deleteVehicle", async () => {
    renderPage([]);
    fireEvent.click(getDeleteButton());

    await decide();
    await waitFor(() => {
      expect(deleteVehicleMock).toHaveBeenCalledWith("vehicle-1", undefined);
    });
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Veículo excluído com sucesso." }),
    );
  });

  it("segundo toque durante a contagem remota não dispara outra exclusão (#266)", async () => {
    renderPage([]);
    let resolveCounts!: (v: { openCount: number; finishedCount: number }) => void;
    getVehicleTripCountsMock.mockImplementation(
      () => new Promise((resolve) => { resolveCounts = resolve; }),
    );
    const button = getDeleteButton();
    fireEvent.click(button);
    fireEvent.click(button);

    expect(getVehicleTripCountsMock).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();

    resolveCounts({ openCount: 0, finishedCount: 0 });
    await decide();
    await waitFor(() => {
      expect(deleteVehicleMock).toHaveBeenCalledTimes(1);
    });
  });

  it("não exclui se o motorista recusar a confirmação", async () => {
    renderPage([]);
    fireEvent.click(getDeleteButton());

    await decide(0, false);
    expect(deleteVehicleMock).not.toHaveBeenCalled();
  });

  it("excluir veículo com viagem ativa mostra toast e não chama deleteVehicle", async () => {
    renderPage([trip("trip-1", "open")]);
    fireEvent.click(getDeleteButton());

    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Não deu para excluir",
          description:
            "Este veículo tem uma viagem ativa. Finalize a viagem antes de excluir o veículo.",
        }),
      );
    });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(deleteVehicleMock).not.toHaveBeenCalled();
  });

  it("excluir veículo com viagens finalizadas confirma e chama deleteVehicle com allowFinishedTrips", async () => {
    renderPage([trip("trip-1", "finished"), trip("trip-2", "finished")]);
    fireEvent.click(getDeleteButton());

    await decide(2);
    await waitFor(() => {
      expect(deleteVehicleMock).toHaveBeenCalledWith("vehicle-1", {
        allowFinishedTrips: true,
      });
    });
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Veículo excluído com sucesso." }),
    );
  });

  it("não exclui com viagens finalizadas se o motorista recusar", async () => {
    renderPage([trip("trip-1", "finished")]);
    fireEvent.click(getDeleteButton());

    await decide(1, false);
    expect(deleteVehicleMock).not.toHaveBeenCalled();
  });

  it("erro da mutação mostra toast destrutivo", async () => {
    deleteVehicleMock.mockRejectedValueOnce(new Error("Falha ao excluir o veículo. Tente novamente."));
    renderPage([]);
    fireEvent.click(getDeleteButton());
    await decide();

    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Não deu para excluir",
          description: "Falha ao excluir o veículo. Tente novamente.",
        }),
      );
    });
  });

  it("cache desatualizado: mutação barra por viagens finalizadas, atualiza e oferece a confirmação", async () => {
    // O cache local não mostra viagens, mas o banco tem 2 finalizadas.
    const finishedTripsError = new Error(
      "Este veículo tem viagens finalizadas no histórico. Excluir o veículo apagaria esse histórico.",
    );
    (finishedTripsError as Error & { finishedTripsCount?: number }).finishedTripsCount = 2;
    deleteVehicleMock
      .mockRejectedValueOnce(finishedTripsError)
      .mockResolvedValueOnce(undefined);

    renderPage([]);
    fireEvent.click(getDeleteButton());

    // Primeira tentativa: confirmação simples, mutação barra.
    await decide();
    await waitFor(() => {
      expect(refreshDataMock).toHaveBeenCalled();
    });
    // Segunda tentativa: confirmação com a contagem remota e retry.
    await decide(2);
    await waitFor(() => {
      expect(deleteVehicleMock).toHaveBeenCalledTimes(2);
      expect(deleteVehicleMock).toHaveBeenNthCalledWith(2, "vehicle-1", {
        allowFinishedTrips: true,
      });
    });
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Veículo excluído com sucesso." }),
    );
  });

  it("cache desatualizado: motorista recusa a confirmação após atualizar", async () => {
    const finishedTripsError = new Error(
      "Este veículo tem viagens finalizadas no histórico. Excluir o veículo apagaria esse histórico.",
    );
    (finishedTripsError as Error & { finishedTripsCount?: number }).finishedTripsCount = 1;
    deleteVehicleMock.mockRejectedValueOnce(finishedTripsError);
    // Primeira confirmação (simples) aceita; segunda (com contagem) recusa.

    renderPage([]);
    fireEvent.click(getDeleteButton());
    await decide();
    await decide(1, false);

    await waitFor(() => {
      expect(refreshDataMock).toHaveBeenCalled();
    });
    expect(deleteVehicleMock).toHaveBeenCalledTimes(1);
    expect(toastMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: "Veículo excluído com sucesso." }),
    );
  });

  it("cache desatualizado: retry falha mostra toast destrutivo", async () => {
    const finishedTripsError = new Error(
      "Este veículo tem viagens finalizadas no histórico. Excluir o veículo apagaria esse histórico.",
    );
    (finishedTripsError as Error & { finishedTripsCount?: number }).finishedTripsCount = 1;
    deleteVehicleMock
      .mockRejectedValueOnce(finishedTripsError)
      .mockRejectedValueOnce(new Error("Falha ao excluir o veículo. Tente novamente."));

    renderPage([]);
    fireEvent.click(getDeleteButton());
    await decide();
    await decide(1);

    await waitFor(() => {
      expect(deleteVehicleMock).toHaveBeenCalledTimes(2);
    });
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Não deu para excluir",
        description: "Falha ao excluir o veículo. Tente novamente.",
      }),
    );
  });

  it("confirmação usa a contagem remota quando o cache local está desatualizado", async () => {
    // O cache local mostra 1 viagem finalizada, mas o banco tem 3: o diálogo
    // deve mostrar 3 (a contagem remota), não 1 (a do cache).
    renderPage([trip("trip-1", "finished")], { openCount: 0, finishedCount: 3 });
    fireEvent.click(getDeleteButton());

    await decide(3);
    await waitFor(() => {
      expect(deleteVehicleMock).toHaveBeenCalledWith("vehicle-1", {
        allowFinishedTrips: true,
      });
    });
  });

  it("falha ao ler a contagem remota mostra toast e não confirma nem exclui", async () => {
    renderPage([trip("trip-1", "finished")]);
    getVehicleTripCountsMock.mockRejectedValueOnce(
      new Error("Não foi possível verificar as viagens do veículo. Tente novamente."),
    );
    fireEvent.click(getDeleteButton());

    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Não deu para excluir",
          description:
            "Não foi possível verificar as viagens do veículo. Tente novamente.",
        }),
      );
    });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(deleteVehicleMock).not.toHaveBeenCalled();
  });
});

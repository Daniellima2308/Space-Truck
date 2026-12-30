import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PersonalExpensesPage from "@/pages/PersonalExpensesPage";

const app = vi.hoisted(() => ({
  tripId: "viagem-1",
  add: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("@/context/app-context", () => ({
  useApp: () => ({
    getActiveTrips: () => [{ id: app.tripId, personalExpenses: [] }],
    addPersonalExpense: app.add,
    refreshData: app.refresh,
  }),
}));

function diary() {
  return <MemoryRouter><PersonalExpensesPage /></MemoryRouter>;
}

function fillForm() {
  fireEvent.click(screen.getByRole("button", { name: "Novo Gasto Pessoal" }));
  fireEvent.change(screen.getByLabelText("Descrição"), { target: { value: "Janta" } });
  fireEvent.change(screen.getByLabelText("Valor em reais"), { target: { value: "37.50" } });
  fireEvent.change(screen.getByLabelText("Data do gasto"), { target: { value: "2026-12-12" } });
  return screen.getByRole("form", { name: "Gasto pessoal" });
}

describe("Diário de Gastos", () => {
  beforeEach(() => {
    app.tripId = "viagem-1";
    app.add.mockReset();
    app.refresh.mockReset();
  });
  afterEach(cleanup);

  it("bloqueia eventos concorrentes no mesmo ciclo e sinaliza o envio até a confirmação", async () => {
    let finish!: () => void;
    app.add.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve("saved"); }));
    render(diary());
    const form = fillForm();
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(app.add).toHaveBeenCalledTimes(1);
    expect(form).toHaveAttribute("aria-busy", "true");
    expect(screen.getByLabelText("Valor em reais")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    await act(async () => finish());
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("permite corrigir uma recusa da validação local e só limpa depois de enfileirar", async () => {
    app.add.mockResolvedValueOnce("invalid").mockResolvedValueOnce("queued");
    render(diary());
    const form = fillForm();
    fireEvent.change(screen.getByLabelText("Valor em reais"), { target: { value: "0" } });
    fireEvent.submit(form);
    await screen.findByRole("button", { name: "Salvar" });
    expect(screen.getByLabelText("Descrição")).toHaveValue("Janta");
    fireEvent.change(screen.getByLabelText("Valor em reais"), { target: { value: "40" } });
    fireEvent.submit(form);
    await screen.findByRole("button", { name: "Novo Gasto Pessoal" });
    expect(app.add).toHaveBeenLastCalledWith("viagem-1", expect.objectContaining({ value: 40, description: "Janta" }));
  });

  it("uma exceção ou falha de consulta mantém o rascunho sem reenvio nem mensagem técnica", async () => {
    app.add.mockRejectedValueOnce(new Error("LAB_internal_error"));
    app.refresh.mockRejectedValueOnce(new Error("LAB_internal_error"));
    render(diary());
    const form = fillForm();
    fireEvent.submit(form);
    const draft = within(await screen.findByRole("group", { name: "Rascunho" }));
    expect(draft.getByText("Janta")).toBeVisible();
    expect(draft.getByText(/12\/12\/2026/)).toBeVisible();
    expect(draft.getByText(/37,50/)).toBeVisible();
    fireEvent.submit(form);
    fireEvent.click(screen.getByRole("button", { name: "Atualizar lista" }));
    await screen.findByText(/Não foi possível atualizar a lista/);
    expect(draft.getByText("Janta")).toBeVisible();
    expect(screen.queryByText(/LAB_internal_error/)).toBeNull();
    expect(app.refresh).toHaveBeenCalledWith({ throwOnError: true });
    expect(app.add).toHaveBeenCalledTimes(1);
  });

  it("uma consulta bem-sucedida sem linha não descarta o gasto nem confirma a gravação", async () => {
    app.add.mockResolvedValueOnce("unconfirmed");
    app.refresh.mockResolvedValueOnce(undefined);
    render(diary());
    fireEvent.submit(fillForm());
    const refresh = await screen.findByRole("button", { name: "Atualizar lista" });
    fireEvent.click(refresh);
    await screen.findByText("Compare com a lista");
    expect(screen.getByRole("group", { name: "Rascunho" })).toHaveTextContent("Janta");
    expect(screen.queryByText("Gasto pessoal salvo")).toBeNull();
    expect(screen.queryByRole("button", { name: "Salvar" })).toBeNull();
    expect(app.add).toHaveBeenCalledTimes(1);
  });

  it("uma resposta tardia da viagem anterior não fecha o novo formulário", async () => {
    let finish!: () => void;
    app.add.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve("saved"); }));
    const view = render(diary());
    fireEvent.submit(fillForm());
    app.tripId = "viagem-2";
    view.rerender(diary());
    fireEvent.click(screen.getByRole("button", { name: "Novo Gasto Pessoal" }));
    expect(screen.getByLabelText("Descrição")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Descrição"), { target: { value: "Banho" } });
    await act(async () => finish());
    expect(screen.getByLabelText("Descrição")).toHaveValue("Banho");
  });
});

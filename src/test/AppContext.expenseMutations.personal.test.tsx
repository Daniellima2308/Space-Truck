import "./expenseMutationsTestMocks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dbErrors, offlineState, sharedMocks } from "./expenseMutationsTestMocks";
import {
  cleanupExpenseMutationTest,
  dbState,
  renderApp,
  resetExpenseMutationTestState,
} from "./expenseMutationsTestHarness";

describe("AppContext expense mutations", () => {
  beforeEach(resetExpenseMutationTestState);
  afterEach(cleanupExpenseMutationTest);

  it("updatePersonalExpense com erro do Supabase mostra toast de erro", async () => {
    dbState.personal_expenses.push({
      id: "pe-1",
      user_id: "user-1",
      trip_id: "trip-1",
      category: "banho",
      description: "Banho",
      value: 30,
      date: "2026-03-22",
    });
    dbErrors.personal_expenses_update = "DB error";

    const { app, unmount } = await renderApp();
    await app.updatePersonalExpense("trip-1", "pe-1", {
      category: "banho",
      description: "Banho",
      value: 999,
      date: "2026-03-22",
    });
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    unmount();
  });

  it("addPersonalExpense offline enfileira", async () => {
    offlineState.online = false;
    const { app, unmount } = await renderApp();
    await app.addPersonalExpense("trip-1", {
      category: "banho",
      description: "Banho no posto",
      value: 30,
      date: "2026-03-22",
    });
    expect(offlineState.queue).toHaveLength(1);
    expect(offlineState.queue[0].type).toBe("addPersonalExpense");
    unmount();
  });

  it("addPersonalExpense online persiste e mostra sucesso", async () => {
    const before = dbState.personal_expenses.length;
    const { app, unmount } = await renderApp();
    await app.addPersonalExpense("trip-1", {
      category: "banho",
      description: "Banho no posto",
      value: 30,
      date: "2026-03-22",
    });
    expect(dbState.personal_expenses.length).toBeGreaterThan(before);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Gasto pessoal salvo" }),
    );
    unmount();
  });

  it("addPersonalExpense online com erro do Supabase não anuncia sucesso", async () => {
    dbErrors.personal_expenses_insert = "RLS bloqueou";
    const before = dbState.personal_expenses.length;
    const { app, unmount } = await renderApp();

    await app.addPersonalExpense("trip-1", {
      category: "banho",
      description: "Banho no posto",
      value: 30,
      date: "2026-03-22",
    });

    expect(dbState.personal_expenses).toHaveLength(before);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Não foi possível salvar o gasto pessoal",
        variant: "destructive",
      }),
    );
    expect(sharedMocks.toastMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: "Gasto pessoal salvo" }),
    );
    unmount();
  });

  it("addPersonalExpense com valor inválido mostra erro e não persiste", async () => {
    const { validatePositiveNumber } = await import("@/lib/fieldValidation");
    vi.mocked(validatePositiveNumber).mockReturnValueOnce({
      isValid: false,
      message: "Valor inválido",
    });

    const before = dbState.personal_expenses.length;
    const { app, unmount } = await renderApp();
    await app.addPersonalExpense("trip-1", {
      category: "banho",
      description: "Banho",
      value: 0,
      date: "2026-03-22",
    });
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    expect(dbState.personal_expenses).toHaveLength(before);
    unmount();
  });

  it("deletePersonalExpense offline enfileira", async () => {
    dbState.personal_expenses.push({
      id: "pe-offline",
      user_id: "user-1",
      trip_id: "trip-1",
      category: "alimentacao",
      description: "Almoço",
      value: 25,
      date: "2026-03-22",
    });

    offlineState.online = false;
    const { app, unmount } = await renderApp();
    await app.deletePersonalExpense("trip-1", "pe-offline");
    expect(offlineState.queue).toHaveLength(1);
    expect(offlineState.queue[0].type).toBe("deletePersonalExpense");
    unmount();
  });

  it("deletePersonalExpense online exclui", async () => {
    dbState.personal_expenses.push({
      id: "pe-del",
      user_id: "user-1",
      trip_id: "trip-1",
      category: "alimentacao",
      description: "Jantar",
      value: 40,
      date: "2026-03-22",
    });

    const { app, unmount } = await renderApp();
    await app.deletePersonalExpense("trip-1", "pe-del");
    expect(dbState.personal_expenses.find((p) => p.id === "pe-del")).toBeUndefined();
    unmount();
  });

  it("deletePersonalExpense online de registro inexistente mostra toast de falha", async () => {
    const before = dbState.personal_expenses.length;
    const { app, unmount } = await renderApp();

    await app.deletePersonalExpense("trip-1", "personal-expense-inexistente");

    expect(dbState.personal_expenses).toHaveLength(before);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Não foi possível excluir o gasto pessoal",
        variant: "destructive",
      }),
    );
    unmount();
  });

  it("updatePersonalExpense offline enfileira", async () => {
    dbState.personal_expenses.push({
      id: "pe-upd",
      user_id: "user-1",
      trip_id: "trip-1",
      category: "alimentacao",
      description: "Café",
      value: 10,
      date: "2026-03-22",
    });

    offlineState.online = false;
    const { app, unmount } = await renderApp();
    await app.updatePersonalExpense("trip-1", "pe-upd", {
      category: "almoco_janta" as const,
      description: "Café da manhã",
      value: 15,
      date: "2026-03-22",
    });
    expect(offlineState.queue).toHaveLength(1);
    expect(offlineState.queue[0].type).toBe("updatePersonalExpense");
    unmount();
  });

  it("updatePersonalExpense online atualiza o gasto pessoal", async () => {
    dbState.personal_expenses.push({
      id: "pe-upd2",
      user_id: "user-1",
      trip_id: "trip-1",
      category: "alimentacao",
      description: "Almoço",
      value: 30,
      date: "2026-03-22",
    });

    const { app, unmount } = await renderApp();
    await app.updatePersonalExpense("trip-1", "pe-upd2", {
      category: "almoco_janta" as const,
      description: "Almoço atualizado",
      value: 35,
      date: "2026-03-22",
    });

    const pe = dbState.personal_expenses.find((p) => p.id === "pe-upd2");
    expect(pe?.value).toBe(35);
    unmount();
  });
});

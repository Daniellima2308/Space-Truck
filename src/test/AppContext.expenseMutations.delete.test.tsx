import "./expenseMutationsTestMocks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dbErrors, offlineState, sharedMocks } from "./expenseMutationsTestMocks";
import {
  cleanupExpenseMutationTest,
  dbState,
  expensePayload,
  renderApp,
  resetExpenseMutationTestState,
} from "./expenseMutationsTestHarness";

describe("AppContext expense mutations", () => {
  beforeEach(resetExpenseMutationTestState);
  afterEach(cleanupExpenseMutationTest);

  it("clearHistory com viagens finalizadas remove em lote", async () => {
    dbState.trips.push({
      id: "trip-finished-2",
      user_id: "user-1",
      vehicle_id: "vehicle-1",
      status: "finished",
      created_at: "2026-03-03T10:00:00.000Z",
      finished_at: "2026-03-04T10:00:00.000Z",
      estimated_distance: 200,
    });

    const { app, unmount } = await renderApp();
    await app.clearHistory();

    const remaining = dbState.trips;
    expect(remaining.every((t) => t.status !== "finished")).toBe(true);
    expect(remaining.some((t) => t.status === "open")).toBe(true);
    unmount();
  });

  it("clearHistory sem finalizadas não faz requisição de delete", async () => {
    dbState.trips = dbState.trips.filter((t) => t.status !== "finished");

    const { app, unmount } = await renderApp();
    const tripsBefore = dbState.trips.length;
    await app.clearHistory();
    expect(dbState.trips).toHaveLength(tripsBefore);
    unmount();
  });

  it("clearHistory com erro do Supabase mostra toast de erro", async () => {
    dbErrors.trips_delete = "Permissão negada";

    const { app, unmount } = await renderApp();
    await app.clearHistory();
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.stringMatching(/histórico/i),
        variant: "destructive",
      }),
    );
    unmount();
  });

  it("deleteExpense offline enfileira", async () => {
    offlineState.online = false;
    const { app, unmount } = await renderApp();
    await app.deleteExpense("trip-1", "expense-1");
    expect(offlineState.queue).toHaveLength(1);
    expect(offlineState.queue[0].type).toBe("deleteExpense");
    unmount();
  });

  it("deleteExpense online exclui", async () => {
    const { app, unmount } = await renderApp();
    await app.deleteExpense("trip-1", "expense-1");
    expect(dbState.expenses.find((e) => e.id === "expense-1")).toBeUndefined();
    unmount();
  });

  it("deleteExpense online de registro inexistente mostra toast de falha", async () => {
    const beforeCount = dbState.expenses.length;
    const { app, unmount } = await renderApp();
    await app.deleteExpense("trip-1", "expense-inexistente");
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    expect(dbState.expenses).toHaveLength(beforeCount);
    unmount();
  });

  it("updateExpense online de registro inexistente mostra toast de falha", async () => {
    const { app, unmount } = await renderApp();
    await app.updateExpense("trip-1", "expense-inexistente", expensePayload());
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    unmount();
  });

  it("addExpense com valor inválido mostra toast de erro e não persiste", async () => {
    const { validatePositiveNumber } = await import("@/lib/fieldValidation");
    vi.mocked(validatePositiveNumber).mockReturnValueOnce({
      isValid: false,
      message: "Valor deve ser maior que zero",
    });

    const beforeCount = dbState.expenses.length;
    const { app, unmount } = await renderApp();
    await app.addExpense("trip-1", { ...expensePayload(), value: 0 });

    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    expect(dbState.expenses).toHaveLength(beforeCount); // unchanged
    unmount();
  });
});

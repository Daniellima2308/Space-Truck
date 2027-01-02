import "./expenseMutationsTestMocks";
import { act, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { projectExpenseChanges } from "@/lib/pendingExpenseChanges";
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

  it("addExpense offline enfileira", async () => {
    offlineState.online = false;
    const { app, unmount } = await renderApp();
    await app.addExpense("trip-1", expensePayload());
    expect(offlineState.queue).toHaveLength(1);
    expect(offlineState.queue[0].type).toBe("addExpense");
    unmount();
  });

  it("mostra inclusão imediatamente, reconcilia pelo mesmo ID e não duplica no replay", async () => {
    const view = await renderApp();
    offlineState.online = false;
    await act(async () => { await view.app.addExpense("trip-1",expensePayload()); });
    const id = offlineState.queue[0].payload.id;
    const trip = view.app.data.trips.find(t => t.id === "trip-1")!;
    const pending = projectExpenseChanges(trip.expenses,view.app.pendingExpenseChanges ?? [],trip.id);
    expect(pending.visible).toHaveLength(2);
    expect(pending.visible.find(e => e.id === id)?.description).toBe("Pedágio SP");
    expect(pending.addedIds.has(String(id))).toBe(true);
    expect(dbState.expenses).toHaveLength(1);
    expect(projectExpenseChanges([],view.app.pendingExpenseChanges ?? [],"other-trip").visible).toEqual([]);
    offlineState.online = true;
    await act(async () => {window.dispatchEvent(new Event("online"));});
    await waitFor(() => expect(view.app.pendingExpenseChanges).toHaveLength(0));
    const confirmed = view.app.data.trips.find(t => t.id === "trip-1")!.expenses;
    expect(confirmed.filter(e => e.id === id)).toHaveLength(1);
    expect(dbState.expenses.filter(e => e.id === id)).toHaveLength(1);
    expect(confirmed).toHaveLength(2);
    view.unmount();
  });

  it("addExpense online persiste e mostra sucesso", async () => {
    const beforeCount = dbState.expenses.length;
    const { app, unmount } = await renderApp();
    await app.addExpense("trip-1", expensePayload());
    expect(dbState.expenses.length).toBeGreaterThan(beforeCount);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Despesa salva" }),
    );
    unmount();
  });

  it("addExpense online com erro do Supabase não anuncia sucesso", async () => {
    dbErrors.expenses_insert = "RLS bloqueou";
    const beforeCount = dbState.expenses.length;
    const { app, unmount } = await renderApp();

    await app.addExpense("trip-1", expensePayload());

    expect(dbState.expenses.length).toBe(beforeCount);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Não foi possível salvar a despesa",
        variant: "destructive",
      }),
    );
    expect(sharedMocks.toastMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: "Despesa salva" }),
    );
    unmount();
  });

  it("updateExpense offline enfileira", async () => {
    offlineState.online = false;
    const { app, unmount } = await renderApp();
    await app.updateExpense("trip-1", "expense-1", expensePayload());
    expect(offlineState.queue).toHaveLength(1);
    expect(offlineState.queue[0].type).toBe("updateExpense");
    unmount();
  });

  it("publica edição pendente imediatamente, mantém dados confirmados e reconcilia após replay", async () => {
    const view = await renderApp();
    offlineState.online = false;
    await act(async () => { await view.app.updateExpense("trip-1", "expense-1", expensePayload()); });
    const confirmed = view.app.data.trips.find(t => t.id === "trip-1")!.expenses;
    expect(confirmed[0].value).toBe(100);
    expect(projectExpenseChanges(confirmed, view.app.pendingExpenseChanges ?? []).visible[0].value).toBe(50);
    expect(view.app.pendingExpenseChanges).toHaveLength(1);
    expect(dbState.expenses[0].value).toBe(100);

    offlineState.online = true;
    await expect(view.app.deleteExpense("trip-1", "expense-1")).rejects.toThrow("aguardando sincronização");
    expect(offlineState.queue).toHaveLength(1);
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(view.app.pendingExpenseChanges).toHaveLength(0));
    expect(view.app.data.trips.find(t => t.id === "trip-1")!.expenses[0].value).toBe(50);
    expect(dbState.expenses[0].value).toBe(50);
  });

  it("remove despesa da lista após enfileirar e só libera projeção após atualização confirmada", async () => {
    const view = await renderApp();
    offlineState.online = false;
    await act(async () => { await view.app.deleteExpense("trip-1", "expense-1"); });
    const trip = view.app.data.trips.find(t => t.id === "trip-1")!;
    const projection = projectExpenseChanges(trip.expenses, view.app.pendingExpenseChanges ?? []);
    expect(projection.visible).toHaveLength(0);
    expect(projection.deleted.map(e => e.id)).toEqual(["expense-1"]);
    expect(dbState.expenses).toHaveLength(1);
    offlineState.online = true;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(view.app.pendingExpenseChanges).toHaveLength(0));
    expect(view.app.data.trips.find(t => t.id === "trip-1")!.expenses).toHaveLength(0);
  });

  it("preserva a edição pendente quando o replay falha", async () => {
    const view = await renderApp();
    offlineState.online = false;
    await act(async () => { await view.app.updateExpense("trip-1", "expense-1", expensePayload()); });
    dbErrors.expenses_update = "RLS bloqueou";
    offlineState.online = true;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(sharedMocks.toastMock).toHaveBeenCalledWith(expect.objectContaining({title:"Sincronização parcial"})));
    expect(offlineState.queue).toHaveLength(1);
    expect(view.app.pendingExpenseChanges).toHaveLength(1);
    expect(dbState.expenses[0].value).toBe(100);
  });

  it("updateExpense com erro do Supabase mostra toast de erro", async () => {
    dbErrors.expenses_update = "RLS bloqueou";
    const originalValue = (dbState.expenses.find((e) => e.id === "expense-1") as Row)?.value;
    const { app, unmount } = await renderApp();
    await app.updateExpense("trip-1", "expense-1", { ...expensePayload(), value: 999 });
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
    const expense = dbState.expenses.find((e) => e.id === "expense-1") as Row;
    expect(expense.value).toBe(originalValue);
    unmount();
  });

  it("updateExpense sucesso atualiza e mostra toast", async () => {
    const { app, unmount } = await renderApp();
    await app.updateExpense("trip-1", "expense-1", { ...expensePayload(), value: 200 });
    const expense = dbState.expenses.find((e) => e.id === "expense-1") as Row;
    expect(expense.value).toBe(200);
    expect(sharedMocks.toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Despesa atualizada" }),
    );
    unmount();
  });
});

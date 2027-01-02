import type { PersonalExpenseSaveResult } from "@/context/app-context";
import { persistReceipt } from "@/lib/receiptStorage";
import { isExpenseChange, PendingExpenseChangeError } from "@/lib/pendingExpenseChanges";
import { useCallback } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { AppData, Expense, PersonalExpense } from "@/types";
import {
  isOnline,
  addToOfflineQueue,
  getOfflineQueue,
} from "@/lib/offlineQueue";
import {
  getNumericWarnings,
  validatePositiveNumber,
} from "@/lib/fieldValidation";
import {
  confirmOperationalWrite,
  showOperationalFailure,
} from "@/lib/operationalFeedback";
import {
  showActionSuccess,
  showActionError,
  showOfflineSaved,
  showWarnings,
} from "./helpers";

function validateExpenseValue(value: number, label: string): boolean {
  const validation = validatePositiveNumber(value, label);
  if (!validation.isValid) {
    showActionError("Não foi possível salvar agora", validation.message);
    return false;
  }
  return true;
}

async function handleExpenseDelete(
  type: string,
  payload: Record<string, unknown>,
  offlineTitle: string,
  failureTitle: string,
  table: "expenses" | "personal_expenses",
  id: string,
  fetchData: () => Promise<void>,
  userId: string | undefined,
) {
  if (!isOnline()) {
    await addToOfflineQueue({ type, payload }, userId);
    showOfflineSaved(offlineTitle);
    return;
  }
  if (!userId) throw new Error("Usuário não autenticado. Faça login novamente.");
  try {
    await confirmOperationalWrite(
      supabase.from(table).delete().eq("user_id", userId).eq("id", id).select("id"),
    );
  } catch {
    showOperationalFailure(failureTitle);
    return;
  }
  await fetchData();
}

function rejectPendingExpense(id: string, userId: string | undefined) {
  if (getOfflineQueue(userId).some(action => (isExpenseChange(action.type) || action.type === "addExpense") && action.payload.id === id)) {
    showActionError("Despesa pendente", "Aguarde a sincronização antes de alterar esta despesa novamente.");
    throw new PendingExpenseChangeError();
  }
}

async function queueExpenseChange(
  type: "updateExpense" | "deleteExpense", payload: Record<string, unknown>, userId: string | undefined,
) {
  try {
    await addToOfflineQueue({ type, payload }, userId);
  } catch (error) {
    if (error instanceof PendingExpenseChangeError) {
      showActionError("Despesa pendente", error.message);
    } else {
      showOperationalFailure("Não foi possível salvar a alteração offline");
    }
    throw error;
  }
}

interface ExpenseMutationsParams {
  user: User | null;
  data: AppData;
  fetchData: (options?: { throwOnError?: boolean }) => Promise<void>;
}

export function useExpenseMutations({ user, data, fetchData }: ExpenseMutationsParams) {
  const addExpense = useCallback(
    async (tripId: string, e: Omit<Expense, "id" | "tripId">) => {
      if (!user) throw new Error("Usuário não autenticado. Faça login novamente.");

      if (!validateExpenseValue(e.value, "Valor da despesa")) return;
      showWarnings(getNumericWarnings({ totalValue: e.value }));

      if (!isOnline()) {
        try {
          await addToOfflineQueue({
            type: "addExpense",
            payload: {
              trip_id: tripId,
              category: e.category,
              description: e.description,
              value: e.value,
              date: e.date,
              receipt_url: e.receiptUrl || null,
            },
          }, user?.id);
        } catch (error) {
          showOperationalFailure("Não foi possível salvar a despesa offline");
          throw error;
        }
        showOfflineSaved("Despesa salva");
        return;
      }

      let receipt: string | null;
      try {
        receipt = await persistReceipt(e.receiptUrl, user.id);
      } catch {
        showOperationalFailure("Não foi possível confirmar o comprovante");
        throw new Error("Não foi possível confirmar o comprovante.");
      }
      const { error: addExpenseError } = await supabase.from("expenses").insert({
        trip_id: tripId,
        user_id: user.id,
        category: e.category,
        description: e.description,
        value: e.value,
        date: e.date,
        receipt_url: receipt,
      });
      if (addExpenseError) {
        showOperationalFailure("Não foi possível salvar a despesa");
        if (e.receiptUrl) throw new Error("Não foi possível confirmar a despesa.");
        return;
      }
      await fetchData();
      showActionSuccess("Despesa salva");
    },
    [user, fetchData],
  );

  const deleteExpense = useCallback(
    async (_tripId: string, expenseId: string) => {
      if (!isOnline()) {
        await queueExpenseChange("deleteExpense", { id: expenseId }, user?.id);
        showOfflineSaved("Despesa excluída");
        return;
      }
      rejectPendingExpense(expenseId, user?.id);
      await handleExpenseDelete(
        "deleteExpense",
        { id: expenseId },
        "Despesa excluída",
        "Não foi possível excluir a despesa",
        "expenses",
        expenseId,
        fetchData,
        user?.id,
      );
    },
    [fetchData, user],
  );

  const updateExpense = useCallback(
    async (
      _tripId: string,
      expenseId: string,
      e: Omit<Expense, "id" | "tripId">,
    ) => {
      if (!validateExpenseValue(e.value, "Valor da despesa")) return;
      showWarnings(getNumericWarnings({ totalValue: e.value }));

      if (!isOnline()) {
        await queueExpenseChange("updateExpense", {
          id: expenseId,
          category: e.category,
          description: e.description,
          value: e.value,
          date: e.date,
          receipt_url: e.receiptUrl || null,
        }, user?.id);
        showOfflineSaved("Despesa atualizada");
        return;
      }

      rejectPendingExpense(expenseId, user?.id);
      if (!user) throw new Error("Usuário não autenticado. Faça login novamente.");
      let receipt: string | null;
      try {
        receipt = await persistReceipt(e.receiptUrl, user.id);
      } catch {
        showOperationalFailure("Não foi possível confirmar o comprovante");
        throw new Error("Não foi possível confirmar o comprovante.");
      }
      try {
        await confirmOperationalWrite(
          supabase
            .from("expenses")
            .update({
              category: e.category,
              description: e.description,
              value: e.value,
              date: e.date,
              receipt_url: receipt,
            })
            .eq("id", expenseId)
            .eq("user_id", user.id)
            .eq("trip_id", _tripId)
            .select("id"),
        );
      } catch {
        showOperationalFailure("Não foi possível atualizar a despesa");
        if (e.receiptUrl) throw new Error("Não foi possível confirmar a despesa.");
        return;
      }
      await fetchData();
      showActionSuccess("Despesa atualizada");
    },
    [fetchData, user],
  );

  const addPersonalExpense = useCallback(
    async (tripId: string, e: Omit<PersonalExpense, "id" | "tripId">): Promise<PersonalExpenseSaveResult> => {
      if (!user) throw new Error("Usuário não autenticado. Faça login novamente.");

      if (!validateExpenseValue(e.value, "Valor do gasto pessoal")) return "invalid";
      showWarnings(getNumericWarnings({ totalValue: e.value }));

      if (!isOnline()) {
        await addToOfflineQueue({
          type: "addPersonalExpense",
          payload: {
            trip_id: tripId,
            category: e.category,
            description: e.description,
            value: e.value,
            date: e.date,
          },
        }, user?.id);
        showOfflineSaved("Gasto pessoal salvo");
        return "queued";
      }

      const { error: addPersonalExpenseError } = await supabase.from("personal_expenses").insert({
        trip_id: tripId,
        user_id: user.id,
        category: e.category,
        description: e.description,
        value: e.value,
        date: e.date,
      });
      // O diário mantém o aviso e o acesso ao suporte junto do rascunho.
      if (addPersonalExpenseError) return "unconfirmed";
      await fetchData();
      showActionSuccess("Gasto pessoal salvo");
      return "saved";
    },
    [user, fetchData],
  );

  const deletePersonalExpense = useCallback(
    async (_tripId: string, id: string) => {
      await handleExpenseDelete(
        "deletePersonalExpense",
        { id },
        "Gasto pessoal removido",
        "Não foi possível excluir o gasto pessoal",
        "personal_expenses",
        id,
        fetchData,
        user?.id,
      );
    },
    [fetchData, user],
  );

  const updatePersonalExpense = useCallback(
    async (
      _tripId: string,
      id: string,
      e: Omit<PersonalExpense, "id" | "tripId">,
    ) => {
      if (!validateExpenseValue(e.value, "Valor do gasto pessoal")) return;
      showWarnings(getNumericWarnings({ totalValue: e.value }));

      if (!isOnline()) {
        await addToOfflineQueue({
          type: "updatePersonalExpense",
          payload: {
            id: id,
            category: e.category,
            description: e.description,
            value: e.value,
            date: e.date,
          },
        }, user?.id);
        showOfflineSaved("Gasto pessoal atualizado");
        return;
      }

      if (!user) throw new Error("Usuário não autenticado. Faça login novamente.");
      try {
        await confirmOperationalWrite(
          supabase
            .from("personal_expenses")
            .update({
              category: e.category,
              description: e.description,
              value: e.value,
              date: e.date,
            })
            .eq("id", id)
            .eq("user_id", user.id)
            .eq("trip_id", _tripId)
            .select("id"),
        );
      } catch {
        showOperationalFailure("Não foi possível atualizar o gasto pessoal");
        return;
      }
      await fetchData();
    },
    [fetchData, user],
  );

  const clearHistory = useCallback(async () => {
    const finishedTripIds = data.trips
      .filter((t) => t.status === "finished")
      .map((t) => t.id);
    if (finishedTripIds.length === 0) return;
    const { error } = await supabase.from("trips").delete().in("id", finishedTripIds);
    if (error) {
      showActionError(
        "Não foi possível limpar o histórico",
        error.message || "Falha ao excluir viagens finalizadas.",
      );
      return;
    }
    await fetchData();
  }, [data.trips, fetchData]);

  return {
    addExpense,
    updateExpense,
    deleteExpense,
    addPersonalExpense,
    updatePersonalExpense,
    deletePersonalExpense,
    clearHistory,
  };
}
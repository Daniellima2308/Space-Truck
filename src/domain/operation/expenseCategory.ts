import type { ExpenseCategory } from "@/types";

/**
 * Sugere a categoria pela descrição da despesa. Regra pura de domínio:
 * o formulário só consome a sugestão e o motorista confirma no select.
 * Sem palavra conhecida, devolve "" — nunca chuta categoria sozinho.
 */
export function suggestExpenseCategory(
  text: string,
): ExpenseCategory | "" {
  const normalized = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (/pedagio|praca/.test(normalized)) return "pedagio";
  if (/comida|almoco|janta|lanche|restaurante|marmita|cafe/.test(normalized))
    return "alimentacao";
  if (/hotel|pernoite|pousada/.test(normalized)) return "hospedagem";
  if (/estacionamento/.test(normalized)) return "estacionamento";
  if (/multa/.test(normalized)) return "multa";
  if (/oficina|pneu|oleo|manutencao|borracharia/.test(normalized))
    return "manutencao";
  return "";
}

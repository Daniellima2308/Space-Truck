/**
 * Carregamento das tabelas do motorista fora do contexto React
 * (burndown qualidade, opção B). A consulta paginada é a mesma que
 * vivia no AppContext.
 */
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/pagination";

/**
 * Paginado: o PostgREST corta em 1.000 linhas em silêncio e o
 * histórico inteiro do motorista precisa carregar.
 */
export type UserDataTable =
  | "vehicles"
  | "trips"
  | "freights"
  | "fuelings"
  | "expenses"
  | "maintenance_services"
  | "personal_expenses";

export function loadUserTable(
  table: UserDataTable,
  userId: string,
  ascending: boolean,
): Promise<Record<string, unknown>[]> {
  return fetchAllRows<Record<string, unknown>>(
    (from, to) =>
      supabase
        .from(table)
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending })
        .order("id", { ascending: true })
        .range(from, to) as never,
  );
}

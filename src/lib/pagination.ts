/**
 * O PostgREST corta qualquer consulta em 1.000 linhas em silêncio.
 * Quem carrega histórico inteiro (viagens, fretes, abastecimentos)
 * precisa paginar com range(), senão o motorista antigo perde dado
 * sem nenhum aviso.
 */
export const PAGE_SIZE = 1000;

export async function fetchAllRows<T>(
  buildPage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message?: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await buildPage(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message || "Falha ao carregar dados.");
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

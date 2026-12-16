-- Trava do rateio de combustível: um abastecimento gera no máximo uma
-- despesa de rateio por viagem. Sem isso, dois recálculos ao mesmo tempo
-- (apagar e recriar) podiam duplicar o custo rateado em silêncio.
-- Com o índice, a segunda inserção falha e o recálculo entra na fila de
-- novo, em vez de gravar duplicado.

-- Limpa duplicatas antigas mantendo a mais antiga de cada par.
DELETE FROM public.expenses e
USING public.expenses dup
WHERE e.source_fueling_id IS NOT NULL
  AND e.category = 'combustivel_rateio'
  AND dup.source_fueling_id = e.source_fueling_id
  AND dup.trip_id = e.trip_id
  AND dup.category = 'combustivel_rateio'
  AND (dup.created_at, dup.id) < (e.created_at, e.id);

CREATE UNIQUE INDEX IF NOT EXISTS expenses_rateio_unico_idx
  ON public.expenses (source_fueling_id, trip_id)
  WHERE source_fueling_id IS NOT NULL AND category = 'combustivel_rateio';

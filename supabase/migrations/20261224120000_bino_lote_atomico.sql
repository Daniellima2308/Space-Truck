-- Bino: confirmar e desfazer lote de lançamentos de forma atômica.
--
-- Confirmar grava de 1 a 5 itens (o cartão do aplicativo monta de 2
-- a 5) numa transação só, com a viagem travada: ou entra o lote
-- inteiro, ou não entra nada. A chave de cada item é o id do
-- registro, então repetir a confirmação reconhece o que já entrou
-- e insere só o que faltava, sem duplicar. Conflito de id com outro
-- usuário ou outra viagem derruba a transação inteira.
--
-- Desfazer apaga só registro do próprio usuário, ignora o que já
-- sumiu ou foi removido na mão, limpa o rateio ligado aos
-- abastecimentos removidos e avisa se média e rateio precisam de
-- recálculo pelo aplicativo, com a viagem e o veículo envolvidos.
--
-- SECURITY INVOKER: roda com o JWT do usuário, RLS manda em todas
-- as tabelas. Nada de service role, nada de dado de outro usuário.

CREATE OR REPLACE FUNCTION public.bino_confirm_batch(
  p_batch_id uuid,
  p_trip_id uuid,
  p_items jsonb,
  p_require_existing boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_trip_status text;
  v_trip_found boolean := false;
  v_item jsonb;
  v_row jsonb;
  v_table text;
  v_id uuid;
  v_existing_count integer := 0;
  v_inserted_count integer := 0;
  v_row_count integer;
  v_freight_status text;
  v_records jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  IF p_batch_id IS NULL OR p_trip_id IS NULL
     OR p_require_existing IS NULL THEN
    RAISE EXCEPTION 'lote_invalido' USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) < 1
     OR jsonb_array_length(p_items) > 5 THEN
    RAISE EXCEPTION 'lote_invalido' USING ERRCODE = '22023';
  END IF;

  -- Validação básica de cada item antes de travar ou gravar: tabela
  -- conhecida, linha do próprio usuário e da viagem do lote, ids
  -- únicos e diferentes da chave do lote, valores lançáveis.
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_items) AS item
    WHERE jsonb_typeof(item) <> 'object'
       OR (item ->> 'table') IS NULL
       OR (item ->> 'table') NOT IN ('expenses', 'fuelings', 'freights')
       OR jsonb_typeof(item -> 'row') <> 'object'
       OR (item -> 'row' ->> 'id') !~
            '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       OR (CASE
              WHEN (item -> 'row' ->> 'id') ~
                '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
              THEN (item -> 'row' ->> 'id')::uuid = p_batch_id
              ELSE false
            END)
       OR lower(item -> 'row' ->> 'trip_id') IS DISTINCT FROM p_trip_id::text
       OR lower(item -> 'row' ->> 'user_id') IS DISTINCT FROM v_uid::text
  ) THEN
    RAISE EXCEPTION 'lote_invalido' USING ERRCODE = '22023';
  END IF;
  IF (
    SELECT count(DISTINCT lower(item -> 'row' ->> 'id'))
    FROM jsonb_array_elements(p_items) AS item
  ) <> jsonb_array_length(p_items) THEN
    RAISE EXCEPTION 'lote_invalido' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_table := v_item ->> 'table';
    v_row := v_item -> 'row';
    IF v_table = 'expenses' THEN
      IF (v_row ->> 'category') NOT IN (
           'manutencao', 'pedagio', 'estacionamento', 'alimentacao',
           'hospedagem', 'multa', 'combustivel_rateio', 'outros'
         )
         OR coalesce(btrim(v_row ->> 'description'), '') = ''
         OR jsonb_typeof(v_row -> 'value') <> 'number'
         OR (v_row ->> 'value')::double precision <= 0
         OR (v_row ->> 'value')::double precision > 1000000
         OR (CASE
            WHEN (v_row ->> 'date') ~
              '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$'
            THEN substring(v_row ->> 'date' from 9 for 2)::integer >
              extract(day FROM (
                pg_catalog.make_date(
                  substring(v_row ->> 'date' from 1 for 4)::integer,
                  substring(v_row ->> 'date' from 6 for 2)::integer,
                  1
                ) + interval '1 month' - interval '1 day'
              ))::integer
            ELSE true
          END)
      THEN
        RAISE EXCEPTION 'lote_invalido' USING ERRCODE = '22023';
      END IF;
    ELSIF v_table = 'fuelings' THEN
      IF coalesce(btrim(v_row ->> 'station'), '') = ''
         OR jsonb_typeof(v_row -> 'total_value') <> 'number'
         OR (v_row ->> 'total_value')::double precision <= 0
         OR (v_row ->> 'total_value')::double precision > 1000000
         OR jsonb_typeof(v_row -> 'liters') <> 'number'
         OR (v_row ->> 'liters')::double precision < 0
         OR (v_row ->> 'liters')::double precision > 10000
         OR jsonb_typeof(v_row -> 'price_per_liter') <> 'number'
         OR (v_row ->> 'price_per_liter')::double precision < 0
         OR jsonb_typeof(v_row -> 'km_current') <> 'number'
         OR (v_row ->> 'km_current')::double precision <= 0
         OR (v_row ->> 'km_current')::double precision > 9999999
         OR jsonb_typeof(v_row -> 'full_tank') <> 'boolean'
         OR jsonb_typeof(v_row -> 'average') <> 'number'
         OR (v_row ->> 'average')::double precision < 0
         OR (CASE
            WHEN (v_row ->> 'date') ~
              '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$'
            THEN substring(v_row ->> 'date' from 9 for 2)::integer >
              extract(day FROM (
                pg_catalog.make_date(
                  substring(v_row ->> 'date' from 1 for 4)::integer,
                  substring(v_row ->> 'date' from 6 for 2)::integer,
                  1
                ) + interval '1 month' - interval '1 day'
              ))::integer
            ELSE true
          END)
      THEN
        RAISE EXCEPTION 'lote_invalido' USING ERRCODE = '22023';
      END IF;
    ELSE
      IF coalesce(btrim(v_row ->> 'origin'), '') = ''
         OR coalesce(btrim(v_row ->> 'destination'), '') = ''
         OR jsonb_typeof(v_row -> 'gross_value') <> 'number'
         OR (v_row ->> 'gross_value')::double precision <= 0
         OR (v_row ->> 'gross_value')::double precision > 1000000
         OR jsonb_typeof(v_row -> 'km_initial') <> 'number'
         OR (v_row ->> 'km_initial')::double precision < 0
         OR jsonb_typeof(v_row -> 'commission_percent') <> 'number'
         OR (v_row ->> 'commission_percent')::double precision < 0
         OR (v_row ->> 'commission_percent')::double precision > 100
         OR jsonb_typeof(v_row -> 'commission_value') <> 'number'
         OR (v_row ->> 'commission_value')::double precision < 0
         OR (v_row ->> 'commission_value')::double precision >
            (v_row ->> 'gross_value')::double precision
      THEN
        RAISE EXCEPTION 'lote_invalido' USING ERRCODE = '22023';
      END IF;
    END IF;
  END LOOP;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'table', item ->> 'table',
        'id', (item -> 'row' ->> 'id')::uuid
      )
      ORDER BY ord
    ),
    '[]'::jsonb
  )
  INTO v_records
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS items(item, ord);

  -- Mesma confirmação repetida ao mesmo tempo serializa aqui; a
  -- trava da viagem serializa com encerrar, confirmar único e
  -- desfazer lote da mesma viagem.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_batch_id::text, 0)
  );
  SELECT t.status INTO v_trip_status
  FROM public.trips AS t
  WHERE t.id = p_trip_id AND t.user_id = v_uid
  FOR UPDATE;
  v_trip_found := FOUND;

  -- Classifica o que já existe: mesmo id, mesmo usuário, mesma
  -- viagem e mesma tabela é a confirmação anterior. Mesmo id em
  -- outra viagem ou outra tabela é conflito, sem gravar o resto.
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_table := v_item ->> 'table';
    v_id := (v_item -> 'row' ->> 'id')::uuid;
    IF EXISTS (
      SELECT 1 FROM public.expenses
      WHERE id = v_id AND user_id = v_uid
        AND (v_table <> 'expenses' OR trip_id <> p_trip_id)
    ) OR EXISTS (
      SELECT 1 FROM public.fuelings
      WHERE id = v_id AND user_id = v_uid
        AND (v_table <> 'fuelings' OR trip_id <> p_trip_id)
    ) OR EXISTS (
      SELECT 1 FROM public.freights
      WHERE id = v_id AND user_id = v_uid
        AND (v_table <> 'freights' OR trip_id <> p_trip_id)
    ) THEN
      RETURN jsonb_build_object(
        'outcome', 'conflict',
        'records', v_records,
        'batch_id', p_batch_id,
        'trip_id', p_trip_id
      );
    END IF;
    -- Mesmo id com valor diferente não é repetição idempotente:
    -- é cartão antigo/corrigido disputando o mesmo item. Recusa
    -- antes de inserir qualquer outro item do lote.
    IF (v_table = 'expenses' AND EXISTS (
          SELECT 1 FROM public.expenses AS e
          WHERE e.id = v_id AND e.user_id = v_uid
            AND e.trip_id = p_trip_id
            AND (
              e.category IS DISTINCT FROM (v_item -> 'row' ->> 'category')
              OR e.description IS DISTINCT FROM
                (v_item -> 'row' ->> 'description')
              OR e.value IS DISTINCT FROM
                (v_item -> 'row' ->> 'value')::double precision
              OR e.date IS DISTINCT FROM (v_item -> 'row' ->> 'date')
            )
        ))
       OR (v_table = 'fuelings' AND EXISTS (
          SELECT 1 FROM public.fuelings AS f
          WHERE f.id = v_id AND f.user_id = v_uid
            AND f.trip_id = p_trip_id
            AND (
              f.station IS DISTINCT FROM (v_item -> 'row' ->> 'station')
              OR f.total_value IS DISTINCT FROM
                (v_item -> 'row' ->> 'total_value')::double precision
              OR f.liters IS DISTINCT FROM
                (v_item -> 'row' ->> 'liters')::double precision
              OR f.km_current IS DISTINCT FROM
                (v_item -> 'row' ->> 'km_current')::double precision
              OR f.full_tank IS DISTINCT FROM
                (v_item -> 'row' ->> 'full_tank')::boolean
              OR f.date IS DISTINCT FROM (v_item -> 'row' ->> 'date')
            )
        ))
       OR (v_table = 'freights' AND EXISTS (
          SELECT 1 FROM public.freights AS fr
          WHERE fr.id = v_id AND fr.user_id = v_uid
            AND fr.trip_id = p_trip_id
            AND (
              fr.origin IS DISTINCT FROM (v_item -> 'row' ->> 'origin')
              OR fr.destination IS DISTINCT FROM
                (v_item -> 'row' ->> 'destination')
              OR fr.gross_value IS DISTINCT FROM
                (v_item -> 'row' ->> 'gross_value')::double precision
            )
        )) THEN
      RETURN jsonb_build_object(
        'outcome', 'conflict',
        'records', v_records,
        'batch_id', p_batch_id,
        'trip_id', p_trip_id
      );
    END IF;
    IF (v_table = 'expenses' AND EXISTS (
          SELECT 1 FROM public.expenses
          WHERE id = v_id AND user_id = v_uid AND trip_id = p_trip_id
        ))
       OR (v_table = 'fuelings' AND EXISTS (
          SELECT 1 FROM public.fuelings
          WHERE id = v_id AND user_id = v_uid AND trip_id = p_trip_id
        ))
       OR (v_table = 'freights' AND EXISTS (
          SELECT 1 FROM public.freights
          WHERE id = v_id AND user_id = v_uid AND trip_id = p_trip_id
        )) THEN
      v_existing_count := v_existing_count + 1;
    END IF;
  END LOOP;

  IF NOT v_trip_found THEN
    -- Viagem sumiu ou nunca foi dele: lote inteiro já gravado
    -- recupera o resultado; qualquer item faltando recusa tudo.
    IF v_existing_count = jsonb_array_length(p_items) THEN
      RETURN jsonb_build_object(
        'outcome', 'already_saved',
        'records', v_records,
        'inserted_count', 0,
        'already_saved_count', v_existing_count,
        'batch_id', p_batch_id,
        'trip_id', p_trip_id
      );
    END IF;
    RETURN jsonb_build_object(
      'outcome', 'trip_not_found',
      'records', v_records,
      'batch_id', p_batch_id,
      'trip_id', p_trip_id
    );
  END IF;

  IF v_trip_status <> 'open' THEN
    IF v_existing_count = jsonb_array_length(p_items) THEN
      RETURN jsonb_build_object(
        'outcome', 'already_saved',
        'records', v_records,
        'inserted_count', 0,
        'already_saved_count', v_existing_count,
        'batch_id', p_batch_id,
        'trip_id', p_trip_id
      );
    END IF;
    RETURN jsonb_build_object(
      'outcome', 'trip_closed',
      'records', v_records,
      'batch_id', p_batch_id,
      'trip_id', p_trip_id
    );
  END IF;

  IF v_existing_count = jsonb_array_length(p_items) THEN
    RETURN jsonb_build_object(
      'outcome', 'already_saved',
      'records', v_records,
      'inserted_count', 0,
      'already_saved_count', v_existing_count,
      'batch_id', p_batch_id,
      'trip_id', p_trip_id
    );
  END IF;

  -- Cartão substituído só recupera lote já gravado por inteiro;
  -- nunca completa item faltando com valor antigo.
  IF p_require_existing THEN
    RETURN jsonb_build_object(
      'outcome', 'conflict',
      'records', v_records,
      'batch_id', p_batch_id,
      'trip_id', p_trip_id
    );
  END IF;

  -- Insere só os que faltam, na ordem do lote. Frete decide o
  -- status um a um sob a trava: o primeiro trecho em andamento ou
  -- planejado segura os seguintes como planejados.
  FOR v_item IN
    SELECT value
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS item(value, ord)
    ORDER BY ord
  LOOP
    v_table := v_item ->> 'table';
    v_row := v_item -> 'row';
    v_id := (v_row ->> 'id')::uuid;

    IF v_table = 'expenses' THEN
      INSERT INTO public.expenses (
        id, trip_id, user_id, category, description, value, date
      )
      VALUES (
        v_id, p_trip_id, v_uid,
        v_row ->> 'category',
        v_row ->> 'description',
        (v_row ->> 'value')::double precision,
        v_row ->> 'date'
      )
      ON CONFLICT (id) DO NOTHING;
    ELSIF v_table = 'fuelings' THEN
      INSERT INTO public.fuelings (
        id, trip_id, user_id, station, total_value, liters,
        price_per_liter, km_current, full_tank, average, date
      )
      VALUES (
        v_id, p_trip_id, v_uid,
        v_row ->> 'station',
        (v_row ->> 'total_value')::double precision,
        (v_row ->> 'liters')::double precision,
        (v_row ->> 'price_per_liter')::double precision,
        (v_row ->> 'km_current')::double precision,
        (v_row ->> 'full_tank')::boolean,
        (v_row ->> 'average')::double precision,
        v_row ->> 'date'
      )
      ON CONFLICT (id) DO NOTHING;
    ELSE
      SELECT CASE
        WHEN EXISTS (
          SELECT 1 FROM public.freights
          WHERE trip_id = p_trip_id AND user_id = v_uid
            AND status IN ('in_progress', 'planned')
        ) THEN 'planned'
        ELSE 'in_progress'
      END INTO v_freight_status;

      INSERT INTO public.freights (
        id, trip_id, user_id, origin, destination, km_initial,
        km_final, gross_value, commission_percent, commission_value,
        status
      )
      VALUES (
        v_id, p_trip_id, v_uid,
        v_row ->> 'origin',
        v_row ->> 'destination',
        (v_row ->> 'km_initial')::double precision,
        0,
        (v_row ->> 'gross_value')::double precision,
        (v_row ->> 'commission_percent')::double precision,
        (v_row ->> 'commission_value')::double precision,
        v_freight_status
      )
      ON CONFLICT (id) DO NOTHING;
    END IF;

    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    IF v_row_count = 1 THEN
      v_inserted_count := v_inserted_count + 1;
    ELSIF NOT (
      (v_table = 'expenses' AND EXISTS (
        SELECT 1 FROM public.expenses
        WHERE id = v_id AND user_id = v_uid AND trip_id = p_trip_id
      ))
      OR (v_table = 'fuelings' AND EXISTS (
        SELECT 1 FROM public.fuelings
        WHERE id = v_id AND user_id = v_uid AND trip_id = p_trip_id
      ))
      OR (v_table = 'freights' AND EXISTS (
        SELECT 1 FROM public.freights
        WHERE id = v_id AND user_id = v_uid AND trip_id = p_trip_id
      ))
    ) THEN
      -- Id ocupado fora do alcance da leitura (outra conta): a
      -- exceção derruba a transação e nenhum item do lote entra.
      RAISE EXCEPTION 'conflito_lancamento' USING ERRCODE = '23505';
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'outcome', 'inserted',
    'records', v_records,
    'inserted_count', v_inserted_count,
    'already_saved_count', v_existing_count,
    'batch_id', p_batch_id,
    'trip_id', p_trip_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bino_confirm_batch(uuid, uuid, jsonb, boolean)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bino_confirm_batch(uuid, uuid, jsonb, boolean)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.bino_undo_batch(
  p_records jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_existing jsonb := '[]'::jsonb;
  v_removed_records jsonb := '[]'::jsonb;
  v_trip_ids jsonb := '[]'::jsonb;
  v_vehicle_ids jsonb := '[]'::jsonb;
  v_trip_id uuid;
  v_vehicle_id uuid;
  v_removed integer := 0;
  v_rateio_removed integer := 0;
  v_needs_reprocess boolean := false;
  v_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  IF p_records IS NULL OR jsonb_typeof(p_records) <> 'array'
     OR jsonb_array_length(p_records) < 1
     OR jsonb_array_length(p_records) > 5 THEN
    RAISE EXCEPTION 'registro_invalido' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_records) AS record
    WHERE jsonb_typeof(record) <> 'object'
       OR (record ->> 'table') IS NULL
       OR (record ->> 'table') NOT IN ('expenses', 'fuelings', 'freights')
       OR (record ->> 'id') !~
            '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  ) THEN
    RAISE EXCEPTION 'registro_invalido' USING ERRCODE = '22023';
  END IF;
  IF (
    SELECT count(
      DISTINCT (record ->> 'table') || ':' || lower(record ->> 'id')
    )
    FROM jsonb_array_elements(p_records) AS record
  ) <> jsonb_array_length(p_records) THEN
    RAISE EXCEPTION 'registro_invalido' USING ERRCODE = '22023';
  END IF;

  -- Trava as viagens dos registros que existem, em ordem fixa:
  -- desfazer serializa com confirmar e encerrar da mesma viagem.
  PERFORM t.id
  FROM public.trips AS t
  WHERE t.user_id = v_uid
    AND t.id IN (
      SELECT e.trip_id FROM public.expenses AS e
      WHERE e.user_id = v_uid AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_records) AS record
        WHERE record ->> 'table' = 'expenses'
          AND (record ->> 'id')::uuid = e.id
      )
      UNION
      SELECT f.trip_id FROM public.fuelings AS f
      WHERE f.user_id = v_uid AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_records) AS record
        WHERE record ->> 'table' = 'fuelings'
          AND (record ->> 'id')::uuid = f.id
      )
      UNION
      SELECT fr.trip_id FROM public.freights AS fr
      WHERE fr.user_id = v_uid AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_records) AS record
        WHERE record ->> 'table' = 'freights'
          AND (record ->> 'id')::uuid = fr.id
      )
    )
  ORDER BY t.id
  FOR UPDATE;

  -- Fotografa o que ainda existe do próprio usuário, já sob a
  -- trava. Registro ausente, removido na mão ou de outra conta é
  -- ignorado; registro alterado continua sendo item do lote e sai
  -- pelo id.
  SELECT coalesce(jsonb_agg(existing ORDER BY (existing ->> 'ord')::integer), '[]'::jsonb)
  INTO v_existing
  FROM (
    SELECT jsonb_build_object(
      'ord', item.ord,
      'table', item.record ->> 'table',
      'id', (item.record ->> 'id')::uuid,
      'trip_id', coalesce(e.trip_id, f.trip_id, fr.trip_id)
    ) AS existing
    FROM jsonb_array_elements(p_records)
      WITH ORDINALITY AS item(record, ord)
    LEFT JOIN public.expenses AS e
      ON item.record ->> 'table' = 'expenses'
     AND e.id = (item.record ->> 'id')::uuid
     AND e.user_id = v_uid
    LEFT JOIN public.fuelings AS f
      ON item.record ->> 'table' = 'fuelings'
     AND f.id = (item.record ->> 'id')::uuid
     AND f.user_id = v_uid
    LEFT JOIN public.freights AS fr
      ON item.record ->> 'table' = 'freights'
     AND fr.id = (item.record ->> 'id')::uuid
     AND fr.user_id = v_uid
    WHERE coalesce(e.id, f.id, fr.id) IS NOT NULL
  ) AS found;

  SELECT
    coalesce(jsonb_agg(DISTINCT trip_id), '[]'::jsonb),
    CASE WHEN count(DISTINCT trip_id) = 1
      THEN (array_agg(DISTINCT trip_id))[1] END
  INTO v_trip_ids, v_trip_id
  FROM (
    SELECT (existing ->> 'trip_id')::uuid AS trip_id
    FROM jsonb_array_elements(v_existing) AS existing
  ) AS trips;

  SELECT
    coalesce(jsonb_agg(DISTINCT t.vehicle_id), '[]'::jsonb),
    CASE WHEN count(DISTINCT t.vehicle_id) = 1
      THEN (array_agg(DISTINCT t.vehicle_id))[1] END
  INTO v_vehicle_ids, v_vehicle_id
  FROM public.trips AS t
  WHERE t.user_id = v_uid
    AND t.id IN (
      SELECT (existing ->> 'trip_id')::uuid
      FROM jsonb_array_elements(v_existing) AS existing
    );

  v_needs_reprocess := EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_existing) AS existing
    WHERE existing ->> 'table' IN ('fuelings', 'freights')
  );

  -- Rateio ligado aos abastecimentos do lote sai junto, antes do
  -- abastecimento: nenhum custo rateado órfão sobra em outra
  -- viagem. A média e o rateio dos que ficam são recalculados
  -- pelo aplicativo, avisado por needs_reprocess.
  DELETE FROM public.expenses AS e
  WHERE e.user_id = v_uid
    AND e.source_fueling_id IN (
      SELECT (existing ->> 'id')::uuid
      FROM jsonb_array_elements(v_existing) AS existing
      WHERE existing ->> 'table' = 'fuelings'
    );
  GET DIAGNOSTICS v_rateio_removed = ROW_COUNT;

  DELETE FROM public.expenses AS e
  WHERE e.user_id = v_uid
    AND e.id IN (
      SELECT (existing ->> 'id')::uuid
      FROM jsonb_array_elements(v_existing) AS existing
      WHERE existing ->> 'table' = 'expenses'
    );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  v_removed := v_removed + v_count;

  DELETE FROM public.fuelings AS f
  WHERE f.user_id = v_uid
    AND f.id IN (
      SELECT (existing ->> 'id')::uuid
      FROM jsonb_array_elements(v_existing) AS existing
      WHERE existing ->> 'table' = 'fuelings'
    );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  v_removed := v_removed + v_count;

  DELETE FROM public.freights AS fr
  WHERE fr.user_id = v_uid
    AND fr.id IN (
      SELECT (existing ->> 'id')::uuid
      FROM jsonb_array_elements(v_existing) AS existing
      WHERE existing ->> 'table' = 'freights'
    );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  v_removed := v_removed + v_count;

  -- O que existia na fotografia sob a trava saiu nesta transação
  -- (o rateio pode ter removido uma despesa original antes da
  -- exclusão por tabela, sem mudar o total do lote).
  v_removed := jsonb_array_length(v_existing);

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'table', existing ->> 'table',
        'id', (existing ->> 'id')::uuid
      )
      ORDER BY (existing ->> 'ord')::integer
    ),
    '[]'::jsonb
  )
  INTO v_removed_records
  FROM jsonb_array_elements(v_existing) AS existing;

  RETURN jsonb_build_object(
    'outcome', CASE WHEN v_removed = 0 THEN 'already_undone' ELSE 'undone' END,
    'removed', v_removed,
    'already_undone', v_removed = 0,
    'removed_records', v_removed_records,
    'rateio_removed', v_rateio_removed,
    'needs_reprocess', v_needs_reprocess AND v_removed > 0,
    'trip_id', v_trip_id,
    'vehicle_id', v_vehicle_id,
    'trip_ids', v_trip_ids,
    'vehicle_ids', v_vehicle_ids
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bino_undo_batch(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bino_undo_batch(jsonb) TO authenticated;

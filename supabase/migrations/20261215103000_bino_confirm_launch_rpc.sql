-- Bino: confirmar lançamento com a viagem travada na mesma transação.
--
-- Antes, a Edge Function lia a viagem como "open" e depois inseria
-- via PostgREST: encerrar a viagem em outra aba entre a leitura e a
-- inserção deixava o lançamento entrar depois do encerramento.
-- Aqui a linha da viagem é travada (FOR UPDATE, mesmo lock do
-- finish_trip), o status é conferido e a inserção acontece na
-- mesma transação: ou entra com a viagem aberta, ou é recusado.
--
-- Repetição exata (mesmo id = idempotencyKey, mesmo usuário)
-- devolve already_saved mesmo se a viagem já fechou: recupera a
-- confirmação cuja resposta se perdeu, sem gravar de novo.
-- Status do frete também é calculado aqui dentro, sob o lock:
-- primeiro trecho in_progress, seguintes planned (regra do app).
--
-- SECURITY INVOKER: roda com o JWT do usuário, RLS manda em todas
-- as tabelas. Nada de service role, nada de dado de outro usuário:
-- p_row.user_id precisa ser o próprio auth.uid().

CREATE OR REPLACE FUNCTION public.bino_confirm_launch(
  p_table text,
  p_row jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_id uuid;
  v_trip_id uuid;
  v_trip_status text;
  v_inserted integer;
  v_freight_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  IF p_table NOT IN ('expenses', 'fuelings', 'freights') THEN
    RAISE EXCEPTION 'tabela_invalida' USING ERRCODE = '22023';
  END IF;
  IF p_row IS NULL OR jsonb_typeof(p_row) <> 'object' THEN
    RAISE EXCEPTION 'linha_invalida' USING ERRCODE = '22023';
  END IF;

  v_id := (p_row ->> 'id')::uuid;
  v_trip_id := (p_row ->> 'trip_id')::uuid;
  IF (p_row ->> 'user_id')::uuid IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'usuario_invalido' USING ERRCODE = '42501';
  END IF;

  -- Trava a viagem do próprio usuário: serializa com o
  -- encerramento (finish_trip trava a mesma linha).
  SELECT t.status INTO v_trip_status
  FROM public.trips AS t
  WHERE t.id = v_trip_id AND t.user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    -- Viagem sumiu (ou nunca foi dele): se o registro exato já
    -- existe, a confirmação anterior gravou — recupera.
    IF EXISTS (
      SELECT 1 FROM public.expenses WHERE id = v_id AND user_id = v_uid
    ) OR EXISTS (
      SELECT 1 FROM public.fuelings WHERE id = v_id AND user_id = v_uid
    ) OR EXISTS (
      SELECT 1 FROM public.freights WHERE id = v_id AND user_id = v_uid
    ) THEN
      RETURN jsonb_build_object('outcome', 'already_saved');
    END IF;
    RETURN jsonb_build_object('outcome', 'trip_not_found');
  END IF;

  IF v_trip_status <> 'open' THEN
    -- Fechou depois de gravar: repetição exata recupera o
    -- resultado; lançamento novo em viagem encerrada é recusado.
    IF p_table = 'expenses' AND EXISTS (
      SELECT 1 FROM public.expenses WHERE id = v_id AND user_id = v_uid
    ) THEN
      RETURN jsonb_build_object('outcome', 'already_saved');
    END IF;
    IF p_table = 'fuelings' AND EXISTS (
      SELECT 1 FROM public.fuelings WHERE id = v_id AND user_id = v_uid
    ) THEN
      RETURN jsonb_build_object('outcome', 'already_saved');
    END IF;
    IF p_table = 'freights' AND EXISTS (
      SELECT 1 FROM public.freights WHERE id = v_id AND user_id = v_uid
    ) THEN
      RETURN jsonb_build_object('outcome', 'already_saved');
    END IF;
    RETURN jsonb_build_object('outcome', 'trip_closed');
  END IF;

  IF p_table = 'expenses' THEN
    INSERT INTO public.expenses (id, trip_id, user_id, category, description, value, date)
    VALUES (
      v_id, v_trip_id, v_uid,
      p_row ->> 'category',
      p_row ->> 'description',
      (p_row ->> 'value')::double precision,
      p_row ->> 'date'
    )
    ON CONFLICT (id) DO NOTHING;
  ELSIF p_table = 'fuelings' THEN
    INSERT INTO public.fuelings (
      id, trip_id, user_id, station, total_value, liters,
      price_per_liter, km_current, full_tank, average, date
    )
    VALUES (
      v_id, v_trip_id, v_uid,
      p_row ->> 'station',
      (p_row ->> 'total_value')::double precision,
      (p_row ->> 'liters')::double precision,
      (p_row ->> 'price_per_liter')::double precision,
      (p_row ->> 'km_current')::double precision,
      COALESCE((p_row ->> 'full_tank')::boolean, false),
      (p_row ->> 'average')::double precision,
      p_row ->> 'date'
    )
    ON CONFLICT (id) DO NOTHING;
  ELSE
    -- Regra do app sob o lock da viagem: já havendo trecho em
    -- andamento ou planejado, o novo entra planejado.
    SELECT CASE
      WHEN EXISTS (
        SELECT 1 FROM public.freights
        WHERE trip_id = v_trip_id AND user_id = v_uid
          AND status IN ('in_progress', 'planned')
      ) THEN 'planned'
      ELSE 'in_progress'
    END INTO v_freight_status;

    INSERT INTO public.freights (
      id, trip_id, user_id, origin, destination, km_initial, km_final,
      gross_value, commission_percent, commission_value, status
    )
    VALUES (
      v_id, v_trip_id, v_uid,
      p_row ->> 'origin',
      p_row ->> 'destination',
      (p_row ->> 'km_initial')::double precision,
      (p_row ->> 'km_final')::double precision,
      (p_row ->> 'gross_value')::double precision,
      (p_row ->> 'commission_percent')::double precision,
      (p_row ->> 'commission_value')::double precision,
      v_freight_status
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 1 THEN
    RETURN jsonb_build_object('outcome', 'inserted');
  END IF;

  -- Conflito de id: se o registro é do próprio usuário, é a
  -- repetição da mesma confirmação; senão, conflito seco sem
  -- vazar nada de outra conta.
  IF p_table = 'expenses' AND EXISTS (
    SELECT 1 FROM public.expenses WHERE id = v_id AND user_id = v_uid
  ) THEN
    RETURN jsonb_build_object('outcome', 'already_saved');
  END IF;
  IF p_table = 'fuelings' AND EXISTS (
    SELECT 1 FROM public.fuelings WHERE id = v_id AND user_id = v_uid
  ) THEN
    RETURN jsonb_build_object('outcome', 'already_saved');
  END IF;
  IF p_table = 'freights' AND EXISTS (
    SELECT 1 FROM public.freights WHERE id = v_id AND user_id = v_uid
  ) THEN
    RETURN jsonb_build_object('outcome', 'already_saved');
  END IF;
  RETURN jsonb_build_object('outcome', 'conflict');
END;
$$;

REVOKE ALL ON FUNCTION public.bino_confirm_launch(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bino_confirm_launch(text, jsonb) TO authenticated;

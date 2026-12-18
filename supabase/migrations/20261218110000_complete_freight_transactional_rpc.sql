-- Fatia 1 da #245: conclusão de frete + promoção do próximo trecho em uma
-- única transação idempotente, reusando a role restrita da finish_trip.
-- Antes, o cliente fazia até 3 gravações soltas (concluir, escolher o
-- próximo, promover): resposta perdida ou corrida entre dispositivos podia
-- deixar dois trechos em andamento ou concluir sem promover.
BEGIN;

GRANT SELECT (created_at) ON public.freights TO st245_finish_writer;

CREATE TABLE private.freight_operation_receipts (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  operation_id uuid NOT NULL,
  input jsonb NOT NULL,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, operation_id)
);

ALTER TABLE private.freight_operation_receipts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "freight_writer_owns_receipts"
  ON private.freight_operation_receipts FOR ALL TO st245_finish_writer
  USING (private.current_auth_uid() = user_id)
  WITH CHECK (private.current_auth_uid() = user_id);

REVOKE ALL ON private.freight_operation_receipts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT (user_id, operation_id, input, result)
  ON private.freight_operation_receipts TO st245_finish_writer;
GRANT INSERT (user_id, operation_id, input)
  ON private.freight_operation_receipts TO st245_finish_writer;
GRANT UPDATE (result)
  ON private.freight_operation_receipts TO st245_finish_writer;

CREATE FUNCTION public.complete_and_promote_freight(
  p_operation_id uuid,
  p_trip_id uuid,
  p_freight_id uuid,
  p_promote_next boolean,
  p_promotion_target_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  owner_id uuid := private.current_auth_uid();
  input_value jsonb;
  receipt_input jsonb;
  receipt_result jsonb;
  trip_status text;
  freight_status text;
  target_id uuid;
  target_status text;
  other_active_id uuid;
  affected_rows integer;
  result_value jsonb;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;

  IF p_operation_id IS NULL OR p_trip_id IS NULL OR p_freight_id IS NULL
     OR p_promote_next IS NULL
     OR (p_promotion_target_id IS NOT NULL AND p_promotion_target_id = p_freight_id)
     OR (p_promotion_target_id IS NOT NULL AND NOT p_promote_next)
  THEN
    RAISE EXCEPTION 'validation_failed' USING ERRCODE = '22023';
  END IF;

  input_value := jsonb_build_object(
    'operation_type', 'complete_and_promote_freight',
    'trip_id', p_trip_id,
    'freight_id', p_freight_id,
    'promote_next', p_promote_next,
    'promotion_target_id', p_promotion_target_id
  );

  INSERT INTO private.freight_operation_receipts(user_id, operation_id, input)
  VALUES (owner_id, p_operation_id, input_value)
  ON CONFLICT (user_id, operation_id) DO NOTHING;

  IF NOT FOUND THEN
    SELECT input, result INTO receipt_input, receipt_result
    FROM private.freight_operation_receipts
    WHERE user_id = owner_id AND operation_id = p_operation_id
    FOR UPDATE;

    IF NOT FOUND
       OR receipt_input IS DISTINCT FROM input_value
       OR receipt_result IS NULL
    THEN
      RAISE EXCEPTION 'operation_conflict' USING ERRCODE = 'P0001';
    END IF;

    RETURN receipt_result;
  END IF;

  -- Ordem de locks compartilhada: viagem -> fretes em ordem estável.
  SELECT t.status INTO trip_status
  FROM public.trips AS t
  WHERE t.id = p_trip_id AND t.user_id = owner_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;

  IF trip_status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'trip_state_conflict' USING ERRCODE = 'P0001';
  END IF;

  -- Trava todos os fretes da viagem: sem isso, dois dispositivos poderiam
  -- promover trechos diferentes ao mesmo tempo.
  PERFORM f.id
  FROM public.freights AS f
  WHERE f.trip_id = p_trip_id AND f.user_id = owner_id
  ORDER BY f.id
  FOR UPDATE;

  SELECT f.status INTO freight_status
  FROM public.freights AS f
  WHERE f.id = p_freight_id AND f.trip_id = p_trip_id AND f.user_id = owner_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;

  -- 'completed' é replay/recuperação de tentativa anterior: não regredir,
  -- apenas garantir a promoção pedida. Outro estado é conflito explícito.
  IF freight_status NOT IN ('in_progress', 'completed') THEN
    RAISE EXCEPTION 'freight_state_conflict' USING ERRCODE = 'P0001';
  END IF;

  IF freight_status = 'in_progress' THEN
    UPDATE public.freights
    SET status = 'completed'
    WHERE id = p_freight_id AND trip_id = p_trip_id
      AND user_id = owner_id AND status = 'in_progress';

    GET DIAGNOSTICS affected_rows = ROW_COUNT;
    IF affected_rows <> 1 THEN
      RAISE EXCEPTION 'freight_write_failed' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  target_id := NULL;

  IF p_promote_next THEN
    IF p_promotion_target_id IS NOT NULL THEN
      SELECT f.status INTO target_status
      FROM public.freights AS f
      WHERE f.id = p_promotion_target_id AND f.trip_id = p_trip_id
        AND f.user_id = owner_id;

      IF NOT FOUND THEN
        -- Destino sumiu: conclusão vale, nenhum outro trecho é promovido
        -- no lugar (mesma regra do replay offline atual).
        target_id := NULL;
      ELSIF target_status = 'planned' THEN
        target_id := p_promotion_target_id;
      ELSIF target_status IN ('in_progress', 'completed') THEN
        target_id := p_promotion_target_id;
      ELSE
        RAISE EXCEPTION 'freight_state_conflict' USING ERRCODE = 'P0001';
      END IF;
    ELSE
      SELECT f.id INTO target_id
      FROM public.freights AS f
      WHERE f.trip_id = p_trip_id AND f.user_id = owner_id
        AND f.status = 'planned'
      ORDER BY f.created_at ASC, f.id ASC
      LIMIT 1;
    END IF;

    IF target_id IS NOT NULL THEN
      SELECT f.status INTO target_status
      FROM public.freights AS f
      WHERE f.id = target_id AND f.trip_id = p_trip_id AND f.user_id = owner_id;

      IF target_status = 'planned' THEN
        SELECT f.id INTO other_active_id
        FROM public.freights AS f
        WHERE f.trip_id = p_trip_id AND f.user_id = owner_id
          AND f.status = 'in_progress' AND f.id <> target_id
        LIMIT 1;

        IF other_active_id IS NOT NULL THEN
          RAISE EXCEPTION 'active_freight_conflict' USING ERRCODE = 'P0001';
        END IF;

        UPDATE public.freights
        SET status = 'in_progress'
        WHERE id = target_id AND trip_id = p_trip_id
          AND user_id = owner_id AND status = 'planned';

        GET DIAGNOSTICS affected_rows = ROW_COUNT;
        IF affected_rows <> 1 THEN
          RAISE EXCEPTION 'freight_write_failed' USING ERRCODE = 'P0001';
        END IF;
      END IF;
    END IF;
  END IF;

  result_value := jsonb_build_object(
    'status', 'applied',
    'trip_id', p_trip_id,
    'freight_id', p_freight_id,
    'promoted_freight_id', target_id
  );

  UPDATE private.freight_operation_receipts
  SET result = result_value
  WHERE user_id = owner_id AND operation_id = p_operation_id;

  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows <> 1 THEN
    RAISE EXCEPTION 'receipt_write_failed' USING ERRCODE = 'P0001';
  END IF;

  RETURN result_value;
END
$function$;

GRANT CREATE ON SCHEMA public TO st245_finish_writer;
GRANT st245_finish_writer TO CURRENT_USER WITH SET TRUE;
ALTER FUNCTION public.complete_and_promote_freight(uuid, uuid, uuid, boolean, uuid)
  OWNER TO st245_finish_writer;

SET ROLE st245_finish_writer;
REVOKE ALL ON FUNCTION public.complete_and_promote_freight(uuid, uuid, uuid, boolean, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.complete_and_promote_freight(uuid, uuid, uuid, boolean, uuid)
  TO authenticated;
RESET ROLE;

REVOKE CREATE ON SCHEMA public FROM st245_finish_writer;
REVOKE st245_finish_writer FROM CURRENT_USER;

COMMIT;

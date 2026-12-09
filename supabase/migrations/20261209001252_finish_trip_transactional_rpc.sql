-- Encerramento transacional de viagem (B-7/B-8).
-- A migration apenas prepara o contrato; não revoga DML legado nem é aplicada nesta PR.
BEGIN;

ALTER TABLE public.trips
  ADD COLUMN st245_revision bigint NOT NULL DEFAULT 0;

ALTER TABLE public.vehicles
  ADD COLUMN st245_revision bigint NOT NULL DEFAULT 0;

CREATE ROLE st245_finish_writer
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;

CREATE SCHEMA private AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public, private TO st245_finish_writer;

-- A role da função não recebe USAGE em auth. Este helper, de escopo mínimo,
-- lê o uid do JWT como postgres e só pode ser executado pela role restrita.
CREATE FUNCTION private.current_auth_uid()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
  SELECT auth.uid()
$function$;

REVOKE ALL ON FUNCTION private.current_auth_uid() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_auth_uid() TO st245_finish_writer;

-- A role dedicada não deve herdar a política TO public que chama auth.uid()
-- (ela não tem acesso ao schema auth). Para clientes autenticados, o predicado
-- permanece idêntico; a role interna recebe políticas equivalentes via helper.
ALTER POLICY "Users can view own vehicles" ON public.vehicles TO authenticated;
ALTER POLICY "Users can update own vehicles" ON public.vehicles TO authenticated;
ALTER POLICY "Users can view own trips" ON public.trips TO authenticated;
ALTER POLICY "Users can update own trips" ON public.trips TO authenticated;
ALTER POLICY "Users can view own freights" ON public.freights TO authenticated;
ALTER POLICY "Users can update own freights" ON public.freights TO authenticated;
ALTER POLICY "Users can view own fuelings" ON public.fuelings TO authenticated;

CREATE POLICY "finish_trip_writer_select_vehicles"
  ON public.vehicles FOR SELECT TO st245_finish_writer
  USING (private.current_auth_uid() = user_id);
CREATE POLICY "finish_trip_writer_update_vehicles"
  ON public.vehicles FOR UPDATE TO st245_finish_writer
  USING (private.current_auth_uid() = user_id)
  WITH CHECK (private.current_auth_uid() = user_id);

CREATE POLICY "finish_trip_writer_select_trips"
  ON public.trips FOR SELECT TO st245_finish_writer
  USING (private.current_auth_uid() = user_id);
CREATE POLICY "finish_trip_writer_update_trips"
  ON public.trips FOR UPDATE TO st245_finish_writer
  USING (private.current_auth_uid() = user_id)
  WITH CHECK (private.current_auth_uid() = user_id);

CREATE POLICY "finish_trip_writer_select_freights"
  ON public.freights FOR SELECT TO st245_finish_writer
  USING (private.current_auth_uid() = user_id);
CREATE POLICY "finish_trip_writer_update_freights"
  ON public.freights FOR UPDATE TO st245_finish_writer
  USING (private.current_auth_uid() = user_id)
  WITH CHECK (private.current_auth_uid() = user_id);

CREATE POLICY "finish_trip_writer_select_fuelings"
  ON public.fuelings FOR SELECT TO st245_finish_writer
  USING (private.current_auth_uid() = user_id);

GRANT SELECT (id, user_id, current_km, st245_revision)
  ON public.vehicles TO st245_finish_writer;
GRANT UPDATE (current_km, st245_revision)
  ON public.vehicles TO st245_finish_writer;

GRANT SELECT (id, user_id, vehicle_id, status, estimated_distance, st245_revision)
  ON public.trips TO st245_finish_writer;
GRANT UPDATE (status, finished_at, estimated_distance, st245_revision)
  ON public.trips TO st245_finish_writer;

GRANT SELECT (id, user_id, trip_id, status, km_initial)
  ON public.freights TO st245_finish_writer;
GRANT UPDATE (status)
  ON public.freights TO st245_finish_writer;

GRANT SELECT (id, user_id, trip_id, km_current)
  ON public.fuelings TO st245_finish_writer;

CREATE TABLE private.finish_trip_receipts (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  operation_id uuid NOT NULL,
  input jsonb NOT NULL,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, operation_id)
);

ALTER TABLE private.finish_trip_receipts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "finish_trip_writer_owns_receipts"
  ON private.finish_trip_receipts FOR ALL TO st245_finish_writer
  USING (private.current_auth_uid() = user_id)
  WITH CHECK (private.current_auth_uid() = user_id);

REVOKE ALL ON private.finish_trip_receipts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT (user_id, operation_id, input, result)
  ON private.finish_trip_receipts TO st245_finish_writer;
GRANT INSERT (user_id, operation_id, input)
  ON private.finish_trip_receipts TO st245_finish_writer;
GRANT UPDATE (result)
  ON private.finish_trip_receipts TO st245_finish_writer;

CREATE FUNCTION public.finish_trip(
  p_operation_id uuid,
  p_trip_id uuid,
  p_expected_trip_revision bigint,
  p_expected_vehicle_revision bigint,
  p_expected_vehicle_km double precision,
  p_expected_trip_distance double precision,
  p_final_trip_distance double precision,
  p_finished_at timestamptz,
  p_expected_start_km double precision,
  p_expected_max_km double precision,
  p_arrival_km double precision,
  p_active_freight_id uuid,
  p_planned_freight_ids uuid[]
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
  vehicle_id_value uuid;
  vehicle_row record;
  trip_row record;
  normalized_planned_ids uuid[];
  actual_planned_ids uuid[];
  actual_active_ids uuid[];
  expected_active_ids uuid[];
  actual_start_km double precision;
  checkpoint_max_km double precision;
  actual_max_km double precision;
  final_distance double precision;
  freight_count integer;
  affected_rows integer;
  result_value jsonb;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;

  IF p_operation_id IS NULL
     OR p_trip_id IS NULL
     OR p_expected_trip_revision IS NULL OR p_expected_trip_revision < 0
     OR p_expected_vehicle_revision IS NULL OR p_expected_vehicle_revision < 0
     OR p_expected_vehicle_km IS NULL
     OR NOT (p_expected_vehicle_km >= 0 AND p_expected_vehicle_km <= 1000000000)
     OR p_expected_trip_distance IS NULL
     OR NOT (p_expected_trip_distance >= 0 AND p_expected_trip_distance <= 1000000000)
     OR p_final_trip_distance IS NULL
     OR NOT (p_final_trip_distance >= 0 AND p_final_trip_distance <= 1000000000)
     OR p_finished_at IS NULL
     OR (p_expected_start_km IS NOT NULL
         AND NOT (p_expected_start_km >= 0 AND p_expected_start_km <= 1000000000))
     OR p_expected_max_km IS NULL
     OR NOT (p_expected_max_km >= 0 AND p_expected_max_km <= 1000000000)
     OR (p_arrival_km IS NOT NULL
         AND NOT (p_arrival_km > 0 AND p_arrival_km <= 1000000000))
     OR p_planned_freight_ids IS NULL
     OR array_position(p_planned_freight_ids, NULL::uuid) IS NOT NULL
  THEN
    RAISE EXCEPTION 'validation_failed' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT planned_id ORDER BY planned_id), ARRAY[]::uuid[])
    INTO normalized_planned_ids
  FROM unnest(p_planned_freight_ids) AS planned(planned_id);

  input_value := jsonb_build_object(
    'operation_type', 'finish_trip',
    'trip_id', p_trip_id,
    'trip_revision', p_expected_trip_revision,
    'vehicle_revision', p_expected_vehicle_revision,
    'vehicle_km', p_expected_vehicle_km,
    'trip_distance', p_expected_trip_distance,
    'final_trip_distance', p_final_trip_distance,
    'finished_at', p_finished_at,
    'start_km', p_expected_start_km,
    'max_km', p_expected_max_km,
    'arrival_km', p_arrival_km,
    'active_freight_id', p_active_freight_id,
    'planned_freight_ids', to_jsonb(normalized_planned_ids)
  );

  INSERT INTO private.finish_trip_receipts(user_id, operation_id, input)
  VALUES (owner_id, p_operation_id, input_value)
  ON CONFLICT (user_id, operation_id) DO NOTHING;

  IF NOT FOUND THEN
    SELECT input, result
      INTO receipt_input, receipt_result
    FROM private.finish_trip_receipts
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

  -- Ordem de locks compartilhada com as operações transacionais seguintes:
  -- veículo -> viagem -> fretes em ordem estável.
  SELECT t.vehicle_id
    INTO vehicle_id_value
  FROM public.trips AS t
  WHERE t.id = p_trip_id AND t.user_id = owner_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT v.id, v.user_id, v.current_km, v.st245_revision
    INTO vehicle_row
  FROM public.vehicles AS v
  WHERE v.id = vehicle_id_value AND v.user_id = owner_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT t.id, t.user_id, t.vehicle_id, t.status,
         t.estimated_distance, t.st245_revision
    INTO trip_row
  FROM public.trips AS t
  WHERE t.id = p_trip_id AND t.user_id = owner_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;

  IF trip_row.vehicle_id IS DISTINCT FROM vehicle_row.id
     OR trip_row.status IS DISTINCT FROM 'open'
     OR trip_row.st245_revision IS DISTINCT FROM p_expected_trip_revision
     OR vehicle_row.st245_revision IS DISTINCT FROM p_expected_vehicle_revision
     OR vehicle_row.current_km IS DISTINCT FROM p_expected_vehicle_km
     OR trip_row.estimated_distance IS DISTINCT FROM p_expected_trip_distance
  THEN
    RAISE EXCEPTION 'revision_conflict' USING ERRCODE = 'P0001';
  END IF;

  PERFORM f.id
  FROM public.freights AS f
  WHERE f.trip_id = p_trip_id AND f.user_id = owner_id
  ORDER BY f.id
  FOR UPDATE;

  SELECT count(*)::integer
    INTO freight_count
  FROM public.freights AS f
  WHERE f.trip_id = p_trip_id AND f.user_id = owner_id;

  IF freight_count = 0 THEN
    RAISE EXCEPTION 'trip_has_no_freights' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(array_agg(f.id ORDER BY f.id), ARRAY[]::uuid[])
    INTO actual_planned_ids
  FROM public.freights AS f
  WHERE f.trip_id = p_trip_id AND f.user_id = owner_id AND f.status = 'planned';

  IF actual_planned_ids IS DISTINCT FROM normalized_planned_ids THEN
    RAISE EXCEPTION 'planned_freight_conflict' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(array_agg(f.id ORDER BY f.id), ARRAY[]::uuid[])
    INTO actual_active_ids
  FROM public.freights AS f
  WHERE f.trip_id = p_trip_id AND f.user_id = owner_id AND f.status = 'in_progress';

  expected_active_ids := CASE
    WHEN p_active_freight_id IS NULL THEN ARRAY[]::uuid[]
    ELSE ARRAY[p_active_freight_id]
  END;

  IF actual_active_ids IS DISTINCT FROM expected_active_ids THEN
    RAISE EXCEPTION 'active_freight_conflict' USING ERRCODE = 'P0001';
  END IF;

  -- Checkpoints usam as mesmas fontes e filtros do cliente: abastecimentos e
  -- fretes em andamento/concluídos. Não bloqueamos fuelings aqui para evitar
  -- inversão de lock com o escritor legado; divergência de snapshot aborta.
  SELECT
    min(checkpoint.km) FILTER (WHERE checkpoint.km >= 0 AND checkpoint.km <= 1000000000),
    max(checkpoint.km) FILTER (WHERE checkpoint.km >= 0 AND checkpoint.km <= 1000000000)
  INTO actual_start_km, checkpoint_max_km
  FROM (
    SELECT fu.km_current AS km
    FROM public.fuelings AS fu
    WHERE fu.trip_id = p_trip_id AND fu.user_id = owner_id
    UNION ALL
    SELECT f.km_initial AS km
    FROM public.freights AS f
    WHERE f.trip_id = p_trip_id AND f.user_id = owner_id
      AND f.status IN ('in_progress', 'completed')
  ) AS checkpoint;

  actual_max_km := GREATEST(vehicle_row.current_km, COALESCE(checkpoint_max_km, 0));

  IF actual_start_km IS DISTINCT FROM p_expected_start_km
     OR actual_max_km IS DISTINCT FROM p_expected_max_km
  THEN
    RAISE EXCEPTION 'revision_conflict' USING ERRCODE = 'P0001';
  END IF;

  IF p_arrival_km IS NOT NULL AND p_arrival_km < actual_max_km THEN
    RAISE EXCEPTION 'invalid_odometer' USING ERRCODE = '22023';
  END IF;

  IF p_arrival_km IS NOT NULL AND actual_start_km IS NOT NULL THEN
    final_distance := GREATEST(p_arrival_km - actual_start_km, 0);
  ELSE
    final_distance := p_final_trip_distance;
  END IF;

  IF p_active_freight_id IS NOT NULL THEN
    UPDATE public.freights
    SET status = 'completed'
    WHERE id = p_active_freight_id
      AND trip_id = p_trip_id
      AND user_id = owner_id
      AND status = 'in_progress';

    GET DIAGNOSTICS affected_rows = ROW_COUNT;
    IF affected_rows <> 1 THEN
      RAISE EXCEPTION 'freight_write_failed' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.trips
  SET status = 'finished',
      finished_at = p_finished_at,
      estimated_distance = final_distance,
      st245_revision = st245_revision + 1
  WHERE id = p_trip_id
    AND user_id = owner_id
    AND status = 'open'
    AND st245_revision = p_expected_trip_revision;

  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows <> 1 THEN
    RAISE EXCEPTION 'trip_write_failed' USING ERRCODE = 'P0001';
  END IF;

  IF p_arrival_km IS NOT NULL THEN
    UPDATE public.vehicles
    SET current_km = p_arrival_km,
        st245_revision = st245_revision + 1
    WHERE id = vehicle_id_value
      AND user_id = owner_id
      AND current_km = p_expected_vehicle_km
      AND st245_revision = p_expected_vehicle_revision;

    GET DIAGNOSTICS affected_rows = ROW_COUNT;
    IF affected_rows <> 1 THEN
      RAISE EXCEPTION 'vehicle_write_failed' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  result_value := jsonb_build_object(
    'status', 'applied',
    'trip_id', p_trip_id,
    'trip_revision', p_expected_trip_revision + 1,
    'vehicle_revision', p_expected_vehicle_revision + CASE WHEN p_arrival_km IS NULL THEN 0 ELSE 1 END,
    'arrival_km', p_arrival_km,
    'distance', final_distance,
    'auto_completed_freight_id', p_active_freight_id,
    'pending_planned_freight_ids', to_jsonb(normalized_planned_ids)
  );

  UPDATE private.finish_trip_receipts
  SET result = result_value
  WHERE user_id = owner_id AND operation_id = p_operation_id;

  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows <> 1 THEN
    RAISE EXCEPTION 'receipt_write_failed' USING ERRCODE = 'P0001';
  END IF;

  RETURN result_value;
END
$function$;

-- Transferência controlada do ownership para a role sem login e sem BYPASSRLS.
GRANT CREATE ON SCHEMA public TO st245_finish_writer;
GRANT st245_finish_writer TO CURRENT_USER WITH SET TRUE;
ALTER FUNCTION public.finish_trip(
  uuid, uuid, bigint, bigint, double precision, double precision,
  double precision, timestamptz, double precision, double precision,
  double precision, uuid, uuid[]
) OWNER TO st245_finish_writer;

-- Depois da transferência, o novo owner passa a ser o grantor do ACL.
-- Revogar como postgres não remove grants concedidos pelo owner anterior.
SET ROLE st245_finish_writer;
REVOKE ALL ON FUNCTION public.finish_trip(
  uuid, uuid, bigint, bigint, double precision, double precision,
  double precision, timestamptz, double precision, double precision,
  double precision, uuid, uuid[]
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.finish_trip(
  uuid, uuid, bigint, bigint, double precision, double precision,
  double precision, timestamptz, double precision, double precision,
  double precision, uuid, uuid[]
) TO authenticated;
RESET ROLE;

REVOKE CREATE ON SCHEMA public FROM st245_finish_writer;
REVOKE st245_finish_writer FROM CURRENT_USER;

COMMIT;

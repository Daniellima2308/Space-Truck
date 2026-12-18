-- Fatia 3 da #245: correção de odômetro versionada.
-- Operação distinta, condicionada à revisão e ao KM do snapshot que a
-- originou: leitura antiga nunca sobrescreve uma mais recente.
BEGIN;

CREATE TABLE private.odometer_operation_receipts (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  operation_id uuid NOT NULL,
  input jsonb NOT NULL,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, operation_id)
);

ALTER TABLE private.odometer_operation_receipts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "odometer_writer_owns_receipts"
  ON private.odometer_operation_receipts FOR ALL TO st245_finish_writer
  USING (private.current_auth_uid() = user_id)
  WITH CHECK (private.current_auth_uid() = user_id);

REVOKE ALL ON private.odometer_operation_receipts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT (user_id, operation_id, input, result)
  ON private.odometer_operation_receipts TO st245_finish_writer;
GRANT INSERT (user_id, operation_id, input)
  ON private.odometer_operation_receipts TO st245_finish_writer;
GRANT UPDATE (result)
  ON private.odometer_operation_receipts TO st245_finish_writer;

CREATE FUNCTION public.correct_vehicle_odometer(
  p_operation_id uuid,
  p_vehicle_id uuid,
  p_expected_revision bigint,
  p_expected_km double precision,
  p_new_km double precision,
  p_allow_decrease boolean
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
  vehicle_row record;
  affected_rows integer;
  result_value jsonb;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;

  IF p_operation_id IS NULL
     OR p_vehicle_id IS NULL
     OR p_expected_revision IS NULL OR p_expected_revision < 0
     OR p_expected_km IS NULL
     OR NOT (p_expected_km >= 0 AND p_expected_km <= 1000000000)
     OR p_new_km IS NULL
     OR NOT (p_new_km >= 0 AND p_new_km <= 1000000000)
     OR p_allow_decrease IS NULL
  THEN
    RAISE EXCEPTION 'validation_failed' USING ERRCODE = '22023';
  END IF;

  input_value := jsonb_build_object(
    'operation_type', 'correct_vehicle_odometer',
    'vehicle_id', p_vehicle_id,
    'expected_revision', p_expected_revision,
    'expected_km', p_expected_km,
    'new_km', p_new_km,
    'allow_decrease', p_allow_decrease
  );

  INSERT INTO private.odometer_operation_receipts(user_id, operation_id, input)
  VALUES (owner_id, p_operation_id, input_value)
  ON CONFLICT (user_id, operation_id) DO NOTHING;

  IF NOT FOUND THEN
    SELECT input, result INTO receipt_input, receipt_result
    FROM private.odometer_operation_receipts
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

  SELECT v.id, v.user_id, v.current_km, v.st245_revision
    INTO vehicle_row
  FROM public.vehicles AS v
  WHERE v.id = p_vehicle_id AND v.user_id = owner_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;

  IF vehicle_row.st245_revision IS DISTINCT FROM p_expected_revision
     OR vehicle_row.current_km IS DISTINCT FROM p_expected_km
  THEN
    RAISE EXCEPTION 'revision_conflict' USING ERRCODE = 'P0001';
  END IF;

  IF NOT p_allow_decrease AND p_new_km < vehicle_row.current_km THEN
    RAISE EXCEPTION 'odometer_decrease_not_allowed' USING ERRCODE = 'P0001';
  END IF;

  IF p_new_km = vehicle_row.current_km THEN
    result_value := jsonb_build_object(
      'status', 'applied',
      'vehicle_id', p_vehicle_id,
      'revision', vehicle_row.st245_revision,
      'current_km', vehicle_row.current_km
    );
  ELSE
    UPDATE public.vehicles
    SET current_km = p_new_km,
        st245_revision = st245_revision + 1
    WHERE id = p_vehicle_id
      AND user_id = owner_id
      AND current_km = p_expected_km
      AND st245_revision = p_expected_revision;

    GET DIAGNOSTICS affected_rows = ROW_COUNT;
    IF affected_rows <> 1 THEN
      RAISE EXCEPTION 'revision_conflict' USING ERRCODE = 'P0001';
    END IF;

    result_value := jsonb_build_object(
      'status', 'applied',
      'vehicle_id', p_vehicle_id,
      'revision', p_expected_revision + 1,
      'current_km', p_new_km
    );
  END IF;

  UPDATE private.odometer_operation_receipts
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
ALTER FUNCTION public.correct_vehicle_odometer(uuid, uuid, bigint, double precision, double precision, boolean)
  OWNER TO st245_finish_writer;

SET ROLE st245_finish_writer;
REVOKE ALL ON FUNCTION public.correct_vehicle_odometer(uuid, uuid, bigint, double precision, double precision, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.correct_vehicle_odometer(uuid, uuid, bigint, double precision, double precision, boolean)
  TO authenticated;
RESET ROLE;

REVOKE CREATE ON SCHEMA public FROM st245_finish_writer;
REVOKE st245_finish_writer FROM CURRENT_USER;

COMMIT;

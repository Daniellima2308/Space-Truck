-- Exclusivamente laboratório descartável; não é migration.
-- Compatibilidade parcial: cadastro não operacional permanece editável.
-- Avanço de KM usa o mesmo lock, revisão e recibo do encerramento.
BEGIN;
GRANT UPDATE (brand, model, year, plate) ON public.vehicles TO authenticated;

CREATE FUNCTION st245_lab.advance_km(
  p_operation uuid, p_vehicle uuid, p_revision bigint, p_km double precision
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE
  owner_id uuid := auth.uid();
  input_value jsonb;
  receipt st245_lab.receipts%ROWTYPE;
  vehicle_row public.vehicles%ROWTYPE;
  result_value jsonb;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE='42501'; END IF;
  IF p_operation IS NULL OR p_vehicle IS NULL OR p_revision IS NULL OR p_km IS NULL
    OR NOT (p_km > 0 AND p_km <= 1000000000) THEN
    RAISE EXCEPTION 'validation_failed' USING ERRCODE='22023';
  END IF;
  input_value := jsonb_build_array('advance_km', p_vehicle, p_revision, p_km);
  INSERT INTO st245_lab.receipts(user_id,operation_id,input)
    VALUES(owner_id,p_operation,input_value) ON CONFLICT (user_id,operation_id) DO NOTHING;
  IF NOT FOUND THEN
    SELECT * INTO STRICT receipt FROM st245_lab.receipts
      WHERE user_id=owner_id AND operation_id=p_operation FOR UPDATE;
    IF receipt.input IS DISTINCT FROM input_value OR receipt.result IS NULL THEN
      RAISE EXCEPTION 'operation_conflict' USING ERRCODE='P0001';
    END IF;
    RETURN receipt.result;
  END IF;
  SELECT * INTO vehicle_row FROM public.vehicles WHERE id=p_vehicle AND user_id=owner_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE='42501'; END IF;
  IF vehicle_row.st245_revision <> p_revision THEN
    RAISE EXCEPTION 'revision_conflict' USING ERRCODE='P0001';
  END IF;
  IF p_km < vehicle_row.current_km THEN
    RAISE EXCEPTION 'invalid_odometer' USING ERRCODE='22023';
  END IF;
  UPDATE public.vehicles SET current_km=p_km,st245_revision=st245_revision+1
    WHERE id=p_vehicle AND user_id=owner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'vehicle_write_failed'; END IF;
  result_value := jsonb_build_object('status','applied','vehicle_id',p_vehicle,
    'current_km',p_km,'vehicle_revision',p_revision+1);
  UPDATE st245_lab.receipts SET result=result_value WHERE user_id=owner_id AND operation_id=p_operation;
  IF NOT FOUND THEN RAISE EXCEPTION 'receipt_write_failed'; END IF;
  RETURN result_value;
END
$fn$;
REVOKE ALL ON FUNCTION st245_lab.advance_km(uuid,uuid,bigint,double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION st245_lab.advance_km(uuid,uuid,bigint,double precision) TO authenticated;
GRANT CREATE ON SCHEMA st245_lab TO st245_finish_writer;
GRANT st245_finish_writer TO CURRENT_USER WITH SET TRUE;
ALTER FUNCTION st245_lab.advance_km(uuid,uuid,bigint,double precision) OWNER TO st245_finish_writer;
REVOKE CREATE ON SCHEMA st245_lab FROM st245_finish_writer;
REVOKE st245_finish_writer FROM CURRENT_USER;

INSERT INTO public.vehicles(id,user_id,brand,model,year,plate,current_km)
SELECT ('24700000-0000-4000-8000-0000000000'||i)::uuid,
  '24700000-0000-4000-8000-000000000001'::uuid,
  'Teste','Lab',2020,'LAB00'||i,1000 FROM generate_series(17,19) i;
INSERT INTO public.trips(id,user_id,vehicle_id,status)
SELECT ('24700000-0000-4000-8000-0000000000'||i)::uuid,v.user_id,v.id,'open'
FROM generate_series(27,29) i JOIN public.vehicles v ON v.id=('24700000-0000-4000-8000-0000000000'||(i-10))::uuid;
INSERT INTO public.freights(id,user_id,trip_id,origin,destination,status,km_initial)
SELECT ('24700000-0000-4000-8000-0000000000'||i)::uuid,t.user_id,t.id,'A','B','in_progress',1000
FROM generate_series(37,39) i JOIN public.trips t ON t.id=('24700000-0000-4000-8000-0000000000'||(i-10))::uuid;
COMMIT;

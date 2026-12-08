-- Apenas laboratório descartável. Não aplicar como migration.
BEGIN;
CREATE FUNCTION st245_lab.finish_trip_confirmed(
  p_operation uuid, p_trip uuid, p_trip_revision bigint,
  p_vehicle_revision bigint, p_arrival double precision, p_planned uuid[]
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE
  owner_id uuid := auth.uid();
  input_value jsonb;
  receipt st245_lab.receipts%ROWTYPE;
  vehicle_id_value uuid;
  vehicle_row public.vehicles%ROWTYPE;
  trip_row public.trips%ROWTYPE;
  planned_ids uuid[];
  start_km double precision;
  max_km double precision;
  result_value jsonb;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE='42501'; END IF;
  IF p_operation IS NULL OR p_trip IS NULL OR p_trip_revision IS NULL OR p_vehicle_revision IS NULL
     OR p_planned IS NULL OR array_position(p_planned,NULL::uuid) IS NOT NULL OR p_arrival IS NULL OR NOT (p_arrival > 0 AND p_arrival <= 1000000000) THEN
    RAISE EXCEPTION 'validation_failed' USING ERRCODE='22023';
  END IF;
  SELECT COALESCE(array_agg(DISTINCT x ORDER BY x),ARRAY[]::uuid[]) INTO p_planned FROM unnest(p_planned) AS x;
  input_value := jsonb_build_array('finish_trip_confirmed', p_trip, p_trip_revision, p_vehicle_revision, p_arrival,p_planned);
  INSERT INTO st245_lab.receipts(user_id,operation_id,input)
    VALUES(owner_id,p_operation,input_value)
    ON CONFLICT (user_id,operation_id) DO NOTHING;
  IF NOT FOUND THEN
    SELECT * INTO STRICT receipt FROM st245_lab.receipts
      WHERE user_id=owner_id AND operation_id=p_operation FOR UPDATE;
    IF receipt.input IS DISTINCT FROM input_value OR receipt.result IS NULL THEN
      RAISE EXCEPTION 'operation_conflict' USING ERRCODE='P0001';
    END IF;
    RETURN receipt.result;
  END IF;

  SELECT vehicle_id INTO vehicle_id_value FROM public.trips WHERE id=p_trip AND user_id=owner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE='42501'; END IF;
  SELECT * INTO vehicle_row FROM public.vehicles WHERE id=vehicle_id_value AND user_id=owner_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE='42501'; END IF;
  SELECT * INTO trip_row FROM public.trips WHERE id=p_trip AND user_id=owner_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE='42501'; END IF;
  IF trip_row.vehicle_id IS DISTINCT FROM vehicle_row.id OR trip_row.status <> 'open'
     OR trip_row.st245_revision <> p_trip_revision OR vehicle_row.st245_revision <> p_vehicle_revision THEN
    RAISE EXCEPTION 'revision_conflict' USING ERRCODE='P0001';
  END IF;
  PERFORM id FROM public.freights WHERE trip_id=p_trip AND user_id=owner_id ORDER BY id FOR UPDATE;
  SELECT COALESCE(array_agg(id ORDER BY id),ARRAY[]::uuid[]) INTO planned_ids FROM public.freights WHERE trip_id=p_trip AND user_id=owner_id AND status='planned';
  IF planned_ids IS DISTINCT FROM p_planned THEN
    RAISE EXCEPTION 'planned_freight_conflict' USING ERRCODE='P0001';
  END IF;
  SELECT min(km_initial) FILTER (WHERE km_initial > 0), max(km_initial)
    INTO start_km,max_km FROM public.freights WHERE trip_id=p_trip AND user_id=owner_id AND status IN ('in_progress','completed');
  IF start_km IS NULL OR p_arrival < greatest(vehicle_row.current_km,max_km) THEN
    RAISE EXCEPTION 'invalid_odometer' USING ERRCODE='22023';
  END IF;

  UPDATE public.freights SET status='completed'
    WHERE trip_id=p_trip AND user_id=owner_id AND status='in_progress';
  UPDATE public.trips SET status='finished', finished_at=now(), estimated_distance=p_arrival-start_km,
    st245_revision=st245_revision+1 WHERE id=p_trip AND user_id=owner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'trip_write_failed'; END IF;
  UPDATE public.vehicles SET current_km=p_arrival,st245_revision=st245_revision+1
    WHERE id=vehicle_row.id AND user_id=owner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'vehicle_write_failed'; END IF;
  result_value := jsonb_build_object('status','applied','trip_id',p_trip,'arrival_km',p_arrival,
    'trip_revision',p_trip_revision+1,'vehicle_revision',p_vehicle_revision+1,'distance',p_arrival-start_km);
  UPDATE st245_lab.receipts SET result=result_value WHERE user_id=owner_id AND operation_id=p_operation;
  IF NOT FOUND THEN RAISE EXCEPTION 'receipt_write_failed'; END IF;
  RETURN result_value;
END
$fn$;

CREATE FUNCTION st245_lab.start_freight(
  p_operation uuid,p_trip uuid,p_freight uuid,p_trip_revision bigint,p_vehicle_revision bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE
  owner_id uuid := auth.uid();
  input_value jsonb;
  receipt st245_lab.receipts%ROWTYPE;
  vehicle_id_value uuid;
  vehicle_row public.vehicles%ROWTYPE;
  trip_row public.trips%ROWTYPE;
  result_value jsonb;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE='42501'; END IF;
  IF p_operation IS NULL OR p_trip IS NULL OR p_freight IS NULL OR p_trip_revision IS NULL OR p_vehicle_revision IS NULL
    THEN RAISE EXCEPTION 'validation_failed' USING ERRCODE='22023'; END IF;
  input_value := jsonb_build_array('start_freight',p_trip,p_freight,p_trip_revision,p_vehicle_revision);
  INSERT INTO st245_lab.receipts(user_id,operation_id,input) VALUES(owner_id,p_operation,input_value) ON CONFLICT (user_id,operation_id) DO NOTHING;
  IF NOT FOUND THEN
    SELECT * INTO STRICT receipt FROM st245_lab.receipts WHERE user_id=owner_id AND operation_id=p_operation FOR UPDATE;
    IF receipt.input IS DISTINCT FROM input_value OR receipt.result IS NULL THEN RAISE EXCEPTION 'operation_conflict' USING ERRCODE='P0001'; END IF;
    RETURN receipt.result;
  END IF;
  SELECT vehicle_id INTO vehicle_id_value FROM public.trips WHERE id=p_trip AND user_id=owner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE='42501'; END IF;
  SELECT * INTO vehicle_row FROM public.vehicles WHERE id=vehicle_id_value AND user_id=owner_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE='42501'; END IF;
  SELECT * INTO trip_row FROM public.trips WHERE id=p_trip AND user_id=owner_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE='42501'; END IF;
  IF trip_row.vehicle_id IS DISTINCT FROM vehicle_row.id OR trip_row.status <> 'open'
    OR trip_row.st245_revision <> p_trip_revision OR vehicle_row.st245_revision <> p_vehicle_revision
    THEN RAISE EXCEPTION 'revision_conflict' USING ERRCODE='P0001'; END IF;
  PERFORM id FROM public.freights WHERE trip_id=p_trip AND user_id=owner_id ORDER BY id FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.freights WHERE trip_id=p_trip AND user_id=owner_id AND status='in_progress')
    THEN RAISE EXCEPTION 'active_freight_conflict' USING ERRCODE='P0001'; END IF;
  UPDATE public.freights SET status='in_progress' WHERE id=p_freight AND trip_id=p_trip AND user_id=owner_id AND status='planned';
  IF NOT FOUND THEN RAISE EXCEPTION 'planned_freight_conflict' USING ERRCODE='P0001'; END IF;
  UPDATE public.trips SET st245_revision=st245_revision+1 WHERE id=p_trip AND user_id=owner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'trip_write_failed'; END IF;
  result_value := jsonb_build_object('status','applied','trip_id',p_trip,'freight_id',p_freight,'trip_revision',p_trip_revision+1);
  UPDATE st245_lab.receipts SET result=result_value WHERE user_id=owner_id AND operation_id=p_operation;
  IF NOT FOUND THEN RAISE EXCEPTION 'receipt_write_failed'; END IF;
  RETURN result_value;
END $fn$;
REVOKE ALL ON FUNCTION st245_lab.finish_trip_confirmed(uuid,uuid,bigint,bigint,double precision,uuid[]) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION st245_lab.start_freight(uuid,uuid,uuid,bigint,bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION st245_lab.finish_trip_confirmed(uuid,uuid,bigint,bigint,double precision,uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION st245_lab.start_freight(uuid,uuid,uuid,bigint,bigint) TO authenticated;
GRANT CREATE ON SCHEMA st245_lab TO st245_finish_writer;
GRANT st245_finish_writer TO CURRENT_USER WITH SET TRUE;
ALTER FUNCTION st245_lab.finish_trip_confirmed(uuid,uuid,bigint,bigint,double precision,uuid[]) OWNER TO st245_finish_writer;
ALTER FUNCTION st245_lab.start_freight(uuid,uuid,uuid,bigint,bigint) OWNER TO st245_finish_writer;
REVOKE CREATE ON SCHEMA st245_lab FROM st245_finish_writer;
REVOKE st245_finish_writer FROM CURRENT_USER;
INSERT INTO public.vehicles(id,user_id,brand,model,year,plate,current_km)
SELECT ('24700000-0000-4000-8000-0000000000'||i)::uuid,'24700000-0000-4000-8000-000000000001'::uuid,'Teste','Lab',2020,'LAB00'||i,1000 FROM generate_series(80,82) i;
INSERT INTO public.trips(id,user_id,vehicle_id,status)
SELECT ('24700000-0000-4000-8000-0000000000'||i)::uuid,v.user_id,v.id,'open'
FROM generate_series(83,85) i JOIN public.vehicles v ON v.id=('24700000-0000-4000-8000-0000000000'||(i-3))::uuid;
INSERT INTO public.freights(id,user_id,trip_id,origin,destination,status,km_initial)
SELECT ('24700000-0000-4000-8000-0000000000'||i)::uuid,t.user_id,t.id,'A','B','completed',1000
FROM generate_series(86,88) i JOIN public.trips t ON t.id=('24700000-0000-4000-8000-0000000000'||(i-3))::uuid;
INSERT INTO public.freights(id,user_id,trip_id,origin,destination,status,km_initial)
SELECT ('24700000-0000-4000-8000-0000000000'||i)::uuid,t.user_id,t.id,'B','C','planned',1000
FROM generate_series(89,91) i JOIN public.trips t ON t.id=('24700000-0000-4000-8000-0000000000'||(i-6))::uuid;
COMMIT;

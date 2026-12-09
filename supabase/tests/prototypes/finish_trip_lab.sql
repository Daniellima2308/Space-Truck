-- Protótipo descartável, NÃO é migration ou RPC pronta para produção.
-- Invoker e RLS: permissões diretas do cliente ainda precisam ser redesenhadas.
BEGIN;
CREATE SCHEMA st245_lab;
REVOKE ALL ON SCHEMA st245_lab FROM PUBLIC;
GRANT USAGE ON SCHEMA st245_lab TO authenticated;
ALTER TABLE public.trips ADD COLUMN st245_revision bigint NOT NULL DEFAULT 0;
ALTER TABLE public.vehicles ADD COLUMN st245_revision bigint NOT NULL DEFAULT 0;
CREATE TABLE st245_lab.receipts (
  user_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  input jsonb NOT NULL,
  result jsonb,
  PRIMARY KEY (user_id, operation_id)
);
ALTER TABLE st245_lab.receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_receipt ON st245_lab.receipts TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
REVOKE ALL ON st245_lab.receipts FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON st245_lab.receipts TO authenticated;

CREATE FUNCTION st245_lab.finish_trip(
  p_operation uuid, p_trip uuid, p_trip_revision bigint,
  p_vehicle_revision bigint, p_arrival double precision
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog
AS $fn$
DECLARE
  owner_id uuid := auth.uid();
  input_value jsonb;
  receipt st245_lab.receipts%ROWTYPE;
  vehicle_id_value uuid;
  vehicle_row public.vehicles%ROWTYPE;
  trip_row public.trips%ROWTYPE;
  start_km double precision;
  max_km double precision;
  result_value jsonb;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE='42501'; END IF;
  IF p_operation IS NULL OR p_trip IS NULL OR p_trip_revision IS NULL OR p_vehicle_revision IS NULL
     OR p_arrival IS NULL OR NOT (p_arrival > 0 AND p_arrival <= 1000000000) THEN
    RAISE EXCEPTION 'validation_failed' USING ERRCODE='22023';
  END IF;
  input_value := jsonb_build_array('finish_trip', p_trip, p_trip_revision, p_vehicle_revision, p_arrival);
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
  -- Protótipo restrito: nenhum trecho planejado; confirmação por conjunto de IDs será futura.
  IF EXISTS(SELECT 1 FROM public.freights WHERE trip_id=p_trip AND user_id=owner_id AND status='planned') THEN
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
REVOKE ALL ON FUNCTION st245_lab.finish_trip(uuid,uuid,bigint,bigint,double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION st245_lab.finish_trip(uuid,uuid,bigint,bigint,double precision) TO authenticated;

-- Fixtures sintéticas; o stack inteiro será removido ao terminar.
INSERT INTO auth.users(id,email) VALUES
  ('24700000-0000-4000-8000-000000000001','prototype-a@example.invalid'),
  ('24700000-0000-4000-8000-000000000002','prototype-b@example.invalid');
INSERT INTO public.vehicles(id,user_id,brand,model,year,plate,current_km)
SELECT ('24700000-0000-4000-8000-0000000000'||i)::uuid,
  CASE WHEN i=14 THEN '24700000-0000-4000-8000-000000000002'::uuid ELSE '24700000-0000-4000-8000-000000000001'::uuid END,
  'Teste','Lab',2020,'LAB00'||i,1000 FROM generate_series(11,14) i;
INSERT INTO public.trips(id,user_id,vehicle_id,status)
SELECT ('24700000-0000-4000-8000-0000000000'||i)::uuid,v.user_id,v.id,'open'
FROM generate_series(21,24) i JOIN public.vehicles v ON v.id=('24700000-0000-4000-8000-0000000000'||(i-10))::uuid;
INSERT INTO public.freights(id,user_id,trip_id,origin,destination,status,km_initial)
SELECT ('24700000-0000-4000-8000-0000000000'||i)::uuid,t.user_id,t.id,'A','B','in_progress',1000
FROM generate_series(31,34) i JOIN public.trips t ON t.id=('24700000-0000-4000-8000-0000000000'||(i-10))::uuid;
-- Injeção de falha por constraint local na última escrita da operação.
ALTER TABLE public.vehicles ADD CONSTRAINT st245_injected_failure CHECK (current_km <> 1777);
COMMIT;

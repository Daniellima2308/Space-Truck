-- Fatia 2 da #245: início de viagem/frete sem corrida.
--
-- Até aqui, "uma viagem aberta por veículo" era só conferência no
-- cliente (check-then-insert): dois dispositivos, ou o app e o Bino
-- ao mesmo tempo, passavam os dois e abriam duas viagens para o
-- mesmo caminhão. O índice único parcial abaixo é a garantia no
-- servidor: a segunda abertura recebe unique_violation (23505) e o
-- cliente traduz para "já possui uma viagem em andamento".
--
-- Se já existirem duplicatas em produção, a criação do índice falha
-- e a migration inteira volta atrás — nada é fechado/apagado
-- automaticamente; a duplicata precisa de decisão humana antes.
CREATE UNIQUE INDEX IF NOT EXISTS trips_single_open_per_vehicle_idx
  ON public.trips (user_id, vehicle_id)
  WHERE status = 'open';

-- Um frete em andamento por viagem já tinha índice único parcial
-- desde 2026-03-16; reafirmado aqui para a garantia ficar registrada
-- junto da fatia e para ambientes reconstruídos do zero.
CREATE UNIQUE INDEX IF NOT EXISTS freights_single_in_progress_per_trip_idx
  ON public.freights (trip_id)
  WHERE status = 'in_progress';

-- bino_open_trip: com o índice novo, uma abertura simultânea fora do
-- lock advisory (ex.: insert direto do app) pode levantar
-- unique_violation no INSERT em vez de cair no ON CONFLICT (id).
-- O desfecho continua sendo o vocabulário da função: already_saved
-- se a viagem é a própria repetição, vehicle_busy se outro caminho
-- abriu a viagem do veículo, conflict nos demais casos.
CREATE OR REPLACE FUNCTION public.bino_open_trip(
  p_id uuid,
  p_vehicle_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_existing_vehicle_id uuid;
  v_vehicle_id uuid;
  v_inserted integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL OR p_vehicle_id IS NULL THEN
    RAISE EXCEPTION 'pedido_invalido' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || p_vehicle_id::text, 0)
  );

  IF EXISTS (
    SELECT 1 FROM public.bino_undone_skill_keys
    WHERE user_id = v_uid AND skill_key = p_id
  ) THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
  END IF;

  SELECT t.vehicle_id INTO v_existing_vehicle_id
  FROM public.trips AS t
  WHERE t.id = p_id AND t.user_id = v_uid
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing_vehicle_id = p_vehicle_id THEN
      RETURN pg_catalog.jsonb_build_object('outcome', 'already_saved');
    END IF;
    RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
  END IF;

  SELECT v.id INTO v_vehicle_id
  FROM public.vehicles AS v
  WHERE v.id = p_vehicle_id AND v.user_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'vehicle_not_found');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.trips
    WHERE vehicle_id = p_vehicle_id AND user_id = v_uid
      AND status = 'open'
  ) THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'vehicle_busy');
  END IF;

  BEGIN
    INSERT INTO public.trips (id, user_id, vehicle_id, status)
    VALUES (p_id, v_uid, p_vehicle_id, 'open')
    ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN unique_violation THEN
    -- Outro caminho abriu a viagem deste veículo entre a conferência
    -- e o insert; o índice parcial recusou a segunda.
    SELECT t.vehicle_id INTO v_existing_vehicle_id
    FROM public.trips AS t
    WHERE t.id = p_id AND t.user_id = v_uid;
    IF FOUND AND v_existing_vehicle_id = p_vehicle_id THEN
      RETURN pg_catalog.jsonb_build_object('outcome', 'already_saved');
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.trips
      WHERE vehicle_id = p_vehicle_id AND user_id = v_uid
        AND status = 'open'
    ) THEN
      RETURN pg_catalog.jsonb_build_object('outcome', 'vehicle_busy');
    END IF;
    RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
  END;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 1 THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'inserted');
  END IF;

  SELECT t.vehicle_id INTO v_existing_vehicle_id
  FROM public.trips AS t
  WHERE t.id = p_id AND t.user_id = v_uid;
  IF FOUND AND v_existing_vehicle_id = p_vehicle_id THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'already_saved');
  END IF;
  RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
END;
$$;

REVOKE ALL ON FUNCTION public.bino_open_trip(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bino_open_trip(uuid, uuid) TO authenticated;

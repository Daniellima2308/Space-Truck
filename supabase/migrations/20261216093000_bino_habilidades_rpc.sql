-- Bino: abrir e desfazer viagem de forma transacional.
--
-- Antes, a Edge Function conferia e gravava em chamadas PostgREST
-- separadas (check-then-insert / check-then-delete):
--   * dois cartões diferentes confirmados ao mesmo tempo para o
--     mesmo veículo passavam os dois na trava "já tem viagem
--     aberta?" e abriam duas viagens;
--   * entre conferir "sem lançamentos" e apagar a viagem, um
--     lançamento simultâneo entrava e era apagado em cascata pelo
--     DELETE em trips.
-- Aqui conferência e gravação acontecem na mesma transação, com os
-- locks que serializam com quem grava lançamento
-- (bino_confirm_launch trava a linha da viagem FOR UPDATE).
--
-- SECURITY INVOKER: roda com o JWT do usuário, RLS manda em todas
-- as tabelas. Nada de service role, nada de dado de outro usuário:
-- tudo é filtrado pelo próprio auth.uid().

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

  -- Serializa confirmações do mesmo usuário para o mesmo veículo:
  -- o segundo cartão espera o primeiro commitar e enxerga a viagem
  -- aberta dele na conferência abaixo, em vez de passar junto.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || p_vehicle_id::text, 0)
  );

  -- Repetição exata primeiro: a viagem com essa idempotencyKey já
  -- existe e é do usuário — recupera a confirmação cuja resposta
  -- se perdeu, mesmo o veículo estando "ocupado" pela própria
  -- viagem que este cartão abriu. Mesma chave em outro veículo é
  -- conflito, não sucesso silencioso apontando pra outra viagem.
  SELECT t.vehicle_id INTO v_existing_vehicle_id
  FROM public.trips AS t
  WHERE t.id = p_id AND t.user_id = v_uid
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing_vehicle_id = p_vehicle_id THEN
      RETURN jsonb_build_object('outcome', 'already_saved');
    END IF;
    RETURN jsonb_build_object('outcome', 'conflict');
  END IF;

  -- O caminhão precisa existir e ser do usuário. FOR UPDATE também
  -- serializa com inserção direta em trips referenciando o veículo
  -- (a FK pega lock conflitante na linha do veículo).
  SELECT v.id INTO v_vehicle_id
  FROM public.vehicles AS v
  WHERE v.id = p_vehicle_id AND v.user_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'vehicle_not_found');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.trips
    WHERE vehicle_id = p_vehicle_id AND user_id = v_uid
      AND status = 'open'
  ) THEN
    RETURN jsonb_build_object('outcome', 'vehicle_busy');
  END IF;

  INSERT INTO public.trips (id, user_id, vehicle_id, status)
  VALUES (p_id, v_uid, p_vehicle_id, 'open')
  ON CONFLICT (id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 1 THEN
    RETURN jsonb_build_object('outcome', 'inserted');
  END IF;

  -- Conflito de id fora do lock advisory (mesma chave, outro
  -- veículo confirmado em paralelo, ou id de outra conta): se o
  -- registro é do usuário e do mesmo veículo, é repetição da mesma
  -- confirmação; senão, conflito seco sem vazar nada de outra conta.
  SELECT t.vehicle_id INTO v_existing_vehicle_id
  FROM public.trips AS t
  WHERE t.id = p_id AND t.user_id = v_uid;
  IF FOUND AND v_existing_vehicle_id = p_vehicle_id THEN
    RETURN jsonb_build_object('outcome', 'already_saved');
  END IF;
  RETURN jsonb_build_object('outcome', 'conflict');
END;
$$;

REVOKE ALL ON FUNCTION public.bino_open_trip(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bino_open_trip(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.bino_undo_open_trip(
  p_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL THEN
    RAISE EXCEPTION 'pedido_invalido' USING ERRCODE = '22023';
  END IF;

  -- Trava a linha da viagem: mesmo lock do bino_confirm_launch.
  -- Lançamento em andamento espera aqui; quando o desfazer
  -- commita, ele enxerga a viagem apagada e é recusado — nunca
  -- entra pra ser apagado em cascata. Lançamento que commitou
  -- antes aparece na conferência abaixo e barra o desfazer.
  SELECT t.status INTO v_status
  FROM public.trips AS t
  WHERE t.id = p_id AND t.user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    -- Idempotente: já não existe pra este usuário, já está desfeito.
    RETURN jsonb_build_object('outcome', 'already_undone');
  END IF;
  IF v_status <> 'open' THEN
    RETURN jsonb_build_object('outcome', 'trip_not_open');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.freights
    WHERE trip_id = p_id AND user_id = v_uid
  ) OR EXISTS (
    SELECT 1 FROM public.expenses
    WHERE trip_id = p_id AND user_id = v_uid
  ) OR EXISTS (
    SELECT 1 FROM public.fuelings
    WHERE trip_id = p_id AND user_id = v_uid
  ) THEN
    RETURN jsonb_build_object('outcome', 'has_launches');
  END IF;

  DELETE FROM public.trips
  WHERE id = p_id AND user_id = v_uid AND status = 'open';

  RETURN jsonb_build_object('outcome', 'undone');
END;
$$;

REVOKE ALL ON FUNCTION public.bino_undo_open_trip(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bino_undo_open_trip(uuid) TO authenticated;

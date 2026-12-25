-- PR 4B do Bino: fechar viagem pela conversa com desfazer, sem
-- WhatsApp. O fechamento em si continua sendo o RPC transacional
-- finish_trip; esta migration só guarda o snapshot do estado
-- anterior (lido no servidor pela Edge Function antes de fechar) e
-- cria a reabertura transacional que restaura esse estado.
--
-- Segurança:
-- * Snapshot com RLS rígido: o cliente autenticado só lê o próprio e
--   só pode marcar reopened_at/updated_at (colunas do desfazer).
--   Quem grava o snapshot é a Edge Function com service_role, depois
--   de validar o JWT; o cliente não insere nem altera os valores
--   que o desfazer restaura.
-- * bino_reopen_trip é SECURITY INVOKER, grant só para authenticated:
--   roda com o JWT do motorista e a RLS manda em todas as tabelas.
-- * As travas de DML direto (fatia 4 da #245) continuam valendo: a
--   única exceção nova é a transição finished -> open e a volta do
--   odômetro dentro da transação do bino_reopen_trip, identificada
--   por configuração local da transação que o cliente não consegue
--   definir pelo PostgREST. UPDATE direto continua recusado.
--
-- Idempotente: IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF
-- EXISTS. Aplicar a migration antes de publicar a função bino nova.

CREATE TABLE IF NOT EXISTS public.bino_trip_close_snapshots (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  operation_id uuid NOT NULL,
  trip_id uuid NOT NULL REFERENCES public.trips (id) ON DELETE CASCADE,
  vehicle_id uuid NOT NULL REFERENCES public.vehicles (id) ON DELETE CASCADE,
  previous_vehicle_km double precision NOT NULL
    CHECK (previous_vehicle_km >= 0 AND previous_vehicle_km <= 1000000000),
  arrival_km double precision
    CHECK (arrival_km IS NULL OR (arrival_km > 0 AND arrival_km <= 1000000000)),
  previous_trip_distance double precision NOT NULL
    CHECK (previous_trip_distance >= 0 AND previous_trip_distance <= 1000000000),
  final_trip_distance double precision NOT NULL
    CHECK (final_trip_distance >= 0 AND final_trip_distance <= 1000000000),
  active_freight_id uuid,
  planned_freight_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  expected_trip_revision bigint NOT NULL CHECK (expected_trip_revision >= 0),
  expected_vehicle_revision bigint NOT NULL
    CHECK (expected_vehicle_revision >= 0),
  expected_start_km double precision
    CHECK (
      expected_start_km IS NULL
      OR (expected_start_km >= 0 AND expected_start_km <= 1000000000)
    ),
  expected_max_km double precision NOT NULL
    CHECK (expected_max_km >= 0 AND expected_max_km <= 1000000000),
  finished_at timestamptz NOT NULL,
  reopened_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, operation_id)
);

CREATE INDEX IF NOT EXISTS bino_trip_close_snapshots_trip_idx
  ON public.bino_trip_close_snapshots (user_id, trip_id, created_at DESC);

ALTER TABLE public.bino_trip_close_snapshots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.bino_trip_close_snapshots
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.bino_trip_close_snapshots TO authenticated;
GRANT UPDATE (reopened_at, updated_at)
  ON TABLE public.bino_trip_close_snapshots TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.bino_trip_close_snapshots TO service_role;

DROP POLICY IF EXISTS "bino_trip_close_snapshots_select_own"
  ON public.bino_trip_close_snapshots;
CREATE POLICY "bino_trip_close_snapshots_select_own"
  ON public.bino_trip_close_snapshots FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "bino_trip_close_snapshots_update_own"
  ON public.bino_trip_close_snapshots;
CREATE POLICY "bino_trip_close_snapshots_update_own"
  ON public.bino_trip_close_snapshots FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

-- Exceção escopada nas travas de DML direto: só a transação do
-- bino_reopen_trip, que define a configuração local depois de
-- validar o snapshot, consegue reabrir a viagem e voltar o
-- odômetro. Qualquer outro UPDATE de authenticated continua
-- recusado exatamente como antes.
CREATE OR REPLACE FUNCTION private.st245_block_direct_trip_finish()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND OLD.status = 'finished'
     AND NEW.status = 'open'
     AND NEW.finished_at IS NULL
     AND NEW.st245_revision = OLD.st245_revision + 1
     AND pg_catalog.current_setting('bino.reopen_trip_id', true)
       = OLD.id::text THEN
    RETURN NEW;
  END IF;
  IF current_user IN ('authenticated', 'anon')
     AND (
       (NEW.status = 'finished' AND OLD.status IS DISTINCT FROM 'finished')
       OR NEW.finished_at IS DISTINCT FROM OLD.finished_at
       OR NEW.st245_revision IS DISTINCT FROM OLD.st245_revision
     ) THEN
    RAISE EXCEPTION 'trip_finish_requires_rpc'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.st245_block_direct_odometer_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND NEW.st245_revision = OLD.st245_revision + 1
     AND pg_catalog.current_setting('bino.reopen_vehicle_id', true)
       = OLD.id::text THEN
    RETURN NEW;
  END IF;
  IF current_user IN ('authenticated', 'anon')
     AND (
       NEW.current_km IS DISTINCT FROM OLD.current_km
       OR NEW.st245_revision IS DISTINCT FROM OLD.st245_revision
     ) THEN
    RAISE EXCEPTION 'odometer_update_requires_rpc'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.st245_block_direct_trip_finish()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.st245_block_direct_odometer_update()
  FROM PUBLIC, anon, authenticated, service_role;

-- Desfazer o fechamento: restaura viagem aberta, km anterior do
-- veículo, distância anterior e frete ativo, só se nada mudou desde
-- o fechamento. Fechar nunca apaga lançamento e reabrir também não:
-- fretes planejados ficam exatamente como estavam.
CREATE OR REPLACE FUNCTION public.bino_reopen_trip(
  p_operation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_snapshot public.bino_trip_close_snapshots%ROWTYPE;
  v_vehicle public.vehicles%ROWTYPE;
  v_trip public.trips%ROWTYPE;
  v_active_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  IF p_operation_id IS NULL THEN
    RAISE EXCEPTION 'pedido_invalido' USING ERRCODE = '22023';
  END IF;

  SELECT s.* INTO v_snapshot
  FROM public.bino_trip_close_snapshots AS s
  WHERE s.user_id = v_uid AND s.operation_id = p_operation_id;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'snapshot_not_found');
  END IF;
  IF v_snapshot.reopened_at IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'outcome', 'already_undone',
      'trip_id', v_snapshot.trip_id
    );
  END IF;

  -- Mesma ordem de locks do finish_trip: veículo, viagem, fretes.
  SELECT v.* INTO v_vehicle
  FROM public.vehicles AS v
  WHERE v.id = v_snapshot.vehicle_id AND v.user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
  END IF;

  SELECT t.* INTO v_trip
  FROM public.trips AS t
  WHERE t.id = v_snapshot.trip_id AND t.user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND OR v_trip.vehicle_id IS DISTINCT FROM v_snapshot.vehicle_id THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
  END IF;

  PERFORM f.id
  FROM public.freights AS f
  WHERE f.trip_id = v_snapshot.trip_id AND f.user_id = v_uid
  ORDER BY f.id
  FOR UPDATE;

  -- Relê o snapshot travado: desfazer simultâneo espera aqui e
  -- enxerga o reopened_at do primeiro, sem restaurar duas vezes.
  SELECT s.* INTO v_snapshot
  FROM public.bino_trip_close_snapshots AS s
  WHERE s.user_id = v_uid AND s.operation_id = p_operation_id
  FOR UPDATE;

  IF v_snapshot.reopened_at IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'outcome', 'already_undone',
      'trip_id', v_snapshot.trip_id
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.trips AS t
    WHERE t.vehicle_id = v_snapshot.vehicle_id
      AND t.user_id = v_uid
      AND t.status = 'open'
      AND t.id <> v_snapshot.trip_id
  ) THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'vehicle_busy');
  END IF;

  -- Nada pode ter mudado desde o fechamento: viagem encerrada neste
  -- fechamento, distância final dele e odômetro no km de chegada
  -- (ou no anterior, quando não houve km de chegada). Mudou, recusa
  -- sem tocar em número nenhum.
  IF v_trip.status IS DISTINCT FROM 'finished'
     OR v_trip.finished_at IS DISTINCT FROM v_snapshot.finished_at
     OR v_trip.estimated_distance IS DISTINCT FROM v_snapshot.final_trip_distance
     OR v_vehicle.current_km IS DISTINCT FROM
       pg_catalog.coalesce(v_snapshot.arrival_km, v_snapshot.previous_vehicle_km)
  THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
  END IF;

  IF v_snapshot.active_freight_id IS NOT NULL THEN
    SELECT f.status INTO v_active_status
    FROM public.freights AS f
    WHERE f.id = v_snapshot.active_freight_id
      AND f.trip_id = v_snapshot.trip_id
      AND f.user_id = v_uid;

    IF NOT FOUND OR v_active_status IS DISTINCT FROM 'completed' THEN
      RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
    END IF;
  END IF;

  PERFORM pg_catalog.set_config(
    'bino.reopen_operation_id', p_operation_id::text, true
  );
  PERFORM pg_catalog.set_config(
    'bino.reopen_trip_id', v_snapshot.trip_id::text, true
  );
  PERFORM pg_catalog.set_config(
    'bino.reopen_vehicle_id', v_snapshot.vehicle_id::text, true
  );

  IF v_snapshot.active_freight_id IS NOT NULL THEN
    UPDATE public.freights
    SET status = 'in_progress'
    WHERE id = v_snapshot.active_freight_id
      AND trip_id = v_snapshot.trip_id
      AND user_id = v_uid
      AND status = 'completed';
  END IF;

  UPDATE public.trips
  SET status = 'open',
      finished_at = NULL,
      estimated_distance = v_snapshot.previous_trip_distance,
      st245_revision = st245_revision + 1
  WHERE id = v_snapshot.trip_id
    AND user_id = v_uid
    AND status = 'finished';

  IF v_snapshot.arrival_km IS NOT NULL THEN
    UPDATE public.vehicles
    SET current_km = v_snapshot.previous_vehicle_km,
        st245_revision = st245_revision + 1
    WHERE id = v_snapshot.vehicle_id
      AND user_id = v_uid;
  END IF;

  UPDATE public.bino_trip_close_snapshots
  SET reopened_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE user_id = v_uid AND operation_id = p_operation_id;

  RETURN pg_catalog.jsonb_build_object(
    'outcome', 'undone',
    'trip_id', v_snapshot.trip_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bino_reopen_trip(uuid)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.bino_reopen_trip(uuid) TO authenticated;

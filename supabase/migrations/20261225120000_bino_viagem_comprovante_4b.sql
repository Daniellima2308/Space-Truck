-- PR 4B do Bino: fechar viagem pela conversa com desfazer, sem
-- WhatsApp. O fechamento em si continua sendo o RPC transacional
-- finish_trip; esta migration só guarda o snapshot do estado
-- anterior (lido no servidor pela Edge Function antes de fechar) e
-- cria a reabertura transacional que restaura esse estado.
--
-- Segurança:
-- * Snapshot com RLS rígido: o cliente autenticado só lê o próprio.
--   Nenhum UPDATE direto do cliente — marcar reopened_at por fora
--   faria o desfazer devolver already_undone sem restaurar nada.
--   Quem grava o snapshot é a Edge Function com service_role,
--   depois de validar o JWT; quem marca reopened_at é só a RPC de
--   reabertura, na mesma transação que restaura viagem, odômetro
--   e frete ativo.
-- * bino_reopen_trip é SECURITY DEFINER dona da role restrita
--   st245_finish_writer (mesmo padrão do finish_trip): sem login,
--   sem BYPASSRLS, grants só nas colunas que a reabertura lê e
--   escreve e policies próprias amarradas ao uid do JWT pelo
--   helper private.current_auth_uid(). Grant de execução só para
--   authenticated.
-- * As travas de DML direto (fatia 4 da #245) continuam valendo
--   sem exceção nova: elas barram authenticated/anon e a RPC roda
--   como a role restrita, igual ao finish_trip. UPDATE direto do
--   cliente continua recusado.
-- * Sob lock (veículo, viagem, fretes, snapshot — mesma ordem do
--   finish_trip), a reabertura confere viagem, distância,
--   odômetro e o conjunto de fretes contra o snapshot: planejados
--   exatamente os mesmos ainda planejados, ativo concluído e
--   nenhum frete em andamento novo. Divergiu, devolve conflict
--   antes de qualquer UPDATE.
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
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.bino_trip_close_snapshots TO service_role;

DROP POLICY IF EXISTS "bino_trip_close_snapshots_select_own"
  ON public.bino_trip_close_snapshots;
CREATE POLICY "bino_trip_close_snapshots_select_own"
  ON public.bino_trip_close_snapshots FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

-- Sem policy nem grant de UPDATE para authenticated: se uma versão
-- anterior desta migration tiver criado a policy, ela sai aqui.
DROP POLICY IF EXISTS "bino_trip_close_snapshots_update_own"
  ON public.bino_trip_close_snapshots;

-- Caminho privilegiado estreito da reabertura: a role restrita do
-- finish_trip lê só as colunas do snapshot que a RPC confere e
-- escreve só reopened_at/updated_at, sempre na linha do dono do
-- JWT. Nas tabelas da viagem ela já tem os grants e policies do
-- finish_trip; falta só ler finished_at da viagem para conferir
-- que o encerramento é o deste snapshot.
GRANT SELECT (
  user_id, operation_id, trip_id, vehicle_id, previous_vehicle_km,
  arrival_km, previous_trip_distance, final_trip_distance,
  active_freight_id, planned_freight_ids, finished_at, reopened_at
) ON TABLE public.bino_trip_close_snapshots TO st245_finish_writer;
GRANT UPDATE (reopened_at, updated_at)
  ON TABLE public.bino_trip_close_snapshots TO st245_finish_writer;
GRANT SELECT (finished_at) ON public.trips TO st245_finish_writer;

DROP POLICY IF EXISTS "bino_reopen_writer_select_snapshots"
  ON public.bino_trip_close_snapshots;
CREATE POLICY "bino_reopen_writer_select_snapshots"
  ON public.bino_trip_close_snapshots FOR SELECT TO st245_finish_writer
  USING (private.current_auth_uid() = user_id);

DROP POLICY IF EXISTS "bino_reopen_writer_update_snapshots"
  ON public.bino_trip_close_snapshots;
CREATE POLICY "bino_reopen_writer_update_snapshots"
  ON public.bino_trip_close_snapshots FOR UPDATE TO st245_finish_writer
  USING (private.current_auth_uid() = user_id)
  WITH CHECK (private.current_auth_uid() = user_id);

-- Desfazer o fechamento: restaura viagem aberta, km anterior do
-- veículo, distância anterior e frete ativo, só se nada mudou desde
-- o fechamento. Fechar nunca apaga lançamento e reabrir também não:
-- fretes planejados ficam exatamente como estavam.
CREATE OR REPLACE FUNCTION public.bino_reopen_trip(
  p_operation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_uid uuid := private.current_auth_uid();
  v_snapshot record;
  v_vehicle record;
  v_trip record;
  v_active_status text;
  v_current_planned uuid[];
  v_expected_planned uuid[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  IF p_operation_id IS NULL THEN
    RAISE EXCEPTION 'pedido_invalido' USING ERRCODE = '22023';
  END IF;

  SELECT s.trip_id, s.vehicle_id, s.reopened_at INTO v_snapshot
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
  -- Só colunas com grant para a role restrita entram nos SELECTs.
  SELECT v.id, v.current_km INTO v_vehicle
  FROM public.vehicles AS v
  WHERE v.id = v_snapshot.vehicle_id AND v.user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
  END IF;

  SELECT t.id, t.vehicle_id, t.status, t.finished_at,
         t.estimated_distance INTO v_trip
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
  SELECT s.user_id, s.operation_id, s.trip_id, s.vehicle_id,
         s.previous_vehicle_km, s.arrival_km,
         s.previous_trip_distance, s.final_trip_distance,
         s.active_freight_id, s.planned_freight_ids,
         s.finished_at, s.reopened_at
    INTO v_snapshot
  FROM public.bino_trip_close_snapshots AS s
  WHERE s.user_id = v_uid AND s.operation_id = p_operation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
  END IF;
  IF v_snapshot.reopened_at IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'outcome', 'already_undone',
      'trip_id', v_snapshot.trip_id
    );
  END IF;
  IF v_trip.vehicle_id IS DISTINCT FROM v_snapshot.vehicle_id
     OR v_vehicle.id IS DISTINCT FROM v_snapshot.vehicle_id THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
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
  -- sem tocar em número nenhum. COALESCE é expressão SQL, sem
  -- qualificação de schema.
  IF v_trip.status IS DISTINCT FROM 'finished'
     OR v_trip.finished_at IS DISTINCT FROM v_snapshot.finished_at
     OR v_trip.estimated_distance IS DISTINCT FROM v_snapshot.final_trip_distance
     OR v_vehicle.current_km IS DISTINCT FROM
       COALESCE(v_snapshot.arrival_km, v_snapshot.previous_vehicle_km)
  THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
  END IF;

  -- Fretes conferidos sob o lock, antes de qualquer UPDATE: os
  -- planejados de agora são exatamente os do snapshot, ainda
  -- planejados; nenhum frete em andamento surgiu depois do
  -- fechamento; e o ativo do fechamento continua concluído nesta
  -- viagem. Novo, removido ou com estado trocado: conflict seco,
  -- sem restaurar por cima da mudança.
  SELECT COALESCE(
           pg_catalog.array_agg(f.id ORDER BY f.id),
           ARRAY[]::uuid[]
         )
    INTO v_current_planned
  FROM public.freights AS f
  WHERE f.trip_id = v_snapshot.trip_id
    AND f.user_id = v_uid
    AND f.status = 'planned';

  SELECT COALESCE(
           pg_catalog.array_agg(planned_id ORDER BY planned_id),
           ARRAY[]::uuid[]
         )
    INTO v_expected_planned
  FROM pg_catalog.unnest(v_snapshot.planned_freight_ids) AS planned_id;

  IF v_current_planned IS DISTINCT FROM v_expected_planned THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.freights AS f
    WHERE f.trip_id = v_snapshot.trip_id
      AND f.user_id = v_uid
      AND f.status = 'in_progress'
  ) THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
  END IF;

  IF v_snapshot.active_freight_id IS NOT NULL THEN
    IF v_snapshot.active_freight_id = ANY (v_snapshot.planned_freight_ids) THEN
      RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
    END IF;
    SELECT f.status INTO v_active_status
    FROM public.freights AS f
    WHERE f.id = v_snapshot.active_freight_id
      AND f.trip_id = v_snapshot.trip_id
      AND f.user_id = v_uid;

    IF NOT FOUND OR v_active_status IS DISTINCT FROM 'completed' THEN
      RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
    END IF;
  END IF;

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

-- Transferência controlada do ownership para a role sem login e
-- sem BYPASSRLS, igual ao finish_trip: a função roda como ela e
-- só authenticated executa.
GRANT CREATE ON SCHEMA public TO st245_finish_writer;
GRANT st245_finish_writer TO CURRENT_USER WITH SET TRUE;
ALTER FUNCTION public.bino_reopen_trip(uuid)
  OWNER TO st245_finish_writer;

SET ROLE st245_finish_writer;
REVOKE ALL ON FUNCTION public.bino_reopen_trip(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bino_reopen_trip(uuid) TO authenticated;
RESET ROLE;

REVOKE CREATE ON SCHEMA public FROM st245_finish_writer;
REVOKE st245_finish_writer FROM CURRENT_USER;

-- Passo 5.1 — entrada de serviço do núcleo canônico do Bino.
--
-- O aplicativo continua confirmando com o JWT do próprio usuário
-- (RLS e auth.uid() mandam). O WhatsApp não tem JWT do motorista e
-- nenhum JWT é fabricado: o adaptador entrega a identidade já
-- validada pelo vínculo e estas entradas, executáveis só por
-- service_role, reconferem no banco vínculo ativo + Command vigente
-- antes de chamar a RPC existente com o contexto transacional do
-- dono validado. Sem vínculo ou sem Command, nada grava.
--
-- GPS do WhatsApp é sempre nulo: a entrada de identidade do posto
-- remove coordenada, rumo, precisão e captura antes de chamar a RPC
-- existente, preservando CNPJ e as travas de opt-in/dono dela.
--
-- Rollback: DROP FUNCTION de cada public.bino_service_* abaixo e de
-- private.bino_service_assert_whatsapp(uuid). Nenhuma tabela, policy
-- ou RPC existente é alterada, então o rollback não toca dado.

CREATE OR REPLACE FUNCTION private.bino_service_assert_whatsapp(
  p_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_linked boolean;
  v_command boolean;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'whatsapp_link_command_required'
      USING ERRCODE = '42501';
  END IF;

  -- Mesma serialização de claim/revoke do vínculo: revogação não
  -- commita no meio desta conferência nem da escrita que a segue na
  -- mesma transação. As linhas conferidas ficam travadas FOR SHARE.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('whatsapp_link:' || p_user_id::text)
  );
  SELECT true INTO v_linked
    FROM public.whatsapp_links AS l
   WHERE l.user_id = p_user_id
     AND l.revoked_at IS NULL
   FOR SHARE;
  SELECT true INTO v_command
    FROM public.user_plan_grants AS g
   WHERE g.user_id = p_user_id
     AND g.plan = 'command'
     AND g.starts_at <= pg_catalog.now()
     AND g.ends_at > pg_catalog.now()
   ORDER BY g.ends_at DESC
   LIMIT 1
   FOR SHARE;
  IF v_linked IS DISTINCT FROM true
     OR v_command IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'whatsapp_link_command_required'
      USING ERRCODE = '42501';
  END IF;

  -- Contexto somente desta transação, depois da conferência acima.
  -- Não é token, não sai do banco e não pode ser chamado por
  -- authenticated/anon: a função é privada e sem EXECUTE externo.
  PERFORM pg_catalog.set_config(
    'request.jwt.claim.sub', p_user_id::text, true
  );
  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.jsonb_build_object(
      'sub', p_user_id::text,
      'role', 'authenticated'
    )::text,
    true
  );
END;
$$;

REVOKE ALL ON FUNCTION private.bino_service_assert_whatsapp(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bino_service_assert_whatsapp(
  p_user_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.bino_service_assert_whatsapp(p_user_id);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.bino_service_confirm_launch(
  p_user_id uuid,
  p_table text,
  p_row jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.bino_service_assert_whatsapp(p_user_id);
  IF p_row IS NULL
     OR pg_catalog.jsonb_typeof(p_row) <> 'object'
     OR (p_row ->> 'user_id') IS DISTINCT FROM p_user_id::text THEN
    RAISE EXCEPTION 'service_scope_required' USING ERRCODE = '42501';
  END IF;
  RETURN public.bino_confirm_launch(p_table, p_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.bino_service_undo_launch(
  p_user_id uuid,
  p_table text,
  p_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_removed integer;
BEGIN
  PERFORM private.bino_service_assert_whatsapp(p_user_id);
  IF p_table NOT IN ('expenses', 'fuelings', 'freights') OR p_id IS NULL THEN
    RAISE EXCEPTION 'service_scope_required' USING ERRCODE = '42501';
  END IF;
  EXECUTE pg_catalog.format(
    'DELETE FROM public.%I WHERE id = $1 AND user_id = $2', p_table
  ) USING p_id, p_user_id;
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  RETURN pg_catalog.jsonb_build_object('removed', v_removed > 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.bino_service_confirm_batch(
  p_user_id uuid,
  p_batch_id uuid,
  p_trip_id uuid,
  p_items jsonb,
  p_require_existing boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.bino_service_assert_whatsapp(p_user_id);
  RETURN public.bino_confirm_batch(
    p_batch_id, p_trip_id, p_items, p_require_existing
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.bino_service_undo_batch(
  p_user_id uuid,
  p_records jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.bino_service_assert_whatsapp(p_user_id);
  RETURN public.bino_undo_batch(p_records);
END;
$$;

CREATE OR REPLACE FUNCTION public.bino_service_finish_trip(
  p_user_id uuid,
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
SET search_path = ''
AS $$
BEGIN
  PERFORM private.bino_service_assert_whatsapp(p_user_id);
  RETURN public.finish_trip(
    p_operation_id,
    p_trip_id,
    p_expected_trip_revision,
    p_expected_vehicle_revision,
    p_expected_vehicle_km,
    p_expected_trip_distance,
    p_final_trip_distance,
    p_finished_at,
    p_expected_start_km,
    p_expected_max_km,
    p_arrival_km,
    p_active_freight_id,
    p_planned_freight_ids
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.bino_service_open_trip(
  p_user_id uuid,
  p_id uuid,
  p_vehicle_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.bino_service_assert_whatsapp(p_user_id);
  RETURN public.bino_open_trip(p_id, p_vehicle_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.bino_service_undo_open_trip(
  p_user_id uuid,
  p_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.bino_service_assert_whatsapp(p_user_id);
  RETURN public.bino_undo_open_trip(p_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.bino_service_reopen_trip(
  p_user_id uuid,
  p_operation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.bino_service_assert_whatsapp(p_user_id);
  RETURN public.bino_reopen_trip(p_operation_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.bino_service_record_station_identity(
  p_user_id uuid,
  p_fueling_id uuid,
  p_identity jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_identity jsonb;
BEGIN
  PERFORM private.bino_service_assert_whatsapp(p_user_id);
  v_identity := pg_catalog.coalesce(p_identity, '{}'::jsonb)
    - 'latitude'
    - 'longitude'
    - 'heading_sector'
    - 'accuracy_bucket'
    - 'captured_at';
  v_identity := v_identity || pg_catalog.jsonb_build_object(
    'latitude', NULL,
    'longitude', NULL,
    'heading_sector', NULL,
    'accuracy_bucket', NULL,
    'captured_at', NULL,
    'location_eligibility', 'ineligible'
  );
  RETURN public.bino_record_station_identity(p_fueling_id, v_identity);
END;
$$;

REVOKE ALL ON FUNCTION public.bino_service_assert_whatsapp(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_service_assert_whatsapp(uuid)
  TO service_role;

REVOKE ALL ON FUNCTION public.bino_service_confirm_launch(uuid, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_service_confirm_launch(uuid, text, jsonb)
  TO service_role;

REVOKE ALL ON FUNCTION public.bino_service_undo_launch(uuid, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_service_undo_launch(uuid, text, uuid)
  TO service_role;

REVOKE ALL ON FUNCTION public.bino_service_confirm_batch(uuid, uuid, uuid, jsonb, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_service_confirm_batch(uuid, uuid, uuid, jsonb, boolean)
  TO service_role;

REVOKE ALL ON FUNCTION public.bino_service_undo_batch(uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_service_undo_batch(uuid, jsonb)
  TO service_role;

REVOKE ALL ON FUNCTION public.bino_service_finish_trip(
  uuid, uuid, uuid, bigint, bigint, double precision, double precision,
  double precision, timestamptz, double precision, double precision,
  double precision, uuid, uuid[]
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_service_finish_trip(
  uuid, uuid, uuid, bigint, bigint, double precision, double precision,
  double precision, timestamptz, double precision, double precision,
  double precision, uuid, uuid[]
) TO service_role;

REVOKE ALL ON FUNCTION public.bino_service_open_trip(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_service_open_trip(uuid, uuid, uuid)
  TO service_role;

REVOKE ALL ON FUNCTION public.bino_service_undo_open_trip(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_service_undo_open_trip(uuid, uuid)
  TO service_role;

REVOKE ALL ON FUNCTION public.bino_service_reopen_trip(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_service_reopen_trip(uuid, uuid)
  TO service_role;

REVOKE ALL ON FUNCTION public.bino_service_record_station_identity(uuid, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_service_record_station_identity(uuid, uuid, jsonb)
  TO service_role;

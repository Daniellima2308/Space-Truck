-- Passo 5.3 — consentimento de mídia e serialização de turno.
--
-- Áudio/foto brutos vão para a IA ler antes de qualquer limpeza,
-- como no aplicativo (legal v1.2). No WhatsApp o consentimento
-- explícito fica registrado na sessão do número vinculado; sem
-- ele o webhook nem baixa a mídia.
--
-- A trava de turno serializa mensagens do mesmo número: um
-- CANCELAR digitado enquanto a mídia ainda processa não passa na
-- frente e depois vê a proposta criada. Quem não pega a trava
-- falha o evento e a reentrega da Meta tenta de novo, sem
-- reexecutar mutação (dedupe por wamid continua valendo).
--
-- Rollback: DROP FUNCTION das quatro RPCs, DROP TABLE
-- whatsapp_turn_locks, DROP COLUMN media_consent_at e recriar
-- whatsapp_context sem a coluna nova. Nenhum lançamento é tocado.

ALTER TABLE public.whatsapp_sessions
  ADD COLUMN IF NOT EXISTS media_consent_at timestamptz,
  ADD COLUMN IF NOT EXISTS media_consent_user_id uuid;

CREATE TABLE IF NOT EXISTS public.whatsapp_turn_locks (
  phone_hash text PRIMARY KEY
    CHECK (phone_hash ~ '^[0-9a-f]{64}$'),
  lease_token uuid NOT NULL,
  lease_expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE public.whatsapp_turn_locks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_turn_locks
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.whatsapp_turn_locks TO service_role;

DROP FUNCTION IF EXISTS public.whatsapp_context(text);
CREATE FUNCTION public.whatsapp_context(p_phone text)
RETURNS TABLE(user_id uuid, plan text, mode text, pending_proposal jsonb,
  pending_expires_at timestamptz, pending_ambiguous_text text,
  pending_ambiguous_expires_at timestamptz, last_record_table text,
  last_record_id uuid, last_record_at timestamptz, human_until timestamptz,
  session_updated_at timestamptz, media_consent_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT l.user_id,
    CASE WHEN EXISTS(SELECT 1 FROM public.user_plan_grants g
      WHERE g.user_id = l.user_id AND g.plan = 'command'
        AND g.starts_at <= pg_catalog.now()
        AND g.ends_at > pg_catalog.now()) THEN 'command' ELSE 'base' END,
    COALESCE(s.mode, 'support'), s.pending_proposal, s.pending_expires_at,
    s.pending_ambiguous_text, s.pending_ambiguous_expires_at,
    s.last_record_table, s.last_record_id, s.last_record_at,
    s.human_until, s.updated_at,
    CASE WHEN s.media_consent_user_id = l.user_id
      THEN s.media_consent_at END
  FROM (SELECT p_phone AS phone) p
  LEFT JOIN public.whatsapp_links l
    ON l.phone_e164 = p.phone AND l.revoked_at IS NULL
  LEFT JOIN public.whatsapp_sessions s ON s.phone_e164 = p.phone;
$$;
REVOKE ALL ON FUNCTION public.whatsapp_context(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_context(text) TO service_role;

-- Consentimento só nasce para número vinculado a Command vigente,
-- conferido no banco na hora do toque.
CREATE OR REPLACE FUNCTION public.whatsapp_set_media_consent(p_phone text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user uuid;
BEGIN
  SELECT l.user_id INTO v_user
    FROM public.whatsapp_links l
   WHERE l.phone_e164 = p_phone AND l.revoked_at IS NULL
     AND EXISTS (SELECT 1 FROM public.user_plan_grants g
       WHERE g.user_id = l.user_id AND g.plan = 'command'
         AND g.starts_at <= pg_catalog.now()
         AND g.ends_at > pg_catalog.now());
  IF v_user IS NULL THEN RETURN false; END IF;
  INSERT INTO public.whatsapp_sessions (
    phone_e164, user_id, mode, media_consent_at, media_consent_user_id)
  VALUES (p_phone, v_user, 'bino', pg_catalog.now(), v_user)
  ON CONFLICT (phone_e164) DO UPDATE
    SET media_consent_at = CASE
          WHEN public.whatsapp_sessions.media_consent_user_id = v_user
            THEN COALESCE(public.whatsapp_sessions.media_consent_at,
                          pg_catalog.now())
          ELSE pg_catalog.now() END,
        media_consent_user_id = v_user,
        updated_at = pg_catalog.now();
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.whatsapp_set_media_consent(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_set_media_consent(text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.whatsapp_claim_turn(
  p_phone_hash text,
  p_lease_seconds integer DEFAULT 300
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_token uuid := pg_catalog.gen_random_uuid();
  v_lease integer := LEAST(GREATEST(COALESCE(p_lease_seconds, 300), 60), 900);
  v_row public.whatsapp_turn_locks%ROWTYPE;
BEGIN
  IF p_phone_hash IS NULL OR p_phone_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'whatsapp_turn_invalid' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.whatsapp_turn_locks (
    phone_hash, lease_token, lease_expires_at
  ) VALUES (
    p_phone_hash, v_token,
    pg_catalog.now() + pg_catalog.make_interval(secs => v_lease)
  )
  ON CONFLICT (phone_hash) DO UPDATE
    SET lease_token = EXCLUDED.lease_token,
        lease_expires_at = EXCLUDED.lease_expires_at,
        updated_at = pg_catalog.now()
    WHERE public.whatsapp_turn_locks.lease_expires_at <= pg_catalog.now()
  RETURNING * INTO v_row;
  IF v_row.lease_token = v_token THEN
    RETURN pg_catalog.jsonb_build_object(
      'outcome', 'claimed', 'lease_token', v_token);
  END IF;
  RETURN pg_catalog.jsonb_build_object('outcome', 'busy');
END;
$$;
REVOKE ALL ON FUNCTION public.whatsapp_claim_turn(text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_claim_turn(text, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.whatsapp_renew_turn(
  p_phone_hash text,
  p_lease_token uuid,
  p_lease_seconds integer DEFAULT 300
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_updated integer;
  v_lease integer := LEAST(GREATEST(COALESCE(p_lease_seconds, 300), 60), 900);
BEGIN
  UPDATE public.whatsapp_turn_locks
     SET lease_expires_at =
           pg_catalog.now() + pg_catalog.make_interval(secs => v_lease),
         updated_at = pg_catalog.now()
   WHERE phone_hash = p_phone_hash AND lease_token = p_lease_token;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;
REVOKE ALL ON FUNCTION public.whatsapp_renew_turn(text, uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_renew_turn(text, uuid, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.whatsapp_release_turn(
  p_phone_hash text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM public.whatsapp_turn_locks
   WHERE phone_hash = p_phone_hash AND lease_token = p_lease_token;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted > 0;
END;
$$;
REVOKE ALL ON FUNCTION public.whatsapp_release_turn(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_release_turn(text, uuid)
  TO service_role;

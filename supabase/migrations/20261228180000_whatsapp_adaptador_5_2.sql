-- Passo 5.2 — dedupe durável e janela de 24h do adaptador WhatsApp.
--
-- O retry da Meta reentrega o mesmo wamid: a reivindicação abaixo
-- é atômica, com lease e token, para a mesma mensagem nunca
-- reexecutar mutação, teto ou IA. Concluída não volta; em
-- processamento com lease vivo não duplica; falha ou lease vencido
-- pode ser reivindicada de novo pela reentrega.
--
-- last_inbound_at registra a última mensagem recebida do número:
-- resposta livre só dentro da janela de 24h da Meta, sem template
-- nesta fatia.
--
-- result_payload guarda o plano de saída já concluído (mensagens
-- e quantas já foram): se o envio falhar depois do turno, a
-- reentrega só reenvia o que faltou, sem repetir IA nem cota.
--
-- Rollback: DROP FUNCTION das quatro RPCs abaixo e DROP COLUMN de
-- lease_token, lease_expires_at, attempts, result_payload e
-- last_inbound_at.
-- Nenhum dado de conversa ou lançamento é tocado.

ALTER TABLE public.whatsapp_events
  ADD COLUMN IF NOT EXISTS lease_token uuid,
  ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0
    CHECK (attempts >= 0),
  ADD COLUMN IF NOT EXISTS result_payload jsonb
    CHECK (result_payload IS NULL
      OR pg_catalog.jsonb_typeof(result_payload) = 'object');

ALTER TABLE public.whatsapp_sessions
  ADD COLUMN IF NOT EXISTS last_inbound_at timestamptz;

ALTER TABLE public.whatsapp_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_events, public.whatsapp_sessions
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.whatsapp_events, public.whatsapp_sessions TO service_role;

CREATE OR REPLACE FUNCTION public.whatsapp_claim_event(
  p_message_id text,
  p_phone_hash text,
  p_lease_seconds integer DEFAULT 120
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.whatsapp_events%ROWTYPE;
  v_token uuid := pg_catalog.gen_random_uuid();
  v_lease integer := LEAST(GREATEST(COALESCE(p_lease_seconds, 120), 30), 900);
BEGIN
  IF p_message_id IS NULL OR pg_catalog.char_length(p_message_id) NOT BETWEEN 1 AND 256
     OR p_phone_hash IS NULL
     OR p_phone_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'whatsapp_event_invalid' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.whatsapp_events (
    message_id, phone_hash, status, lease_token, lease_expires_at, attempts
  ) VALUES (
    p_message_id, p_phone_hash, 'processing', v_token,
    pg_catalog.now() + pg_catalog.make_interval(secs => v_lease), 1
  )
  ON CONFLICT (message_id) DO NOTHING
  RETURNING * INTO v_row;

  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'outcome', 'claimed', 'lease_token', v_token, 'attempts', 1,
      'result_payload', NULL
    );
  END IF;

  SELECT * INTO v_row
    FROM public.whatsapp_events
   WHERE message_id = p_message_id
   FOR UPDATE;

  IF v_row.status = 'done' THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'done');
  END IF;
  IF v_row.status = 'processing'
     AND v_row.lease_expires_at IS NOT NULL
     AND v_row.lease_expires_at > pg_catalog.now() THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'processing');
  END IF;

  UPDATE public.whatsapp_events
     SET status = 'processing',
         lease_token = v_token,
         lease_expires_at =
           pg_catalog.now() + pg_catalog.make_interval(secs => v_lease),
         attempts = attempts + 1,
         created_at = pg_catalog.now()
   WHERE message_id = p_message_id
  RETURNING attempts INTO v_row.attempts;

  RETURN pg_catalog.jsonb_build_object(
    'outcome', 'claimed',
    'lease_token', v_token,
    'attempts', v_row.attempts,
    'result_payload', v_row.result_payload
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.whatsapp_finish_event(
  p_message_id text,
  p_lease_token uuid,
  p_outcome text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_outcome NOT IN ('done', 'failed') OR p_lease_token IS NULL THEN
    RAISE EXCEPTION 'whatsapp_event_invalid' USING ERRCODE = '22023';
  END IF;
  UPDATE public.whatsapp_events
     SET status = p_outcome,
         processed_at = CASE WHEN p_outcome = 'done'
           THEN pg_catalog.now() ELSE processed_at END,
         lease_token = NULL,
         lease_expires_at = NULL
   WHERE message_id = p_message_id
     AND status = 'processing'
     AND lease_token = p_lease_token;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.whatsapp_save_event_result(
  p_message_id text,
  p_lease_token uuid,
  p_result jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_lease_token IS NULL OR p_result IS NULL
     OR pg_catalog.jsonb_typeof(p_result) <> 'object'
     OR pg_catalog.char_length(p_result::text) > 262144 THEN
    RAISE EXCEPTION 'whatsapp_event_invalid' USING ERRCODE = '22023';
  END IF;
  UPDATE public.whatsapp_events
     SET result_payload = p_result
   WHERE message_id = p_message_id
     AND status = 'processing'
     AND lease_token = p_lease_token;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.whatsapp_touch_inbound(
  p_phone text,
  p_received_at timestamptz DEFAULT pg_catalog.now()
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_last timestamptz;
BEGIN
  IF p_phone IS NULL OR p_phone !~ '^55[0-9]{10,11}$' THEN
    RAISE EXCEPTION 'whatsapp_phone_invalid' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.whatsapp_sessions (phone_e164, last_inbound_at)
  VALUES (p_phone, COALESCE(p_received_at, pg_catalog.now()))
  ON CONFLICT (phone_e164) DO UPDATE
    SET last_inbound_at = GREATEST(
      COALESCE(public.whatsapp_sessions.last_inbound_at, EXCLUDED.last_inbound_at),
      EXCLUDED.last_inbound_at
    )
  RETURNING last_inbound_at INTO v_last;
  RETURN v_last;
END;
$$;

REVOKE ALL ON FUNCTION public.whatsapp_claim_event(text, text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_claim_event(text, text, integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.whatsapp_finish_event(text, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_finish_event(text, uuid, text)
  TO service_role;

REVOKE ALL ON FUNCTION public.whatsapp_save_event_result(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_save_event_result(text, uuid, jsonb)
  TO service_role;

REVOKE ALL ON FUNCTION public.whatsapp_touch_inbound(text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_touch_inbound(text, timestamptz)
  TO service_role;

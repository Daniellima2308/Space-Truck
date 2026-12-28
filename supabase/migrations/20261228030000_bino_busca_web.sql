-- Motor 1 do Bino, PR 4.2: busca web sob demanda na rota técnica.
-- Subteto de 6 buscas por dia dentro do teto de 40 turnos, com
-- reserva atômica antes da chamada externa e débito só no sucesso
-- do grounding: falha devolve a vaga. Telemetria ganha o estado da
-- busca e os domínios das fontes, sem texto da consulta nem dado
-- pessoal. Escrita somente do servidor (service_role).

ALTER TABLE public.bino_usage_daily
  ADD COLUMN IF NOT EXISTS web_search_turns integer NOT NULL DEFAULT 0
    CHECK (web_search_turns >= 0);

ALTER TABLE public.bino_usage_events
  ADD COLUMN IF NOT EXISTS web_search boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS web_search_status text
    CHECK (
      web_search_status IS NULL
      OR web_search_status IN ('sucesso', 'fallback', 'limite')
    ),
  ADD COLUMN IF NOT EXISTS web_sources text[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(web_sources) <= 3);

-- Reserva idempotente pela chave do evento: repetir a mesma reserva
-- não segura duas vagas, e liberar só devolve uma vez.
CREATE TABLE IF NOT EXISTS public.bino_web_search_reservations (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_key text NOT NULL CHECK (char_length(event_key) BETWEEN 8 AND 200),
  usage_date date NOT NULL,
  status text NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'committed', 'released')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, event_key)
);

ALTER TABLE public.bino_web_search_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bino_web_search_reservations
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.bino_web_search_reservations
  TO service_role;

COMMENT ON TABLE public.bino_web_search_reservations IS
  'Reserva atômica do subteto diário de busca web do Bino (Motor 1): segura a vaga antes da chamada externa e só debita no sucesso do grounding. Somente service_role.';

CREATE OR REPLACE FUNCTION public.bino_reserve_web_search(
  p_user_id uuid,
  p_event_key text,
  p_limit integer DEFAULT 6
)
RETURNS TABLE (
  allowed boolean,
  web_search_turns integer,
  usage_date date
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_date date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_existing text;
  v_turns integer;
BEGIN
  IF p_user_id IS NULL OR p_event_key IS NULL THEN
    RAISE EXCEPTION 'p_user_id e p_event_key são obrigatórios';
  END IF;
  IF p_limit <= 0 THEN
    RAISE EXCEPTION 'limite inválido';
  END IF;

  INSERT INTO public.bino_usage_daily (user_id, usage_date)
  VALUES (p_user_id, v_date)
  ON CONFLICT ON CONSTRAINT bino_usage_daily_pkey DO NOTHING;

  SELECT d.web_search_turns INTO v_turns
  FROM public.bino_usage_daily AS d
  WHERE d.user_id = p_user_id AND d.usage_date = v_date
  FOR UPDATE;

  SELECT r.status INTO v_existing
  FROM public.bino_web_search_reservations AS r
  WHERE r.user_id = p_user_id AND r.event_key = p_event_key;

  IF v_existing IS NOT NULL THEN
    RETURN QUERY SELECT v_existing <> 'released', v_turns, v_date;
    RETURN;
  END IF;

  IF v_turns >= p_limit THEN
    RETURN QUERY SELECT false, v_turns, v_date;
    RETURN;
  END IF;

  INSERT INTO public.bino_web_search_reservations
    (user_id, event_key, usage_date, status)
  VALUES (p_user_id, p_event_key, v_date, 'reserved');

  UPDATE public.bino_usage_daily AS d SET
    web_search_turns = d.web_search_turns + 1,
    updated_at = now()
  WHERE d.user_id = p_user_id AND d.usage_date = v_date
  RETURNING d.web_search_turns INTO v_turns;

  RETURN QUERY SELECT true, v_turns, v_date;
END;
$$;

COMMENT ON FUNCTION public.bino_reserve_web_search(uuid, text, integer) IS
  'Reserva uma busca web do subteto diário de forma atômica e idempotente. Somente service_role, com user_id já validado pela Edge Function.';

REVOKE ALL ON FUNCTION public.bino_reserve_web_search(uuid, text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_reserve_web_search(uuid, text, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.bino_commit_web_search(
  p_user_id uuid,
  p_event_key text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status text;
BEGIN
  UPDATE public.bino_web_search_reservations AS r SET
    status = 'committed',
    updated_at = now()
  WHERE r.user_id = p_user_id AND r.event_key = p_event_key
    AND r.status = 'reserved'
  RETURNING r.status INTO v_status;
  RETURN v_status IS NOT NULL;
END;
$$;

COMMENT ON FUNCTION public.bino_commit_web_search(uuid, text) IS
  'Confirma a reserva de busca web após grounding com sucesso: o débito fica. Somente service_role.';

REVOKE ALL ON FUNCTION public.bino_commit_web_search(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_commit_web_search(uuid, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.bino_release_web_search(
  p_user_id uuid,
  p_event_key text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_date date;
BEGIN
  UPDATE public.bino_web_search_reservations AS r SET
    status = 'released',
    updated_at = now()
  WHERE r.user_id = p_user_id AND r.event_key = p_event_key
    AND r.status = 'reserved'
  RETURNING r.usage_date INTO v_date;

  IF v_date IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.bino_usage_daily AS d SET
    web_search_turns = GREATEST(d.web_search_turns - 1, 0),
    updated_at = now()
  WHERE d.user_id = p_user_id AND d.usage_date = v_date;

  RETURN true;
END;
$$;

COMMENT ON FUNCTION public.bino_release_web_search(uuid, text) IS
  'Devolve a vaga de busca web quando o grounding falha: débito só no sucesso. Somente service_role.';

REVOKE ALL ON FUNCTION public.bino_release_web_search(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_release_web_search(uuid, text)
  TO service_role;

-- Telemetria ganha busca web, estado e domínios das fontes. Troca de
-- assinatura exige derrubar a antiga antes, senão o PostgREST fica
-- ambíguo. O contador diário de buscas mora na reserva, não aqui:
-- registrar o evento não debita de novo.
DROP FUNCTION IF EXISTS public.bino_record_usage(
  uuid, text, text, text, text, text, integer, integer, bigint, text, text,
  text, text[]
);

CREATE FUNCTION public.bino_record_usage(
  p_user_id uuid,
  p_channel text,
  p_event_type text,
  p_media_kind text DEFAULT 'text',
  p_provider text DEFAULT NULL,
  p_model text DEFAULT NULL,
  p_input_tokens integer DEFAULT 0,
  p_output_tokens integer DEFAULT 0,
  p_estimated_cost_micro_usd bigint DEFAULT 0,
  p_whatsapp_window text DEFAULT NULL,
  p_event_key text DEFAULT NULL,
  p_route text DEFAULT NULL,
  p_kb_slugs text[] DEFAULT '{}',
  p_web_search boolean DEFAULT false,
  p_web_search_status text DEFAULT NULL,
  p_web_sources text[] DEFAULT '{}'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_date date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_id uuid;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id é obrigatório';
  END IF;
  IF p_route IS NOT NULL AND p_route NOT IN ('financeira', 'tecnica') THEN
    RAISE EXCEPTION 'rota inválida';
  END IF;
  IF p_web_search_status IS NOT NULL
     AND p_web_search_status NOT IN ('sucesso', 'fallback', 'limite') THEN
    RAISE EXCEPTION 'estado de busca web inválido';
  END IF;

  INSERT INTO public.bino_usage_events (
    user_id, channel, event_type, media_kind, provider, model,
    input_tokens, output_tokens, estimated_cost_micro_usd, whatsapp_window,
    event_key, route, kb_slugs, web_search, web_search_status, web_sources
  ) VALUES (
    p_user_id, p_channel, p_event_type, p_media_kind, p_provider, p_model,
    GREATEST(p_input_tokens, 0), GREATEST(p_output_tokens, 0),
    GREATEST(p_estimated_cost_micro_usd, 0), p_whatsapp_window, p_event_key,
    p_route, COALESCE(p_kb_slugs, '{}'), COALESCE(p_web_search, false),
    p_web_search_status, COALESCE(p_web_sources, '{}')
  )
  ON CONFLICT (user_id, event_key) WHERE event_key IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT e.id INTO v_id
    FROM public.bino_usage_events AS e
    WHERE e.user_id = p_user_id AND e.event_key = p_event_key;
    RETURN v_id;
  END IF;

  INSERT INTO public.bino_usage_daily (user_id, usage_date)
  VALUES (p_user_id, v_date)
  ON CONFLICT ON CONSTRAINT bino_usage_daily_pkey DO NOTHING;

  UPDATE public.bino_usage_daily AS d SET
    whatsapp_free_messages = d.whatsapp_free_messages
      + CASE WHEN p_whatsapp_window = 'free_24h' THEN 1 ELSE 0 END,
    whatsapp_template_messages = d.whatsapp_template_messages
      + CASE WHEN p_whatsapp_window = 'template_outside' THEN 1 ELSE 0 END,
    input_tokens = d.input_tokens + GREATEST(p_input_tokens, 0),
    output_tokens = d.output_tokens + GREATEST(p_output_tokens, 0),
    estimated_cost_micro_usd = d.estimated_cost_micro_usd
      + GREATEST(p_estimated_cost_micro_usd, 0),
    updated_at = now()
  WHERE d.user_id = p_user_id AND d.usage_date = v_date;

  RETURN v_id;
END;
$$;

COMMENT ON FUNCTION public.bino_record_usage(uuid, text, text, text, text, text, integer, integer, bigint, text, text, text, text[], boolean, text, text[]) IS
  'Registra evento de uso do Bino e soma os contadores do dia, com rota, slugs da biblioteca e estado da busca web. Somente service_role.';

REVOKE ALL ON FUNCTION public.bino_record_usage(uuid, text, text, text, text, text, integer, integer, bigint, text, text, text, text[], boolean, text, text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_record_usage(uuid, text, text, text, text, text, integer, integer, bigint, text, text, text, text[], boolean, text, text[])
  TO service_role;

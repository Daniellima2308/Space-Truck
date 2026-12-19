-- Robô WhatsApp oficial: um número, atendimento e Bino Command.
-- Nenhum segredo Meta aqui. Tabelas sem acesso de cliente; webhook
-- só escreve depois de validar assinatura HMAC da Meta.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS public.whatsapp_links (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  phone_e164 text NOT NULL CHECK (phone_e164 ~ '^55[0-9]{10,11}$'),
  verified_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_links_phone_active_idx ON public.whatsapp_links(phone_e164) WHERE revoked_at IS NULL;
CREATE TABLE IF NOT EXISTS public.whatsapp_link_attempts (phone_e164 text PRIMARY KEY, attempts integer NOT NULL DEFAULT 0, window_started_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.whatsapp_link_codes (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.whatsapp_sessions (
  phone_e164 text PRIMARY KEY CHECK (phone_e164 ~ '^55[0-9]{10,11}$'),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  mode text NOT NULL DEFAULT 'support' CHECK (mode IN ('support','bino','human','ambiguous')),
  pending_proposal jsonb,
  pending_ambiguous_text text,
  pending_ambiguous_expires_at timestamptz,
  pending_expires_at timestamptz,
  last_record_table text CHECK (last_record_table IN ('expenses','fuelings','freights')),
  last_record_id uuid,
  last_record_at timestamptz,
  human_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.whatsapp_events (
  message_id text PRIMARY KEY,
  phone_hash text NOT NULL,
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','done','failed')),
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.whatsapp_support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  phone_e164 text NOT NULL,
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 4000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.whatsapp_link_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_link_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_support_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_link_attempts, public.whatsapp_links, public.whatsapp_link_codes,
  public.whatsapp_sessions, public.whatsapp_events,
  public.whatsapp_support_tickets FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_whatsapp_link_code()
RETURNS TABLE(code text, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_code text; v_try integer:=0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'auth required'; END IF;
  LOOP
    v_try:=v_try+1; v_code:=lpad(((get_byte(gen_random_bytes(3),0)*65536+get_byte(gen_random_bytes(3),1)*256+get_byte(gen_random_bytes(3),2))%1000000)::text,6,'0');
    BEGIN
      INSERT INTO public.whatsapp_link_codes(user_id,code_hash,expires_at,attempts)
      VALUES(auth.uid(), encode(digest(v_code,'sha256'),'hex'), now()+interval '10 minutes',0)
      ON CONFLICT(user_id) DO UPDATE SET code_hash=EXCLUDED.code_hash,
        expires_at=EXCLUDED.expires_at, attempts=0, created_at=now();
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_try>=20 THEN RAISE; END IF;
    END;
  END LOOP;
  RETURN QUERY SELECT v_code, now()+interval '10 minutes';
END $$;
REVOKE ALL ON FUNCTION public.create_whatsapp_link_code() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_whatsapp_link_code() TO authenticated;

CREATE OR REPLACE FUNCTION public.revoke_whatsapp_link()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  UPDATE public.whatsapp_links SET revoked_at=now() WHERE user_id=auth.uid();
  DELETE FROM public.whatsapp_link_codes WHERE user_id=auth.uid();
$$;
REVOKE ALL ON FUNCTION public.revoke_whatsapp_link() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revoke_whatsapp_link() TO authenticated;

-- Só service_role (webhook assinado) reivindica código.
CREATE OR REPLACE FUNCTION public.claim_whatsapp_link(p_phone text,p_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions AS $$
DECLARE v_user uuid; v_attempts integer;
BEGIN
  INSERT INTO public.whatsapp_link_attempts(phone_e164,attempts,window_started_at)
  VALUES(p_phone,1,now()) ON CONFLICT(phone_e164) DO UPDATE SET
    attempts=CASE WHEN whatsapp_link_attempts.window_started_at<now()-interval '10 minutes' THEN 1 ELSE whatsapp_link_attempts.attempts+1 END,
    window_started_at=CASE WHEN whatsapp_link_attempts.window_started_at<now()-interval '10 minutes' THEN now() ELSE whatsapp_link_attempts.window_started_at END
  RETURNING attempts INTO v_attempts;
  IF v_attempts>5 THEN RETURN NULL; END IF;
  SELECT user_id INTO v_user FROM public.whatsapp_link_codes
   WHERE code_hash=encode(digest(p_code,'sha256'),'hex')
     AND expires_at>now() AND attempts<5
   FOR UPDATE;
  IF v_user IS NULL THEN
    UPDATE public.whatsapp_link_codes SET attempts=attempts+1
     WHERE code_hash=encode(digest(p_code,'sha256'),'hex');
    RETURN NULL;
  END IF;
  INSERT INTO public.whatsapp_links(user_id,phone_e164,verified_at,revoked_at)
  VALUES(v_user,p_phone,now(),NULL)
  ON CONFLICT(user_id) DO UPDATE SET phone_e164=EXCLUDED.phone_e164,
    verified_at=now(), revoked_at=NULL;
  DELETE FROM public.whatsapp_link_codes WHERE user_id=v_user;
  INSERT INTO public.whatsapp_sessions(phone_e164,user_id,mode)
  VALUES(p_phone,v_user,'bino')
  ON CONFLICT(phone_e164) DO UPDATE SET user_id=v_user,mode='bino',updated_at=now();
  RETURN v_user;
END $$;
REVOKE ALL ON FUNCTION public.claim_whatsapp_link(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_whatsapp_link(text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.whatsapp_context(p_phone text)
RETURNS TABLE(user_id uuid, plan text, mode text, pending_proposal jsonb,
  pending_expires_at timestamptz, pending_ambiguous_text text,
  pending_ambiguous_expires_at timestamptz, last_record_table text, last_record_id uuid,
  last_record_at timestamptz, human_until timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  SELECT l.user_id,
    CASE WHEN EXISTS(SELECT 1 FROM public.user_plan_grants g
      WHERE g.user_id=l.user_id AND g.plan='command'
        AND g.starts_at<=now() AND g.ends_at>now()) THEN 'command' ELSE 'base' END,
    COALESCE(s.mode,'support'), s.pending_proposal,s.pending_expires_at,s.pending_ambiguous_text,s.pending_ambiguous_expires_at,
    s.last_record_table,s.last_record_id,s.last_record_at,s.human_until
  FROM (SELECT p_phone AS phone) p
  LEFT JOIN public.whatsapp_links l ON l.phone_e164=p.phone AND l.revoked_at IS NULL
  LEFT JOIN public.whatsapp_sessions s ON s.phone_e164=p.phone;
$$;
REVOKE ALL ON FUNCTION public.whatsapp_context(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_context(text) TO service_role;

-- Confirmação atômica: vínculo + Command + proposta pendente + viagem aberta.
CREATE OR REPLACE FUNCTION public.whatsapp_confirm_launch(p_phone text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.whatsapp_sessions%ROWTYPE; p jsonb; v_trip uuid; v_id uuid;
  v_kind text; v_table text; v_status text; v_vehicle uuid; v_km double precision;
  v_percent double precision;
BEGIN
  SELECT * INTO s FROM public.whatsapp_sessions WHERE phone_e164=p_phone FOR UPDATE;
  IF NOT FOUND OR s.user_id IS NULL OR s.pending_proposal IS NULL
     OR s.pending_expires_at<=now() THEN RETURN jsonb_build_object('outcome','no_pending'); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.whatsapp_links l WHERE l.user_id=s.user_id
      AND l.phone_e164=p_phone AND l.revoked_at IS NULL) THEN
    RETURN jsonb_build_object('outcome','not_linked'); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.user_plan_grants g WHERE g.user_id=s.user_id
      AND g.plan='command' AND g.starts_at<=now() AND g.ends_at>now()) THEN
    RETURN jsonb_build_object('outcome','not_command'); END IF;
  p:=s.pending_proposal; v_kind:=p->>'kind'; v_id:=(p->>'idempotencyKey')::uuid;
  v_trip:=(p->>'tripId')::uuid;
  SELECT status,vehicle_id INTO v_status,v_vehicle FROM public.trips
   WHERE id=v_trip AND user_id=s.user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome','trip_not_found'); END IF;
  IF v_status<>'open' THEN RETURN jsonb_build_object('outcome','trip_closed'); END IF;
  SELECT current_km,default_commission_percent INTO v_km,v_percent
    FROM public.vehicles WHERE id=v_vehicle AND user_id=s.user_id;
  IF v_kind='despesa' THEN
    v_table:='expenses';
    INSERT INTO public.expenses(id,trip_id,user_id,category,description,value,date)
    VALUES(v_id,v_trip,s.user_id,p->>'category',COALESCE(p->>'description',p->>'categoryLabel','Despesa'),
      (p->>'value')::double precision,p->>'date') ON CONFLICT(id) DO NOTHING;
  ELSIF v_kind='abastecimento' THEN
    v_table:='fuelings';
    INSERT INTO public.fuelings(id,trip_id,user_id,station,total_value,liters,price_per_liter,km_current,full_tank,average,date)
    VALUES(v_id,v_trip,s.user_id,COALESCE(p->>'station','Não informado'),(p->>'value')::double precision,
      COALESCE((p->>'liters')::double precision,0),
      CASE WHEN COALESCE((p->>'liters')::double precision,0)>0
        THEN round(((p->>'value')::double precision/(p->>'liters')::double precision)::numeric,2)::double precision ELSE 0 END,
      (p->>'kmCurrent')::double precision,(p->>'fullTank')::boolean,0,p->>'date')
    ON CONFLICT(id) DO NOTHING;
  ELSIF v_kind='frete' THEN
    v_table:='freights';
    INSERT INTO public.freights(id,trip_id,user_id,origin,destination,km_initial,km_final,gross_value,commission_percent,commission_value,status)
    VALUES(v_id,v_trip,s.user_id,p->>'origin',p->>'destination',COALESCE(v_km,0),0,
      (p->>'value')::double precision,
      CASE WHEN v_percent>0 AND v_percent<=100 THEN v_percent ELSE 0 END,
      round(((p->>'value')::double precision*
        (CASE WHEN v_percent>0 AND v_percent<=100 THEN v_percent ELSE 0 END)/100)::numeric,2)::double precision,
      CASE WHEN EXISTS(SELECT 1 FROM public.freights f WHERE f.trip_id=v_trip
        AND f.user_id=s.user_id AND f.status IN ('in_progress','planned'))
        THEN 'planned' ELSE 'in_progress' END)
    ON CONFLICT(id) DO NOTHING;
  ELSE RETURN jsonb_build_object('outcome','invalid'); END IF;
  UPDATE public.whatsapp_sessions SET pending_proposal=NULL,pending_expires_at=NULL,
    last_record_table=v_table,last_record_id=v_id,last_record_at=now(),mode='bino',updated_at=now()
   WHERE phone_e164=p_phone;
  RETURN jsonb_build_object('outcome','inserted','table',v_table,'id',v_id);
END $$;
REVOKE ALL ON FUNCTION public.whatsapp_confirm_launch(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_confirm_launch(text) TO service_role;

CREATE OR REPLACE FUNCTION public.whatsapp_undo_last(p_phone text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.whatsapp_sessions%ROWTYPE; n integer;
BEGIN
  SELECT * INTO s FROM public.whatsapp_sessions WHERE phone_e164=p_phone FOR UPDATE;
  IF NOT FOUND OR s.user_id IS NULL OR s.last_record_id IS NULL
     OR s.last_record_at<now()-interval '24 hours' THEN
    RETURN jsonb_build_object('outcome','nothing'); END IF;
  IF s.last_record_table='expenses' THEN
    DELETE FROM public.expenses WHERE id=s.last_record_id AND user_id=s.user_id;
  ELSIF s.last_record_table='fuelings' THEN
    DELETE FROM public.fuelings WHERE id=s.last_record_id AND user_id=s.user_id;
  ELSE DELETE FROM public.freights WHERE id=s.last_record_id AND user_id=s.user_id; END IF;
  GET DIAGNOSTICS n=ROW_COUNT;
  UPDATE public.whatsapp_sessions SET last_record_table=NULL,last_record_id=NULL,
    last_record_at=NULL,updated_at=now() WHERE phone_e164=p_phone;
  RETURN jsonb_build_object('outcome',CASE WHEN n>0 THEN 'undone' ELSE 'already_undone' END);
END $$;
REVOKE ALL ON FUNCTION public.whatsapp_undo_last(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_undo_last(text) TO service_role;

-- PR 5.0: raiz do cancelamento no WhatsApp, sem virada para o
-- cérebro unificado (5.1). Botão carrega chave+versão e a sessão
-- só confirma/limpa o pendente exato que o motorista viu, sob a
-- mesma trava da linha. A função antiga de um argumento fica para
-- rollback do webhook; o webhook novo usa só as assinaturas novas.

CREATE OR REPLACE FUNCTION public.whatsapp_confirm_launch(p_phone text, p_idempotency_key uuid, p_version integer)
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
  -- Botão antigo, de outra chave ou de versão anterior à correção
  -- não confirma o pendente atual. Legado sem versão vale como 1.
  IF p_idempotency_key IS NULL OR p_version IS NULL OR p_version < 1
     OR v_id <> p_idempotency_key
     OR (CASE WHEN p->>'version' ~ '^[1-9][0-9]*$'
              THEN (p->>'version')::integer ELSE 1 END) <> p_version THEN
    RETURN jsonb_build_object('outcome','stale');
  END IF;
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
    pending_ambiguous_text=NULL,pending_ambiguous_expires_at=NULL,
    last_record_table=v_table,last_record_id=v_id,last_record_at=now(),mode='bino',updated_at=now()
   WHERE phone_e164=p_phone;
  RETURN jsonb_build_object('outcome','inserted','table',v_table,'id',v_id);
END $$;

REVOKE ALL ON FUNCTION public.whatsapp_confirm_launch(text,uuid,integer)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_confirm_launch(text,uuid,integer)
  TO service_role;

-- Limpeza atômica de proposta + coleta/ambiguidade. O chamador
-- passa o retrato que leu; se outro cartão entrou no meio, o
-- resultado é stale e o pendente novo fica intacto.
CREATE OR REPLACE FUNCTION public.whatsapp_clear_pending(
  p_phone text,
  p_idempotency_key uuid,
  p_version integer,
  p_ambiguous_text text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.whatsapp_sessions%ROWTYPE; v_id uuid; v_version integer;
BEGIN
  SELECT * INTO s FROM public.whatsapp_sessions
   WHERE phone_e164=p_phone FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome','no_pending');
  END IF;
  IF s.pending_proposal IS NOT NULL THEN
    v_id:=(s.pending_proposal->>'idempotencyKey')::uuid;
    v_version:=CASE WHEN s.pending_proposal->>'version' ~ '^[1-9][0-9]*$'
                    THEN (s.pending_proposal->>'version')::integer ELSE 1 END;
    IF p_idempotency_key IS NULL OR p_version IS NULL OR p_version < 1
       OR v_id <> p_idempotency_key OR v_version <> p_version THEN
      RETURN jsonb_build_object('outcome','stale');
    END IF;
  END IF;
  IF s.pending_ambiguous_text IS NOT NULL
     AND (p_ambiguous_text IS NULL
          OR s.pending_ambiguous_text <> p_ambiguous_text) THEN
    RETURN jsonb_build_object('outcome','stale');
  END IF;
  IF s.pending_proposal IS NULL AND s.pending_ambiguous_text IS NULL THEN
    RETURN jsonb_build_object('outcome','no_pending');
  END IF;
  UPDATE public.whatsapp_sessions
     SET pending_proposal=NULL,pending_expires_at=NULL,
         pending_ambiguous_text=NULL,pending_ambiguous_expires_at=NULL,
         mode=CASE WHEN mode='ambiguous' THEN 'bino' ELSE mode END,
         updated_at=now()
   WHERE phone_e164=p_phone;
  RETURN jsonb_build_object('outcome','cleared');
END $$;
REVOKE ALL ON FUNCTION public.whatsapp_clear_pending(text,uuid,integer,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_clear_pending(text,uuid,integer,text)
  TO service_role;

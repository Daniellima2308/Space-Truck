-- Tela do app para o vínculo WhatsApp: status mascarado do próprio
-- usuário, freio na geração de código e revogação que também limpa
-- sessão/proposta pendente. Nenhum telefone inteiro sai para o
-- cliente; só os 4 últimos dígitos.
CREATE OR REPLACE FUNCTION public.get_my_whatsapp_link()
RETURNS TABLE(linked boolean, phone_masked text, verified_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  SELECT
    l.user_id IS NOT NULL,
    CASE WHEN l.user_id IS NULL THEN NULL
      WHEN length(l.phone_e164) = 12
        THEN '+55 ** ****-' || right(l.phone_e164, 4)
      ELSE '+55 ** *****-' || right(l.phone_e164, 4) END,
    l.verified_at
  FROM (SELECT auth.uid() AS uid) me
  LEFT JOIN public.whatsapp_links l
    ON l.user_id = me.uid AND l.revoked_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.get_my_whatsapp_link() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_whatsapp_link() TO authenticated;

-- Gerar código é só Command vigente, conferido no banco (a tela não
-- é trava). Lock por usuário serializa gerar/reivindicar/revogar;
-- um código por minuto, inclusive na primeira geração concorrente.
CREATE OR REPLACE FUNCTION public.create_whatsapp_link_code()
RETURNS TABLE(code text, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_code text; v_try integer:=0; v_last timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'auth required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('whatsapp_link:' || auth.uid()::text));
  IF NOT EXISTS (
    SELECT 1 FROM public.user_plan_grants g
     WHERE g.user_id = auth.uid() AND g.plan = 'command'
       AND g.starts_at <= now() AND g.ends_at > now()
  ) THEN
    RAISE EXCEPTION 'command required';
  END IF;
  SELECT created_at INTO v_last FROM public.whatsapp_link_codes
   WHERE user_id=auth.uid() FOR UPDATE;
  IF v_last IS NOT NULL AND v_last > now() - interval '1 minute' THEN
    RAISE EXCEPTION 'wait before generating another code';
  END IF;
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
REVOKE ALL ON FUNCTION public.create_whatsapp_link_code() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_whatsapp_link_code() TO authenticated;

-- Revogar corta vínculo e qualquer proposta/sessão do usuário (todos
-- os telefones já associados) na mesma transação. O código vira
-- lápide vencida mantendo created_at: revogar não fura o freio de
-- um código por minuto.
CREATE OR REPLACE FUNCTION public.revoke_whatsapp_link()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions AS $$
DECLARE v_phone text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'auth required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('whatsapp_link:' || auth.uid()::text));
  SELECT phone_e164 INTO v_phone FROM public.whatsapp_links
   WHERE user_id=auth.uid() AND revoked_at IS NULL FOR UPDATE;
  UPDATE public.whatsapp_links SET revoked_at=now() WHERE user_id=auth.uid();
  UPDATE public.whatsapp_link_codes
     SET code_hash=encode(digest(gen_random_bytes(32),'sha256'),'hex'),
         expires_at=now(), attempts=5
   WHERE user_id=auth.uid();
  UPDATE public.whatsapp_sessions
     SET user_id=NULL, mode='support', pending_proposal=NULL,
         pending_expires_at=NULL, pending_ambiguous_text=NULL,
         pending_ambiguous_expires_at=NULL, human_until=NULL,
         last_record_table=NULL, last_record_id=NULL,
         last_record_at=NULL, updated_at=now()
   WHERE user_id=auth.uid()
      OR (v_phone IS NOT NULL AND phone_e164=v_phone);
END $$;
REVOKE ALL ON FUNCTION public.revoke_whatsapp_link() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_whatsapp_link() TO authenticated;

-- Reivindicar serializa com gerar/revogar pelo mesmo lock por
-- usuário e reconfere o código depois do lock: revogação concorrente
-- não deixa vínculo renascer. Código usado vira lápide (created_at
-- preservado pro freio) e sessões de telefones antigos são limpas.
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
     AND expires_at>now() AND attempts<5;
  IF v_user IS NULL THEN
    UPDATE public.whatsapp_link_codes SET attempts=attempts+1
     WHERE code_hash=encode(digest(p_code,'sha256'),'hex');
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('whatsapp_link:' || v_user::text));
  IF NOT EXISTS (
    SELECT 1 FROM public.whatsapp_link_codes
     WHERE user_id=v_user
       AND code_hash=encode(digest(p_code,'sha256'),'hex')
       AND expires_at>now() AND attempts<5
     FOR UPDATE
  ) THEN
    RETURN NULL;
  END IF;
  UPDATE public.whatsapp_sessions
     SET user_id=NULL, mode='support', pending_proposal=NULL,
         pending_expires_at=NULL, pending_ambiguous_text=NULL,
         pending_ambiguous_expires_at=NULL, human_until=NULL,
         last_record_table=NULL, last_record_id=NULL,
         last_record_at=NULL, updated_at=now()
   WHERE user_id=v_user AND phone_e164<>p_phone;
  INSERT INTO public.whatsapp_links(user_id,phone_e164,verified_at,revoked_at)
  VALUES(v_user,p_phone,now(),NULL)
  ON CONFLICT(user_id) DO UPDATE SET phone_e164=EXCLUDED.phone_e164,
    verified_at=now(), revoked_at=NULL;
  UPDATE public.whatsapp_link_codes
     SET code_hash=encode(digest(gen_random_bytes(32),'sha256'),'hex'),
         expires_at=now(), attempts=5
   WHERE user_id=v_user;
  INSERT INTO public.whatsapp_sessions(phone_e164,user_id,mode)
  VALUES(p_phone,v_user,'bino')
  ON CONFLICT(phone_e164) DO UPDATE SET user_id=v_user,mode='bino',
    pending_proposal=NULL,pending_expires_at=NULL,
    pending_ambiguous_text=NULL,pending_ambiguous_expires_at=NULL,
    human_until=NULL,updated_at=now();
  RETURN v_user;
END $$;
REVOKE ALL ON FUNCTION public.claim_whatsapp_link(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_whatsapp_link(text,text) TO service_role;

-- Contexto devolve updated_at da sessão: limpar proposta antiga só
-- vale se ninguém gravou estado mais novo enquanto a foto era lida.
DROP FUNCTION IF EXISTS public.whatsapp_context(text);
CREATE FUNCTION public.whatsapp_context(p_phone text)
RETURNS TABLE(user_id uuid, plan text, mode text, pending_proposal jsonb,
  pending_expires_at timestamptz, pending_ambiguous_text text,
  pending_ambiguous_expires_at timestamptz, last_record_table text, last_record_id uuid,
  last_record_at timestamptz, human_until timestamptz, session_updated_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  SELECT l.user_id,
    CASE WHEN EXISTS(SELECT 1 FROM public.user_plan_grants g
      WHERE g.user_id=l.user_id AND g.plan='command'
        AND g.starts_at<=now() AND g.ends_at>now()) THEN 'command' ELSE 'base' END,
    COALESCE(s.mode,'support'), s.pending_proposal,s.pending_expires_at,s.pending_ambiguous_text,s.pending_ambiguous_expires_at,
    s.last_record_table,s.last_record_id,s.last_record_at,s.human_until,s.updated_at
  FROM (SELECT p_phone AS phone) p
  LEFT JOIN public.whatsapp_links l ON l.phone_e164=p.phone AND l.revoked_at IS NULL
  LEFT JOIN public.whatsapp_sessions s ON s.phone_e164=p.phone;
$$;
REVOKE ALL ON FUNCTION public.whatsapp_context(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_context(text) TO service_role;

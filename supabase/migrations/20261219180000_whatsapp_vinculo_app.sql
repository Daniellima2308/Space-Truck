-- Tela do app para o vínculo WhatsApp: status mascarado do próprio
-- usuário, freio na geração de código e revogação que também limpa
-- sessão/proposta pendente do telefone. Nenhum telefone inteiro sai
-- para o cliente; só os 4 últimos dígitos.
CREATE OR REPLACE FUNCTION public.get_my_whatsapp_link()
RETURNS TABLE(linked boolean, phone_masked text, verified_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  SELECT
    l.user_id IS NOT NULL,
    CASE WHEN l.user_id IS NULL THEN NULL
      ELSE '+55 ** *****-' || right(l.phone_e164, 4) END,
    l.verified_at
  FROM (SELECT auth.uid() AS uid) me
  LEFT JOIN public.whatsapp_links l
    ON l.user_id = me.uid AND l.revoked_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.get_my_whatsapp_link() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_whatsapp_link() TO authenticated;

-- Gerar código novo invalida o anterior; sem freio, conta logada
-- poderia martelar a RPC. Um código por minuto basta para a tela.
CREATE OR REPLACE FUNCTION public.create_whatsapp_link_code()
RETURNS TABLE(code text, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_code text; v_try integer:=0; v_last timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'auth required'; END IF;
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

-- Revogar corta vínculo, código pendente e qualquer proposta/sessão
-- daquele telefone na mesma transação.
CREATE OR REPLACE FUNCTION public.revoke_whatsapp_link()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_phone text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'auth required'; END IF;
  SELECT phone_e164 INTO v_phone FROM public.whatsapp_links
   WHERE user_id=auth.uid() AND revoked_at IS NULL FOR UPDATE;
  UPDATE public.whatsapp_links SET revoked_at=now() WHERE user_id=auth.uid();
  DELETE FROM public.whatsapp_link_codes WHERE user_id=auth.uid();
  IF v_phone IS NOT NULL THEN
    UPDATE public.whatsapp_sessions
       SET user_id=NULL, mode='support', pending_proposal=NULL,
           pending_expires_at=NULL, pending_ambiguous_text=NULL,
           pending_ambiguous_expires_at=NULL, human_until=NULL,
           last_record_table=NULL, last_record_id=NULL,
           last_record_at=NULL, updated_at=now()
     WHERE phone_e164=v_phone;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.revoke_whatsapp_link() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_whatsapp_link() TO authenticated;

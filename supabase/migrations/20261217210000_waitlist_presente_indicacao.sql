-- ========================
-- FILA DO ACESSO ANTECIPADO: presente, indicação e origem do link
-- ========================
-- Decisões do Daniel (18/12/2026): credencial numerada pós-cadastro,
-- número fixo por ordem de chegada (ninguém fura, nem indicando);
-- indicação simples: 3 parceiros com e-mail confirmado = 1 mês grátis no plano Command,
-- registrado em waitlist_referral_rewards (auditável). Origem do link
-- registrada sem furar a fila.
--
-- Anti-fraude por desenho:
-- - referred_by é gravado uma única vez, no nascimento do perfil, a
--   partir do código de indicação do metadata; autoindicação é ignorada.
-- - Crédito de indicação só conta com e-mail confirmado
--   (auth.users.email_confirmed_at), calculado na leitura, sem coluna
--   de pontos que o cliente possa manipular.
-- - Origem aceita só valores curtos e sanitizados (allowlist de formato).
-- - A posição é calculada no servidor; o cliente nunca escreve nela.
--
-- Aplicação em produção: manual, com confirmação explícita do Daniel
-- (workflow deploy-supabase-migrations é preview-only no push).

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS referral_code TEXT,
  ADD COLUMN IF NOT EXISTS referred_by UUID REFERENCES public.profiles(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS signup_origin TEXT,
  ADD COLUMN IF NOT EXISTS signup_keyword TEXT,
  ADD COLUMN IF NOT EXISTS signup_post TEXT;

-- Código pessoal curto e legível pra compartilhar (ex.: BINO-7K2QX9).
-- Backfill dos perfis existentes + default pros próximos.
CREATE OR REPLACE FUNCTION public.generate_referral_code()
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SET search_path = public
AS $$
DECLARE
  alphabet CONSTANT TEXT := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code TEXT;
  i INT;
BEGIN
  LOOP
    code := 'BINO-';
    FOR i IN 1..6 LOOP
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.profiles WHERE referral_code = code);
  END LOOP;
  RETURN code;
END;
$$;

UPDATE public.profiles
SET referral_code = public.generate_referral_code()
WHERE referral_code IS NULL;

ALTER TABLE public.profiles
  ALTER COLUMN referral_code SET DEFAULT public.generate_referral_code(),
  ALTER COLUMN referral_code SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_referral_code
  ON public.profiles (referral_code);
CREATE INDEX IF NOT EXISTS idx_profiles_referred_by
  ON public.profiles (referred_by);
CREATE INDEX IF NOT EXISTS idx_profiles_waitlist_order
  ON public.profiles (access_status, created_at);

-- Sanitiza marca de origem: só letras/números/-/_ , curto, minúsculo.
CREATE OR REPLACE FUNCTION public.sanitize_signup_mark(raw TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT NULLIF(left(regexp_replace(lower(COALESCE(raw, '')), '[^a-z0-9_-]', '', 'g'), 40), '');
$$;

-- Nascimento do perfil: registra indicação e origem vindas do metadata
-- do cadastro (e-mail/senha) ou do aceite pendente gravado no primeiro
-- acesso (Google). O link não fura a fila: access_status continua
-- 'waitlisted' e a ordem é só a de chegada (ver get_my_waitlist).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  normalized_email TEXT := lower(COALESCE(NEW.email, ''));
  bootstrap_admin_email TEXT := lower(NULLIF(current_setting('app.bootstrap_admin_email', true), ''));
  is_bootstrap_admin BOOLEAN := bootstrap_admin_email IS NOT NULL
    AND normalized_email = bootstrap_admin_email;
  ref_code TEXT := upper(NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'referral_code', '')), ''));
  referrer_id UUID;
  attempt INT := 0;
BEGIN
  IF ref_code IS NOT NULL THEN
    SELECT user_id INTO referrer_id
    FROM public.profiles
    WHERE referral_code = ref_code
      AND user_id <> NEW.id;
  END IF;

  LOOP
    attempt := attempt + 1;
    BEGIN
      INSERT INTO public.profiles (
    user_id,
    display_name,
    role,
    access_status,
    approved_at,
    approved_by,
    access_status_reason,
    referred_by,
    signup_origin,
    signup_keyword,
    signup_post,
    referral_code
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email),
    CASE WHEN is_bootstrap_admin THEN 'admin' ELSE 'user' END,
    CASE WHEN is_bootstrap_admin THEN 'approved' ELSE 'waitlisted' END,
    CASE WHEN is_bootstrap_admin THEN now() ELSE NULL END,
    CASE WHEN is_bootstrap_admin THEN NEW.id ELSE NULL END,
    CASE WHEN is_bootstrap_admin THEN 'initial_admin_bootstrap' ELSE 'signup_waitlist' END,
    referrer_id,
    public.sanitize_signup_mark(NEW.raw_user_meta_data->>'signup_origin'),
    public.sanitize_signup_mark(NEW.raw_user_meta_data->>'signup_keyword'),
    public.sanitize_signup_mark(NEW.raw_user_meta_data->>'signup_post'),
    public.generate_referral_code()
      )
      ON CONFLICT (user_id) DO NOTHING;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      -- Colisão rara do código aleatório: gera outro e tenta de novo,
      -- sem derrubar o cadastro de quem chegou.
      IF attempt >= 5 THEN
        RAISE;
      END IF;
    END;
  END LOOP;

  RETURN NEW;
END;
$$;

-- Google/OAuth: metadata não viaja no redirect. O front guarda origem e
-- indicação no aparelho e chama esta função no primeiro acesso; ela só
-- preenche campos ainda vazios (uma vez, sem trocar quem indicou).
CREATE OR REPLACE FUNCTION public.claim_signup_marks(
  p_referral_code TEXT DEFAULT NULL,
  p_signup_origin TEXT DEFAULT NULL,
  p_signup_keyword TEXT DEFAULT NULL,
  p_signup_post TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  referrer_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  IF p_referral_code IS NOT NULL THEN
    SELECT user_id INTO referrer_id
    FROM public.profiles
    WHERE referral_code = upper(trim(p_referral_code))
      AND user_id <> auth.uid();
  END IF;

  -- Só esta RPC pode preencher marca vazia; update direto no perfil,
  -- não (trigger prevent_waitlist_marks_tampering confere a flag).
  PERFORM set_config('app.claiming_signup_marks', 'on', true);

  UPDATE public.profiles
  SET
    referred_by = COALESCE(referred_by, referrer_id),
    signup_origin = COALESCE(signup_origin, public.sanitize_signup_mark(p_signup_origin)),
    signup_keyword = COALESCE(signup_keyword, public.sanitize_signup_mark(p_signup_keyword)),
    signup_post = COALESCE(signup_post, public.sanitize_signup_mark(p_signup_post))
  WHERE user_id = auth.uid()
    AND created_at > now() - interval '30 minutes';

  RETURN FOUND;
END;
$$;

-- Benefício de indicação registrado e auditável: 3 parceiros com
-- e-mail confirmado = 1 mês grátis no plano Command.
-- Só o servidor escreve (RLS ligada, sem policy pro cliente).
CREATE TABLE IF NOT EXISTS public.waitlist_referral_rewards (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  reward_type TEXT NOT NULL DEFAULT 'command_free_month' CHECK (reward_type = 'command_free_month'),
  confirmed_referrals_at_earn BIGINT NOT NULL CHECK (confirmed_referrals_at_earn >= 3),
  earned_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.waitlist_referral_rewards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.waitlist_referral_rewards FROM PUBLIC, anon, authenticated;

-- Leitura da credencial: posição fixa por ordem de chegada entre
-- waitlisted (indicação nunca muda a posição), código pessoal,
-- parceiros confirmados e benefício de 1 mês grátis no Command. Ao bater 3
-- confirmados, registra o benefício uma única vez (idempotente).
CREATE OR REPLACE FUNCTION public.get_my_waitlist()
RETURNS TABLE (
  queue_position BIGINT,
  referral_code TEXT,
  confirmed_referrals BIGINT,
  free_month_earned BOOLEAN,
  signup_origin TEXT,
  signup_keyword TEXT
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  confirmed_total BIGINT;
BEGIN
  SELECT count(*) INTO confirmed_total
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.user_id
  WHERE p.referred_by = auth.uid()
    AND u.email_confirmed_at IS NOT NULL;

  IF confirmed_total >= 3 AND auth.uid() IS NOT NULL THEN
    INSERT INTO public.waitlist_referral_rewards (user_id, confirmed_referrals_at_earn)
    VALUES (auth.uid(), confirmed_total)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  RETURN QUERY
  WITH ranked AS (
    SELECT
      p.user_id,
      p.referral_code,
      p.signup_origin,
      p.signup_keyword,
      row_number() OVER (ORDER BY p.created_at, p.user_id) AS position
    FROM public.profiles p
    WHERE p.access_status = 'waitlisted'
  )
  SELECT
    COALESCE(r.position, 0),
    p.referral_code,
    confirmed_total,
    EXISTS (
      SELECT 1 FROM public.waitlist_referral_rewards w WHERE w.user_id = p.user_id
    ),
    p.signup_origin,
    p.signup_keyword
  FROM public.profiles p
  LEFT JOIN ranked r ON r.user_id = p.user_id
  WHERE p.user_id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_waitlist() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_waitlist() TO authenticated;
REVOKE ALL ON FUNCTION public.claim_signup_marks(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_signup_marks(TEXT, TEXT, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.generate_referral_code() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanitize_signup_mark(TEXT) FROM PUBLIC;

-- Cliente não altera código, indicação nem origem depois do cadastro.
CREATE OR REPLACE FUNCTION public.prevent_waitlist_marks_tampering()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
    AND auth.uid() IS NOT NULL
    AND auth.role() IS DISTINCT FROM 'service_role'
    AND NOT public.is_current_user_admin()
    AND (
      NEW.referral_code IS DISTINCT FROM OLD.referral_code
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
      OR (
        COALESCE(current_setting('app.claiming_signup_marks', true), '') <> 'on'
        AND (
          NEW.referred_by IS DISTINCT FROM OLD.referred_by
          OR NEW.signup_origin IS DISTINCT FROM OLD.signup_origin
          OR NEW.signup_keyword IS DISTINCT FROM OLD.signup_keyword
          OR NEW.signup_post IS DISTINCT FROM OLD.signup_post
        )
      )
    )
  THEN
    RAISE EXCEPTION 'Waitlist marks are set once at signup';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_waitlist_marks_tampering ON public.profiles;
CREATE TRIGGER prevent_waitlist_marks_tampering
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_waitlist_marks_tampering();

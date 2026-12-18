-- ========================
-- FILA DO ACESSO ANTECIPADO: lotes, aviso e resgate do mês Command
-- ========================
-- Decisões do Daniel (17-18/12/2026): acesso antecipado em lotes por
-- ordem de chegada; o Bino organiza a fila e o Daniel só aprova o lote
-- (cartão único, sem planilha, ninguém entra sem o sim dele); aviso por
-- e-mail quando o lote abre; indicação 3 parceiros confirmados =
-- 1 mês grátis no plano Command, resgatável uma única vez quando a
-- pessoa entra (lançamento pra ela), sem cobrar nada.
--
-- Anti-fraude por desenho:
-- - Só admin aprovado cria/aprova lote (is_current_user_admin).
-- - A ordem é sempre created_at (chegada); lote nunca fura a fila e
--   um usuário só entra em um lote (PK em waitlist_batch_members).
-- - Aprovar o lote é a única porta que muda waitlisted -> approved
--   neste fluxo, de forma atômica, com registro de quem aprovou.
-- - Resgate: só o dono, só com benefício ganho (3 confirmados), só
--   depois de aprovado, uma única vez (PK + redeemed_at), concessão
--   de plano auditável em user_plan_grants. Cliente não escreve em
--   nenhuma destas tabelas (RLS ligada, sem policy pro cliente).
-- - Aviso: cada membro nasce com notification_status='pending'; só a
--   Edge Function (service_role) marca sent/failed. Sem provedor de
--   e-mail configurado, fica 'pending'/'failed' nomeado, nunca "sent"
--   fingido.
--
-- Aplicação em produção: manual, com confirmação explícita do Daniel
-- (workflow deploy-supabase-migrations é preview-only no push).

-- Lotes de liberação -------------------------------------------------
CREATE TABLE IF NOT EXISTS public.waitlist_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_number INT NOT NULL UNIQUE CHECK (batch_number > 0),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'released', 'cancelled')),
  requested_size INT NOT NULL CHECK (requested_size BETWEEN 1 AND 1000),
  created_by UUID REFERENCES public.profiles(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_by UUID REFERENCES public.profiles(user_id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  released_at TIMESTAMPTZ
);
ALTER TABLE public.waitlist_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.waitlist_batches FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.waitlist_batch_members (
  batch_id UUID NOT NULL REFERENCES public.waitlist_batches(id) ON DELETE CASCADE,
  -- Um usuário, um lote: impossível liberar a mesma pessoa duas vezes
  -- ou ela aparecer em dois lotes ao mesmo tempo.
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  queue_position_at_selection BIGINT NOT NULL CHECK (queue_position_at_selection > 0),
  notification_channel TEXT NOT NULL DEFAULT 'email'
    CHECK (notification_channel IN ('email')),
  notification_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (notification_status IN ('pending', 'sending', 'sent', 'failed')),
  notification_attempts INT NOT NULL DEFAULT 0 CHECK (notification_attempts >= 0),
  notified_at TIMESTAMPTZ,
  notification_error TEXT,
  notification_claimed_at TIMESTAMPTZ,
  PRIMARY KEY (batch_id, user_id)
);
ALTER TABLE public.waitlist_batch_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.waitlist_batch_members FROM PUBLIC, anon, authenticated;
CREATE INDEX IF NOT EXISTS idx_waitlist_batch_members_pending
  ON public.waitlist_batch_members (notification_status)
  WHERE notification_status <> 'sent';

-- Resgate do benefício ----------------------------------------------
ALTER TABLE public.waitlist_referral_rewards
  ADD COLUMN IF NOT EXISTS redeemed_at TIMESTAMPTZ;

-- Concessão de plano auditável: é isto que o app lê pra saber o plano
-- vigente enquanto não existe cobrança/assinatura. Sem cobrança: o
-- mês Command de indicação é concessão, não venda.
CREATE TABLE IF NOT EXISTS public.user_plan_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  plan TEXT NOT NULL CHECK (plan IN ('orbit', 'command')),
  source TEXT NOT NULL CHECK (source IN ('referral_reward', 'manual_admin')),
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  -- Um resgate de indicação por pessoa, pra sempre.
  UNIQUE (user_id, source)
);
ALTER TABLE public.user_plan_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_plan_grants FROM PUBLIC, anon, authenticated;
CREATE INDEX IF NOT EXISTS idx_user_plan_grants_active
  ON public.user_plan_grants (user_id, ends_at);

-- Visão do admin: fila e próximo lote --------------------------------
-- E-mail mascarado: o painel mostra quem é sem expor a lista inteira.
CREATE OR REPLACE FUNCTION public.mask_email(raw TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN raw IS NULL OR position('@' in raw) = 0 THEN NULL
    ELSE left(split_part(raw, '@', 1), 2) || '***@' || split_part(raw, '@', 2)
  END;
$$;
REVOKE ALL ON FUNCTION public.mask_email(TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.admin_waitlist_overview(p_preview_size INT DEFAULT 20)
RETURNS TABLE (
  waitlisted_total BIGINT,
  approved_total BIGINT,
  draft_batch_id UUID,
  draft_batch_number INT,
  draft_member_count BIGINT,
  last_released_batch_number INT,
  last_released_at TIMESTAMPTZ,
  pending_notifications BIGINT,
  failed_notifications BIGINT,
  preview JSONB
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_current_user_admin() THEN
    RAISE EXCEPTION 'Admin only';
  END IF;

  RETURN QUERY
  SELECT
    (SELECT count(*) FROM public.profiles WHERE access_status = 'waitlisted'),
    (SELECT count(*) FROM public.profiles WHERE access_status = 'approved'),
    (SELECT b.id FROM public.waitlist_batches b WHERE b.status = 'draft' ORDER BY b.batch_number DESC LIMIT 1),
    (SELECT b.batch_number FROM public.waitlist_batches b WHERE b.status = 'draft' ORDER BY b.batch_number DESC LIMIT 1),
    (SELECT count(*) FROM public.waitlist_batch_members m
       JOIN public.waitlist_batches b ON b.id = m.batch_id
      WHERE b.status = 'draft'),
    (SELECT b.batch_number FROM public.waitlist_batches b WHERE b.status = 'released' ORDER BY b.batch_number DESC LIMIT 1),
    (SELECT b.released_at FROM public.waitlist_batches b WHERE b.status = 'released' ORDER BY b.batch_number DESC LIMIT 1),
    (SELECT count(*) FROM public.waitlist_batch_members
      WHERE notification_status = 'pending'
         OR (notification_status = 'sending'
             AND notification_claimed_at < now() - interval '15 minutes')),
    (SELECT count(*) FROM public.waitlist_batch_members WHERE notification_status = 'failed'),
    COALESCE((
      SELECT jsonb_agg(row_to_json(p) ORDER BY p.queue_position)
      FROM (
        SELECT
          row_number() OVER (ORDER BY pr.created_at, pr.user_id) AS queue_position,
          public.mask_email(u.email) AS email_masked,
          pr.signup_origin,
          pr.signup_keyword,
          (SELECT count(*) FROM public.profiles r
             JOIN auth.users ru ON ru.id = r.user_id
            WHERE r.referred_by = pr.user_id
              AND ru.email_confirmed_at IS NOT NULL) AS confirmed_referrals
        FROM public.profiles pr
        JOIN auth.users u ON u.id = pr.user_id
        WHERE pr.access_status = 'waitlisted'
        ORDER BY pr.created_at, pr.user_id
        LIMIT LEAST(GREATEST(COALESCE(p_preview_size, 20), 1), 200)
      ) p
    ), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_waitlist_overview(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_waitlist_overview(INT) TO authenticated;

-- Bino organiza: monta o rascunho do próximo lote (não libera ninguém)
CREATE OR REPLACE FUNCTION public.admin_create_waitlist_batch(p_size INT)
RETURNS TABLE (batch_id UUID, batch_number INT, member_count BIGINT)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_batch_id UUID;
  new_batch_number INT;
  inserted BIGINT;
BEGIN
  IF NOT public.is_current_user_admin() THEN
    RAISE EXCEPTION 'Admin only';
  END IF;
  IF p_size IS NULL OR p_size < 1 OR p_size > 1000 THEN
    RAISE EXCEPTION 'Batch size must be between 1 and 1000';
  END IF;

  -- Um rascunho por vez: sem dois lotes disputando as mesmas pessoas.
  PERFORM pg_advisory_xact_lock(hashtext('waitlist_batches'));
  IF EXISTS (SELECT 1 FROM public.waitlist_batches WHERE status = 'draft') THEN
    RAISE EXCEPTION 'A draft batch already exists; approve or cancel it first';
  END IF;

  SELECT COALESCE(max(b.batch_number), 0) + 1 INTO new_batch_number
  FROM public.waitlist_batches b;

  INSERT INTO public.waitlist_batches (batch_number, requested_size, created_by)
  VALUES (new_batch_number, p_size, auth.uid())
  RETURNING id INTO new_batch_id;

  WITH ranked AS (
    SELECT
      p.user_id,
      row_number() OVER (ORDER BY p.created_at, p.user_id) AS position
    FROM public.profiles p
    WHERE p.access_status = 'waitlisted'
      AND NOT EXISTS (
        SELECT 1 FROM public.waitlist_batch_members m WHERE m.user_id = p.user_id
      )
    ORDER BY p.created_at, p.user_id
    LIMIT p_size
  )
  INSERT INTO public.waitlist_batch_members (batch_id, user_id, queue_position_at_selection)
  SELECT new_batch_id, user_id, position FROM ranked;
  GET DIAGNOSTICS inserted = ROW_COUNT;

  IF inserted = 0 THEN
    RAISE EXCEPTION 'Waitlist is empty; nothing to batch';
  END IF;

  RETURN QUERY SELECT new_batch_id, new_batch_number, inserted;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_create_waitlist_batch(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_create_waitlist_batch(INT) TO authenticated;

-- Daniel aprova o cartão: libera o lote inteiro, atomicamente --------
CREATE OR REPLACE FUNCTION public.admin_approve_waitlist_batch(p_batch_id UUID)
RETURNS TABLE (batch_id UUID, batch_number INT, released_count BIGINT)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  released BIGINT;
  number_of_batch INT;
BEGIN
  IF NOT public.is_current_user_admin() THEN
    RAISE EXCEPTION 'Admin only';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('waitlist_batches'));

  SELECT b.batch_number INTO number_of_batch
  FROM public.waitlist_batches b
  WHERE b.id = p_batch_id AND b.status = 'draft'
  FOR UPDATE;
  IF number_of_batch IS NULL THEN
    RAISE EXCEPTION 'Draft batch not found';
  END IF;

  -- Só quem continua na fila entra; quem saiu/foi bloqueado no meio
  -- do caminho não é liberado por acidente.
  UPDATE public.profiles p
  SET access_status = 'approved',
      approved_at = now(),
      approved_by = auth.uid(),
      access_status_reason = 'waitlist_batch_' || number_of_batch
  FROM public.waitlist_batch_members m
  WHERE m.batch_id = p_batch_id
    AND m.user_id = p.user_id
    AND p.access_status = 'waitlisted';
  GET DIAGNOSTICS released = ROW_COUNT;

  UPDATE public.waitlist_batches
  SET status = 'released',
      approved_by = auth.uid(),
      approved_at = now(),
      released_at = now()
  WHERE id = p_batch_id;

  RETURN QUERY SELECT p_batch_id, number_of_batch, released;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_approve_waitlist_batch(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_approve_waitlist_batch(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_cancel_waitlist_batch(p_batch_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_current_user_admin() THEN
    RAISE EXCEPTION 'Admin only';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('waitlist_batches'));
  -- Só rascunho cancela: conferir o estado sob o bloqueio ANTES de
  -- excluir membros, senão um cancelamento tardio apagaria o
  -- histórico e os avisos de um lote já liberado.
  IF NOT EXISTS (
    SELECT 1 FROM public.waitlist_batches
    WHERE id = p_batch_id AND status = 'draft'
    FOR UPDATE
  ) THEN
    RETURN FALSE;
  END IF;
  -- Cancelar devolve as pessoas pra fila na mesma ordem (created_at
  -- nunca muda) e libera o vínculo pra um próximo rascunho.
  DELETE FROM public.waitlist_batch_members WHERE batch_id = p_batch_id;
  UPDATE public.waitlist_batches SET status = 'cancelled'
  WHERE id = p_batch_id AND status = 'draft';
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_cancel_waitlist_batch(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_cancel_waitlist_batch(UUID) TO authenticated;


-- Reconhece o benefício a partir das confirmações, onde quer que a
-- pessoa esteja: o terceiro parceiro pode confirmar depois da última
-- visita à fila e a aprovação pode vir antes de ela voltar. Sem isto,
-- o mês grátis nunca apareceria pra quem já entrou.
CREATE OR REPLACE FUNCTION public.register_referral_reward_if_earned(p_user_id UUID)
RETURNS BOOLEAN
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
  WHERE p.referred_by = p_user_id
    AND u.email_confirmed_at IS NOT NULL;
  IF confirmed_total >= 3 THEN
    INSERT INTO public.waitlist_referral_rewards (user_id, confirmed_referrals_at_earn)
    VALUES (p_user_id, confirmed_total)
    ON CONFLICT (user_id) DO NOTHING;
    RETURN TRUE;
  END IF;
  RETURN FALSE;
END;
$$;
REVOKE ALL ON FUNCTION public.register_referral_reward_if_earned(UUID) FROM PUBLIC;

-- Plano vigente + estado do benefício (leitura do próprio usuário) ---
CREATE OR REPLACE FUNCTION public.get_my_plan()
RETURNS TABLE (
  plan TEXT,
  plan_ends_at TIMESTAMPTZ,
  free_month_earned BOOLEAN,
  free_month_redeemed_at TIMESTAMPTZ,
  can_redeem_free_month BOOLEAN
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  active_plan TEXT;
  active_ends TIMESTAMPTZ;
  earned BOOLEAN;
  redeemed TIMESTAMPTZ;
  approved BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  PERFORM public.register_referral_reward_if_earned(auth.uid());

  SELECT g.plan, g.ends_at INTO active_plan, active_ends
  FROM public.user_plan_grants g
  WHERE g.user_id = auth.uid()
    AND g.starts_at <= now()
    AND g.ends_at > now()
  ORDER BY CASE g.plan WHEN 'command' THEN 0 ELSE 1 END, g.ends_at DESC
  LIMIT 1;

  SELECT EXISTS (
           SELECT 1 FROM public.waitlist_referral_rewards w
           WHERE w.user_id = auth.uid()
         ),
         (SELECT w.redeemed_at FROM public.waitlist_referral_rewards w
           WHERE w.user_id = auth.uid()),
         EXISTS (
           SELECT 1 FROM public.profiles p
           WHERE p.user_id = auth.uid() AND p.access_status = 'approved'
         )
  INTO earned, redeemed, approved;

  RETURN QUERY SELECT
    COALESCE(active_plan, 'base'),
    active_ends,
    earned,
    redeemed,
    earned AND redeemed IS NULL AND approved;
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_plan() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_plan() TO authenticated;

-- Resgate: 1 mês Command, uma vez, sem cobrar ------------------------
CREATE OR REPLACE FUNCTION public.redeem_command_free_month()
RETURNS TABLE (plan TEXT, starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ, already_redeemed BOOLEAN)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  existing RECORD;
  approved BOOLEAN;
  earned BOOLEAN;
  grant_starts TIMESTAMPTZ := now();
  grant_ends TIMESTAMPTZ := now() + interval '1 month';
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Cliques concorrentes do mesmo usuário serializam aqui; o UNIQUE
  -- (user_id, source) é a segunda trava.
  PERFORM pg_advisory_xact_lock(hashtext('redeem_command_free_month:' || auth.uid()::text));

  -- Idempotente: clicar duas vezes devolve a mesma concessão.
  SELECT g.plan, g.starts_at, g.ends_at INTO existing
  FROM public.user_plan_grants g
  WHERE g.user_id = auth.uid() AND g.source = 'referral_reward';
  IF FOUND THEN
    RETURN QUERY SELECT existing.plan, existing.starts_at, existing.ends_at, TRUE;
    RETURN;
  END IF;

  SELECT EXISTS (
           SELECT 1 FROM public.profiles p
           WHERE p.user_id = auth.uid() AND p.access_status = 'approved'
         ),
         EXISTS (
           SELECT 1 FROM public.waitlist_referral_rewards w
           WHERE w.user_id = auth.uid() AND w.redeemed_at IS NULL
         )
  INTO approved, earned;

  IF NOT earned THEN
    earned := public.register_referral_reward_if_earned(auth.uid());
  END IF;
  IF NOT earned THEN
    RAISE EXCEPTION 'Free month not earned yet';
  END IF;
  IF NOT approved THEN
    RAISE EXCEPTION 'Free month unlocks when your batch is released';
  END IF;

  INSERT INTO public.user_plan_grants (user_id, plan, source, starts_at, ends_at)
  VALUES (auth.uid(), 'command', 'referral_reward', grant_starts, grant_ends)
  ON CONFLICT (user_id, source) DO NOTHING;

  UPDATE public.waitlist_referral_rewards
  SET redeemed_at = grant_starts
  WHERE user_id = auth.uid();

  RETURN QUERY SELECT 'command'::TEXT, grant_starts, grant_ends, FALSE;
END;
$$;
REVOKE ALL ON FUNCTION public.redeem_command_free_month() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_command_free_month() TO authenticated;

-- Correção de segurança da quota das Edge Functions (#278).
--
-- A RPC original confiava em `p_user_id` e `p_limit` vindos do chamador.
-- Como `anon` e `authenticated` podem executá-la via PostgREST, qualquer
-- pessoa com a anon key pública podia inflar o contador de outro usuário
-- ou pedir um limite gigante para nunca ser limitada no próprio balde.
--
-- A identidade agora vem da sessão validada pelo Supabase:
--   * usuário autenticado sempre consome o balde do próprio `auth.uid()`,
--     mesmo se `p_user_id` vier diferente, com teto de 100/dia;
--   * chamada sem usuário sempre consome o balde anônimo compartilhado,
--     mesmo se `p_user_id` apontar para outra pessoa, com teto de 20/dia;
--   * `service_role` continua livre para uso interno e testes.
--
-- Derivar o balde (em vez de rejeitar divergência) também preserva a quota
-- quando a Edge Function não consegue identificar o usuário, mas o JWT dele
-- continua presente na chamada à RPC: o contador certo é incrementado e o
-- fail-open da função não vira um caminho para furar o limite.
--
-- Os tetos espelham `DAILY_LIMIT_PER_USER_PER_FUNCTION` e
-- `DAILY_LIMIT_ANONYMOUS_PER_FUNCTION` em
-- `supabase/functions/_shared/rateLimit.ts`. Reduzir as constantes não exige
-- migration; aumentá-las acima destes tetos exige atualizar esta função.

CREATE OR REPLACE FUNCTION public.check_edge_function_rate_limit(
  p_function_name text,
  p_user_id uuid,
  p_limit integer
)
RETURNS TABLE (allowed boolean, current_count integer, limit_value integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
  v_role text := auth.role();
  v_uid uuid := auth.uid();
  v_bucket_user_id uuid;
  v_effective_limit integer;
BEGIN
  IF p_limit IS NULL OR p_limit <= 0 THEN
    RAISE EXCEPTION 'p_limit deve ser maior que zero';
  END IF;

  IF v_role = 'service_role' THEN
    IF p_user_id IS NULL THEN
      RAISE EXCEPTION 'p_user_id é obrigatório para service_role';
    END IF;

    v_bucket_user_id := p_user_id;
    v_effective_limit := p_limit;
  ELSIF v_uid IS NOT NULL THEN
    v_bucket_user_id := v_uid;
    v_effective_limit := LEAST(p_limit, 100);
  ELSE
    v_bucket_user_id := '00000000-0000-0000-0000-000000000000'::uuid;
    v_effective_limit := LEAST(p_limit, 20);
  END IF;

  INSERT INTO public.edge_function_rate_limits
    (user_id, function_name, usage_date, request_count)
  VALUES (v_bucket_user_id, p_function_name, CURRENT_DATE, 1)
  ON CONFLICT (user_id, function_name, usage_date)
  DO UPDATE SET
    request_count = public.edge_function_rate_limits.request_count + 1,
    updated_at = now()
  RETURNING public.edge_function_rate_limits.request_count INTO v_count;

  RETURN QUERY SELECT
    (v_count <= v_effective_limit),
    v_count,
    v_effective_limit;
END;
$$;

COMMENT ON FUNCTION public.check_edge_function_rate_limit(text, uuid, integer) IS
  'Incrementa atomicamente o contador diário da função. Para anon/authenticated, o balde vem da sessão (auth.uid ou sentinela anônimo) e p_limit tem teto no banco; service_role pode informar o balde.';

REVOKE ALL ON FUNCTION public.check_edge_function_rate_limit(text, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_edge_function_rate_limit(text, uuid, integer) TO anon, authenticated, service_role;

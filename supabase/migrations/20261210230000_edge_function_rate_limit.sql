-- Quota provisória das Edge Functions que chamam APIs externas pagas por
-- chamada (TomTom em calculate-route, TollGuru em calculate-toll).
--
-- Problema: o `verify_jwt = true` do `supabase/config.toml` valida a
-- assinatura do JWT, mas a anon key pública TAMBÉM é um JWT válido (role
-- `anon`). Qualquer pessoa com a anon key consegue chamar essas funções
-- direto, sem login, e cada chamada custa TomTom/TollGuru.
--
-- Solução: contador diário por usuário e por função. Cada chamada autenticada
-- consome 1 do balde daquele usuário naquela função; chamadas só com a anon
-- key (sem usuário real) consomem 1 de um balde compartilhado bem mais
-- restrito, identificado pelo user_id sentinela
-- `00000000-0000-0000-0000-000000000000` (ver
-- `supabase/functions/_shared/rateLimit.ts`).
--
-- Valores (provisórios e generosos — Daniel ajusta quando tiver dados reais):
--   100 requisições por usuário por dia por função;
--   20 requisições por dia no balde anônimo compartilhado, por função.
-- Os valores vivem nas constantes de `supabase/functions/_shared/rateLimit.ts`
-- e são passados como `p_limit` — esta migration não precisa mudar para
-- ajustar o limite.
--
-- O dia é a data UTC do banco (`CURRENT_DATE`); o contador zera à meia-noite
-- UTC. A RPC incrementa de forma atômica (um único upsert com ON CONFLICT),
-- então chamadas concorrentes não furam o limite.
--
-- Idempotente e segura: `IF NOT EXISTS` / `CREATE OR REPLACE`, RLS habilitado
-- sem policies (nenhum acesso direto via API — só a RPC SECURITY DEFINER
-- toca a tabela).

CREATE TABLE IF NOT EXISTS public.edge_function_rate_limits (
  user_id uuid NOT NULL,
  function_name text NOT NULL
    CHECK (function_name IN ('calculate-route', 'calculate-toll')),
  usage_date date NOT NULL DEFAULT CURRENT_DATE,
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, function_name, usage_date)
);

COMMENT ON TABLE public.edge_function_rate_limits IS
  'Contador diário de chamadas das Edge Functions com APIs externas pagas (TomTom/TollGuru). Um registro por usuário, função e dia (UTC).';

ALTER TABLE public.edge_function_rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.edge_function_rate_limits FROM PUBLIC;
REVOKE ALL ON TABLE public.edge_function_rate_limits FROM anon, authenticated;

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
BEGIN
  IF p_limit IS NULL OR p_limit <= 0 THEN
    RAISE EXCEPTION 'p_limit deve ser maior que zero';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id é obrigatório';
  END IF;

  INSERT INTO public.edge_function_rate_limits
    (user_id, function_name, usage_date, request_count)
  VALUES (p_user_id, p_function_name, CURRENT_DATE, 1)
  ON CONFLICT (user_id, function_name, usage_date)
  DO UPDATE SET
    request_count = public.edge_function_rate_limits.request_count + 1,
    updated_at = now()
  RETURNING public.edge_function_rate_limits.request_count INTO v_count;

  RETURN QUERY SELECT (v_count <= p_limit), v_count, p_limit;
END;
$$;

COMMENT ON FUNCTION public.check_edge_function_rate_limit(text, uuid, integer) IS
  'Incrementa atomicamente o contador diário da função para o usuário e diz se a chamada está dentro do limite.';

REVOKE ALL ON FUNCTION public.check_edge_function_rate_limit(text, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_edge_function_rate_limit(text, uuid, integer) TO anon, authenticated, service_role;

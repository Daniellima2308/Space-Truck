-- Testes pgTAP da quota provisória das Edge Functions (TomTom/TollGuru).
-- Cobrem a migration 20261210230000_edge_function_rate_limit.sql:
-- estrutura da tabela, segurança da RPC e comportamento do contador.
-- Roda com `supabase test db` (não roda no CI geral).
BEGIN;
SELECT plan(14);

-- Estrutura ---------------------------------------------------------------

SELECT ok(
  EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'edge_function_rate_limits'
  ),
  'tabela edge_function_rate_limits existe'
);

SELECT is(
  (SELECT pg_get_constraintdef(oid) FROM pg_constraint
   WHERE conrelid = 'public.edge_function_rate_limits'::regclass
     AND contype = 'p'),
  'PRIMARY KEY (user_id, function_name, usage_date)',
  'chave primária é (user_id, function_name, usage_date)'
);

SELECT ok(
  (SELECT relrowsecurity FROM pg_class
   WHERE oid = 'public.edge_function_rate_limits'::regclass),
  'tabela tem RLS habilitado'
);

SELECT ok(
  (SELECT p.prosecdef FROM pg_proc p
   WHERE p.oid = 'public.check_edge_function_rate_limit(text, uuid, integer)'::regprocedure),
  'RPC check_edge_function_rate_limit é SECURITY DEFINER'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.check_edge_function_rate_limit(text, uuid, integer)', 'EXECUTE'),
  'authenticated pode executar a RPC'
);

SELECT ok(
  has_function_privilege('anon', 'public.check_edge_function_rate_limit(text, uuid, integer)', 'EXECUTE'),
  'anon pode executar a RPC'
);

-- Comportamento do contador (limite 3, só para o teste) -------------------
-- Cada SELECT abaixo chama a RPC uma vez e incrementa o contador.

SELECT is(
  (SELECT allowed FROM public.check_edge_function_rate_limit('calculate-route', '11111111-1111-4111-8111-111111111111', 3)),
  true,
  '1a chamada dentro do limite é permitida'
);

SELECT is(
  (SELECT current_count FROM public.check_edge_function_rate_limit('calculate-route', '11111111-1111-4111-8111-111111111111', 3)),
  2,
  '2a chamada incrementa o contador'
);

SELECT is(
  (SELECT allowed FROM public.check_edge_function_rate_limit('calculate-route', '11111111-1111-4111-8111-111111111111', 3)),
  true,
  '3a chamada (no limite) ainda é permitida'
);

SELECT is(
  (SELECT allowed FROM public.check_edge_function_rate_limit('calculate-route', '11111111-1111-4111-8111-111111111111', 3)),
  false,
  '4a chamada (acima do limite) é negada'
);

SELECT is(
  (SELECT current_count FROM public.check_edge_function_rate_limit('calculate-route', '11111111-1111-4111-8111-111111111111', 3)),
  5,
  'contador continua subindo mesmo após negar'
);

SELECT is(
  (SELECT current_count FROM public.check_edge_function_rate_limit('calculate-route', '22222222-2222-4222-8222-222222222222', 3)),
  1,
  'outro usuário tem contador separado'
);

SELECT is(
  (SELECT current_count FROM public.check_edge_function_rate_limit('calculate-toll', '11111111-1111-4111-8111-111111111111', 3)),
  1,
  'outra função tem contador separado'
);

SELECT is(
  (SELECT current_count FROM public.check_edge_function_rate_limit('calculate-route', '00000000-0000-0000-0000-000000000000', 20)),
  1,
  'balde anônimo compartilhado (sentinela) funciona'
);

SELECT * FROM finish();
ROLLBACK;

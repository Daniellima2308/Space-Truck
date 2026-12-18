-- Testes pgTAP da quota provisória das Edge Functions (TomTom/TollGuru).
-- Cobrem as migrations 20261210230000_edge_function_rate_limit.sql e
-- 20261218014500_fix_edge_function_rate_limit_auth.sql: estrutura da tabela,
-- segurança da RPC, comportamento do contador e isolamento do balde pela
-- sessão (`auth.uid()`), sem confiar em `p_user_id`/`p_limit` do chamador.
-- Roda com `supabase test db` (não roda no CI geral).
BEGIN;
SELECT plan(18);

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

SELECT ok(
  has_function_privilege('service_role', 'public.check_edge_function_rate_limit(text, uuid, integer)', 'EXECUTE'),
  'service_role pode executar a RPC'
);

-- Usuário autenticado: contador próprio (limite 3, só para o teste) -------
-- Cada SELECT abaixo chama a RPC uma vez e incrementa o contador.

SELECT set_config(
  'request.jwt.claim.sub',
  '11111111-1111-4111-8111-111111111111',
  true
);
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',
  true
);
SET LOCAL ROLE authenticated;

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
  (SELECT current_count FROM public.check_edge_function_rate_limit('calculate-toll', '11111111-1111-4111-8111-111111111111', 3)),
  1,
  'outra função tem contador separado'
);

-- Ataque autenticado: apontar para outro usuário e pedir limite gigante
-- incrementa o próprio balde (5 -> 6) e o teto do banco limita a 100.
SELECT ok(
  (
    SELECT current_count = 6 AND limit_value = 100
    FROM public.check_edge_function_rate_limit(
      'calculate-route',
      '22222222-2222-4222-8222-222222222222',
      10000
    )
  ),
  'autenticado não infla outro usuário nem fura o teto de 100'
);

-- A vítima não foi tocada: a primeira chamada dela começa em 1.
RESET ROLE;
SELECT set_config(
  'request.jwt.claim.sub',
  '22222222-2222-4222-8222-222222222222',
  true
);
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',
  true
);
SET LOCAL ROLE authenticated;

SELECT is(
  (SELECT current_count FROM public.check_edge_function_rate_limit('calculate-route', '22222222-2222-4222-8222-222222222222', 3)),
  1,
  'outro usuário tem contador separado e não foi inflado'
);

-- Ataque anônimo: apontar para um usuário real cai no sentinela e o teto
-- do banco limita a 20, mesmo pedindo 10000.
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;

SELECT ok(
  (
    SELECT current_count = 1 AND limit_value = 20
    FROM public.check_edge_function_rate_limit(
      'calculate-route',
      '22222222-2222-4222-8222-222222222222',
      10000
    )
  ),
  'anônimo cai no balde compartilhado e não fura o teto de 20'
);

-- service_role continua livre para uso interno/testes: balde informado e
-- limite sem teto.
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
SET LOCAL ROLE service_role;

SELECT ok(
  (
    SELECT current_count = 1 AND limit_value = 10000
    FROM public.check_edge_function_rate_limit(
      'calculate-route',
      '33333333-3333-4333-8333-333333333333',
      10000
    )
  ),
  'service_role pode informar balde e limite sem teto'
);

SELECT is(
  (SELECT current_count FROM public.check_edge_function_rate_limit('calculate-route', '22222222-2222-4222-8222-222222222222', 3)),
  2,
  'service_role incrementa o balde informado'
);

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;

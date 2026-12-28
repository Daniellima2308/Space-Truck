BEGIN;
SELECT plan(12);

-- Usuário descartável só para este teste; tudo volta no ROLLBACK.
INSERT INTO auth.users (id, email)
VALUES ('00000000-0000-4000-8000-000000000409', 'web-search-test@example.invalid')
ON CONFLICT (id) DO NOTHING;

SELECT ok(
  (SELECT count(*) = 6 FROM (
    SELECT (public.bino_reserve_web_search(
      '00000000-0000-4000-8000-000000000409', 'evento-web-' || g, 6)).allowed
    FROM generate_series(1, 6) AS g
  ) AS r WHERE allowed),
  'seis reservas dentro do subteto são aceitas'
);
SELECT ok(
  NOT (public.bino_reserve_web_search(
    '00000000-0000-4000-8000-000000000409', 'evento-web-7', 6)).allowed,
  'sétima reserva é recusada'
);
SELECT ok(
  (public.bino_reserve_web_search(
    '00000000-0000-4000-8000-000000000409', 'evento-web-1', 6)).allowed,
  'repetir a mesma reserva é idempotente'
);
SELECT ok(public.bino_release_web_search(
  '00000000-0000-4000-8000-000000000409', 'evento-web-1'),
  'liberar devolve a vaga');
SELECT ok(NOT public.bino_release_web_search(
  '00000000-0000-4000-8000-000000000409', 'evento-web-1'),
  'liberação repetida não desconta duas vezes');
SELECT ok(
  (public.bino_reserve_web_search(
    '00000000-0000-4000-8000-000000000409', 'evento-web-8', 6)).allowed,
  'vaga devolvida pode ser reservada de novo');
SELECT ok(public.bino_commit_web_search(
  '00000000-0000-4000-8000-000000000409', 'evento-web-8'),
  'confirmação fecha a reserva');
SELECT ok(NOT public.bino_release_web_search(
  '00000000-0000-4000-8000-000000000409', 'evento-web-8'),
  'liberação depois da confirmação é recusada');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.bino_reserve_web_search(uuid,text,integer)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.bino_reserve_web_search(uuid,text,integer)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.bino_reserve_web_search(uuid,text,integer)', 'EXECUTE'),
  'só service_role executa a reserva');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.bino_commit_web_search(uuid,text)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.bino_commit_web_search(uuid,text)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.bino_commit_web_search(uuid,text)', 'EXECUTE'),
  'só service_role executa a confirmação');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.bino_release_web_search(uuid,text)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.bino_release_web_search(uuid,text)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.bino_release_web_search(uuid,text)', 'EXECUTE'),
  'só service_role executa a liberação');
SELECT ok(
  (SELECT relrowsecurity FROM pg_class
   WHERE oid = 'public.bino_web_search_reservations'::regclass)
  AND NOT has_table_privilege('authenticated',
    'public.bino_web_search_reservations', 'SELECT')
  AND NOT has_table_privilege('anon',
    'public.bino_web_search_reservations', 'SELECT'),
  'reservas com RLS e sem leitura do cliente');

SELECT * FROM finish();
ROLLBACK;

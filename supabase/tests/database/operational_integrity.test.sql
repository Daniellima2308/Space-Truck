-- #245: baseline das garantias já existentes, antes das novas RPCs.
-- Exclusivamente Supabase local descartável, com dados sintéticos.
-- Executar com supabase test db no ambiente local. Não usar --linked ou --db-url.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(12);

-- Contas fictícias e dados mínimos; tudo será revertido ao fim.
INSERT INTO auth.users (id, email)
VALUES
  ('24500000-0000-4000-8000-000000000001', 'st245-a@example.invalid'),
  ('24500000-0000-4000-8000-000000000002', 'st245-b@example.invalid');

INSERT INTO public.vehicles (id, user_id, brand, model, year, plate, current_km)
VALUES
  ('24500000-0000-4000-8000-000000000011', '24500000-0000-4000-8000-000000000001', 'Teste', 'A', 2020, 'TST0001', 1000),
  ('24500000-0000-4000-8000-000000000012', '24500000-0000-4000-8000-000000000002', 'Teste', 'B', 2020, 'TST0002', 2000);

INSERT INTO public.trips (id, user_id, vehicle_id, status)
VALUES
  ('24500000-0000-4000-8000-000000000021', '24500000-0000-4000-8000-000000000001', '24500000-0000-4000-8000-000000000011', 'open'),
  ('24500000-0000-4000-8000-000000000022', '24500000-0000-4000-8000-000000000002', '24500000-0000-4000-8000-000000000012', 'open');

INSERT INTO public.freights (id, user_id, trip_id, origin, destination, status)
VALUES
  ('24500000-0000-4000-8000-000000000031', '24500000-0000-4000-8000-000000000001', '24500000-0000-4000-8000-000000000021', 'Origem A', 'Destino A', 'in_progress'),
  ('24500000-0000-4000-8000-000000000032', '24500000-0000-4000-8000-000000000002', '24500000-0000-4000-8000-000000000022', 'Origem B', 'Destino B', 'in_progress');

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" = '24500000-0000-4000-8000-000000000001';
SET LOCAL "request.jwt.claims" = '{"sub":"24500000-0000-4000-8000-000000000001","role":"authenticated"}';

SELECT is((SELECT count(*) FROM public.vehicles WHERE id = '24500000-0000-4000-8000-000000000011'), 1::bigint, 'Conta A enxerga o próprio veículo');
SELECT is((SELECT count(*) FROM public.vehicles WHERE id = '24500000-0000-4000-8000-000000000012'), 0::bigint, 'Conta A não enxerga veículo de B');
SELECT is((SELECT count(*) FROM public.trips WHERE id = '24500000-0000-4000-8000-000000000021'), 1::bigint, 'Conta A enxerga a própria viagem');
SELECT is((SELECT count(*) FROM public.trips WHERE id = '24500000-0000-4000-8000-000000000022'), 0::bigint, 'Conta A não enxerga viagem de B');
SELECT is((SELECT count(*) FROM public.freights WHERE id = '24500000-0000-4000-8000-000000000031'), 1::bigint, 'Conta A enxerga o próprio frete');
SELECT is((SELECT count(*) FROM public.freights WHERE id = '24500000-0000-4000-8000-000000000032'), 0::bigint, 'Conta A não enxerga frete de B');

-- RLS deve filtrar a linha de B. Verificar o valor usando a conta proprietária.
UPDATE public.vehicles SET current_km = 9999 WHERE id = '24500000-0000-4000-8000-000000000012';
SET LOCAL "request.jwt.claim.sub" = '24500000-0000-4000-8000-000000000002';
SET LOCAL "request.jwt.claims" = '{"sub":"24500000-0000-4000-8000-000000000002","role":"authenticated"}';
SELECT is((SELECT current_km FROM public.vehicles WHERE id = '24500000-0000-4000-8000-000000000012'), 2000::double precision, 'Conta A não altera veículo de B');
SET LOCAL "request.jwt.claim.sub" = '24500000-0000-4000-8000-000000000001';
SET LOCAL "request.jwt.claims" = '{"sub":"24500000-0000-4000-8000-000000000001","role":"authenticated"}';
SELECT throws_ok(
  $$UPDATE public.vehicles SET user_id = '24500000-0000-4000-8000-000000000002' WHERE id = '24500000-0000-4000-8000-000000000011'$$,
  '42501', NULL, 'Conta A não transfere a propriedade do veículo'
);
SELECT lives_ok(
  $$INSERT INTO public.freights (id, user_id, trip_id, origin, destination, status)
    VALUES ('24500000-0000-4000-8000-000000000033', '24500000-0000-4000-8000-000000000001', '24500000-0000-4000-8000-000000000021', 'Origem teste', 'Destino teste', 'planned')$$,
  'É permitido planejar o próximo frete'
);
SELECT throws_ok(
  $$UPDATE public.freights SET status = 'in_progress' WHERE id = '24500000-0000-4000-8000-000000000033'$$,
  '23505', NULL, 'Viagem não admite dois fretes em andamento'
);
SELECT throws_ok(
  $$UPDATE public.trips SET status = 'invalid' WHERE id = '24500000-0000-4000-8000-000000000021'$$,
  '23514', NULL, 'Viagem rejeita estado fora do domínio'
);

RESET ROLE;
SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claim.sub" = '';
SET LOCAL "request.jwt.claims" = '{"role":"anon"}';
SELECT is((SELECT count(*) FROM public.trips WHERE id IN ('24500000-0000-4000-8000-000000000021', '24500000-0000-4000-8000-000000000022')), 0::bigint, 'Sessão sem autenticação não lê viagens');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;

-- Somente protótipo no runner descartável da #245, nunca na produção.
-- Os primeiros três asserts documentam lacunas do schema atual, não aprovação de segurança.
-- As restrições abaixo são hipóteses de arquitetura; não são migrations de deploy.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;
SELECT plan(9);

INSERT INTO auth.users (id, email) VALUES
  ('24600000-0000-4000-8000-000000000001', 'prototype-a@example.invalid'),
  ('24600000-0000-4000-8000-000000000002', 'prototype-b@example.invalid');
INSERT INTO public.vehicles (id, user_id, brand, model, year, plate, current_km) VALUES
  ('24600000-0000-4000-8000-000000000011', '24600000-0000-4000-8000-000000000001', 'Teste', 'A', 2020, 'TST0011', 1000),
  ('24600000-0000-4000-8000-000000000012', '24600000-0000-4000-8000-000000000002', 'Teste', 'B', 2020, 'TST0012', 2000),
  ('24600000-0000-4000-8000-000000000013', '24600000-0000-4000-8000-000000000001', 'Teste', 'C', 2020, 'TST0013', 3000);
INSERT INTO public.trips (id, user_id, vehicle_id, status) VALUES
  ('24600000-0000-4000-8000-000000000021', '24600000-0000-4000-8000-000000000001', '24600000-0000-4000-8000-000000000011', 'open'),
  ('24600000-0000-4000-8000-000000000022', '24600000-0000-4000-8000-000000000002', '24600000-0000-4000-8000-000000000012', 'open');

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" = '24600000-0000-4000-8000-000000000001';
SET LOCAL "request.jwt.claims" = '{"sub":"24600000-0000-4000-8000-000000000001","role":"authenticated"}';

SELECT lives_ok(
  $$INSERT INTO public.trips (id,user_id,vehicle_id,status) VALUES
    ('24600000-0000-4000-8000-000000000023','24600000-0000-4000-8000-000000000001','24600000-0000-4000-8000-000000000012','finished')$$,
  'DIAGNOSTICO: schema atual admite viagem A vinculada ao veiculo B');
SELECT lives_ok(
  $$INSERT INTO public.freights (id,user_id,trip_id,origin,destination,status) VALUES
    ('24600000-0000-4000-8000-000000000031','24600000-0000-4000-8000-000000000001','24600000-0000-4000-8000-000000000022','A','B','planned')$$,
  'DIAGNOSTICO: schema atual admite frete A vinculado a viagem B');
SELECT lives_ok(
  $$INSERT INTO public.trips (id,user_id,vehicle_id,status) VALUES
    ('24600000-0000-4000-8000-000000000024','24600000-0000-4000-8000-000000000001','24600000-0000-4000-8000-000000000011','open')$$,
  'DIAGNOSTICO: schema atual admite duas viagens abertas para o mesmo veiculo');

-- Remover somente fixtures do diagnóstico antes de testar a hipótese.
RESET ROLE;
SET LOCAL "request.jwt.claim.sub" = '';
SET LOCAL "request.jwt.claims" = '{}';
DELETE FROM public.freights WHERE id = '24600000-0000-4000-8000-000000000031';
DELETE FROM public.trips WHERE id IN ('24600000-0000-4000-8000-000000000023','24600000-0000-4000-8000-000000000024');

ALTER TABLE public.vehicles ADD CONSTRAINT st245_prototype_vehicle_owner_unique UNIQUE (user_id, id);
ALTER TABLE public.trips ADD CONSTRAINT st245_prototype_trip_owner_unique UNIQUE (user_id, id);
ALTER TABLE public.trips ADD CONSTRAINT st245_prototype_trip_vehicle_owner_fk
  FOREIGN KEY (user_id, vehicle_id) REFERENCES public.vehicles(user_id, id) ON DELETE CASCADE;
ALTER TABLE public.freights ADD CONSTRAINT st245_prototype_freight_trip_owner_fk
  FOREIGN KEY (user_id, trip_id) REFERENCES public.trips(user_id, id) ON DELETE CASCADE;
CREATE UNIQUE INDEX st245_prototype_one_open_trip ON public.trips(vehicle_id) WHERE status = 'open';

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" = '24600000-0000-4000-8000-000000000001';
SET LOCAL "request.jwt.claims" = '{"sub":"24600000-0000-4000-8000-000000000001","role":"authenticated"}';

SELECT throws_ok(
  $$INSERT INTO public.trips (id,user_id,vehicle_id,status) VALUES
    ('24600000-0000-4000-8000-000000000023','24600000-0000-4000-8000-000000000001','24600000-0000-4000-8000-000000000012','finished')$$,
  '23503', NULL, 'PROTOTIPO: rejeita viagem vinculada a veiculo de outra conta');
SELECT throws_ok(
  $$INSERT INTO public.freights (id,user_id,trip_id,origin,destination,status) VALUES
    ('24600000-0000-4000-8000-000000000031','24600000-0000-4000-8000-000000000001','24600000-0000-4000-8000-000000000022','A','B','planned')$$,
  '23503', NULL, 'PROTOTIPO: rejeita frete vinculado a viagem de outra conta');
SELECT throws_ok(
  $$INSERT INTO public.trips (id,user_id,vehicle_id,status) VALUES
    ('24600000-0000-4000-8000-000000000024','24600000-0000-4000-8000-000000000001','24600000-0000-4000-8000-000000000011','open')$$,
  '23505', NULL, 'PROTOTIPO: rejeita segunda viagem aberta no mesmo veiculo');

SELECT lives_ok(
  $$INSERT INTO public.trips (id,user_id,vehicle_id,status) VALUES
    ('24600000-0000-4000-8000-000000000025','24600000-0000-4000-8000-000000000001','24600000-0000-4000-8000-000000000011','finished')$$,
  'PROTOTIPO: preserva historico de viagens encerradas');
SELECT lives_ok(
  $$INSERT INTO public.trips (id,user_id,vehicle_id,status) VALUES
    ('24600000-0000-4000-8000-000000000026','24600000-0000-4000-8000-000000000001','24600000-0000-4000-8000-000000000013','open')$$,
  'PROTOTIPO: permite outra viagem em outro veiculo da mesma conta');
SELECT lives_ok(
  $$INSERT INTO public.freights (id,user_id,trip_id,origin,destination,status) VALUES
    ('24600000-0000-4000-8000-000000000032','24600000-0000-4000-8000-000000000001','24600000-0000-4000-8000-000000000021','A','B','planned')$$,
  'PROTOTIPO: preserva planejamento legitimo de frete');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;

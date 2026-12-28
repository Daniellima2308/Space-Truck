BEGIN;
SELECT plan(19);

-- Usuários descartáveis só para este teste; tudo volta no ROLLBACK.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-000000000510', 'core-51-linked@example.invalid'),
  ('00000000-0000-4000-8000-000000000511', 'core-51-unlinked@example.invalid')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.profiles (user_id, display_name, station_mapping_enabled) VALUES
  ('00000000-0000-4000-8000-000000000510', 'Teste núcleo vinculado', true),
  ('00000000-0000-4000-8000-000000000511', 'Teste núcleo sem vínculo', true)
ON CONFLICT (user_id) DO UPDATE
  SET station_mapping_enabled = EXCLUDED.station_mapping_enabled;
INSERT INTO public.whatsapp_links (user_id, phone_e164)
VALUES ('00000000-0000-4000-8000-000000000510', '5551000000510')
ON CONFLICT (user_id) DO UPDATE
  SET phone_e164 = EXCLUDED.phone_e164, revoked_at = NULL;
INSERT INTO public.user_plan_grants (user_id, plan, source, starts_at, ends_at)
VALUES ('00000000-0000-4000-8000-000000000510', 'command', 'manual_admin',
        now() - interval '1 day', now() + interval '1 day')
ON CONFLICT (user_id, source) DO UPDATE
  SET plan = 'command', starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at;

INSERT INTO public.vehicles (id, user_id, brand, model, year, plate) VALUES
  ('00000000-0000-4000-8000-000000000513',
   '00000000-0000-4000-8000-000000000510', 'Teste', 'Núcleo', 2026, 'TST5I10'),
  ('00000000-0000-4000-8000-000000000514',
   '00000000-0000-4000-8000-000000000511', 'Teste', 'Outro', 2026, 'TST5I11')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.trips (id, user_id, vehicle_id, status) VALUES
  ('00000000-0000-4000-8000-000000000515',
   '00000000-0000-4000-8000-000000000510',
   '00000000-0000-4000-8000-000000000513', 'open'),
  ('00000000-0000-4000-8000-000000000516',
   '00000000-0000-4000-8000-000000000511',
   '00000000-0000-4000-8000-000000000514', 'open')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.fuelings (id, trip_id, user_id, total_value, liters, date)
VALUES (
  '00000000-0000-4000-8000-000000000512',
  '00000000-0000-4000-8000-000000000515',
  '00000000-0000-4000-8000-000000000510', 500, 80,
  to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD')
) ON CONFLICT (id) DO UPDATE SET date = EXCLUDED.date;
INSERT INTO public.expenses (id, trip_id, user_id, category, description, value, date) VALUES
  ('00000000-0000-4000-8000-000000000517',
   '00000000-0000-4000-8000-000000000515',
   '00000000-0000-4000-8000-000000000510', 'alimentacao', 'Própria', 45,
   to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD')),
  ('00000000-0000-4000-8000-000000000518',
   '00000000-0000-4000-8000-000000000516',
   '00000000-0000-4000-8000-000000000511', 'alimentacao', 'De outro', 45,
   to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD'))
ON CONFLICT (id) DO NOTHING;

SELECT throws_ok(
  $$SELECT public.bino_service_record_station_identity(
      '00000000-0000-4000-8000-000000000511',
      '00000000-0000-4000-8000-000000000512',
      '{"station_cnpj":"11222333000181","cnpj_source":"manual"}'::jsonb)$$,
  '42501',
  'whatsapp_link_command_required',
  'sem vínculo ativo a entrada de serviço não grava');

SELECT throws_ok(
  $$SELECT public.bino_service_confirm_launch(
      '00000000-0000-4000-8000-000000000510',
      'expenses',
      '{"user_id":"00000000-0000-4000-8000-000000000511"}'::jsonb)$$,
  '42501',
  'service_scope_required',
  'linha de outro usuário é recusada antes da RPC existente');

SELECT is(
  public.bino_service_record_station_identity(
    '00000000-0000-4000-8000-000000000510',
    '00000000-0000-4000-8000-000000000512',
    '{"station_cnpj":"11222333000181","cnpj_source":"manual",
      "latitude":-29.9,"longitude":-50.2,"heading_sector":3,
      "accuracy_bucket":"le_10","captured_at":"2026-12-28T12:00:00Z",
      "location_eligibility":"explicit_now"}'::jsonb)->>'outcome',
  'recorded',
  'vinculado Command grava CNPJ do abastecimento real');

SELECT ok(
  EXISTS (
    SELECT 1 FROM public.fueling_station_identity
     WHERE fueling_id = '00000000-0000-4000-8000-000000000512'
       AND user_id = '00000000-0000-4000-8000-000000000510'
       AND station_cnpj = '11222333000181'
       AND latitude IS NULL AND longitude IS NULL
       AND heading_sector IS NULL AND accuracy_bucket IS NULL
       AND captured_at IS NULL
       AND location_eligibility = 'ineligible'
  ),
  'GPS enviado ao WhatsApp fica nulo e CNPJ válido fica gravado');

SELECT is(
  public.bino_service_undo_launch(
    '00000000-0000-4000-8000-000000000510', 'expenses',
    '00000000-0000-4000-8000-000000000518')->>'removed',
  'false',
  'desfazer pela entrada de serviço não apaga lançamento de outro usuário');
SELECT is(
  public.bino_service_undo_launch(
    '00000000-0000-4000-8000-000000000510', 'expenses',
    '00000000-0000-4000-8000-000000000517')->>'removed',
  'true',
  'desfazer pela entrada de serviço apaga só o lançamento do dono');

UPDATE public.whatsapp_links
   SET revoked_at = now()
 WHERE user_id = '00000000-0000-4000-8000-000000000510';
SELECT throws_ok(
  $$SELECT public.bino_service_undo_launch(
      '00000000-0000-4000-8000-000000000510', 'expenses',
      '00000000-0000-4000-8000-000000000518')$$,
  '42501', 'whatsapp_link_command_required',
  'vínculo revogado barra escrita pela entrada de serviço');
UPDATE public.whatsapp_links
   SET revoked_at = NULL
 WHERE user_id = '00000000-0000-4000-8000-000000000510';
UPDATE public.user_plan_grants
   SET starts_at = now() - interval '2 days', ends_at = now() - interval '1 day'
 WHERE user_id = '00000000-0000-4000-8000-000000000510';
SELECT throws_ok(
  $$SELECT public.bino_service_undo_launch(
      '00000000-0000-4000-8000-000000000510', 'expenses',
      '00000000-0000-4000-8000-000000000518')$$,
  '42501', 'whatsapp_link_command_required',
  'Command expirado barra escrita pela entrada de serviço');
UPDATE public.user_plan_grants
   SET starts_at = now() - interval '1 day', ends_at = now() + interval '1 day'
 WHERE user_id = '00000000-0000-4000-8000-000000000510';

SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.bino_service_confirm_launch(uuid,text,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.bino_service_confirm_launch(uuid,text,jsonb)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.bino_service_confirm_launch(uuid,text,jsonb)', 'EXECUTE'),
  'só service_role confirma lançamento pela entrada do núcleo');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.bino_service_confirm_batch(uuid,uuid,uuid,jsonb,boolean)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.bino_service_confirm_batch(uuid,uuid,uuid,jsonb,boolean)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.bino_service_confirm_batch(uuid,uuid,uuid,jsonb,boolean)', 'EXECUTE'),
  'só service_role confirma lote pela entrada do núcleo');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.bino_service_finish_trip(uuid,uuid,uuid,bigint,bigint,double precision,double precision,double precision,timestamptz,double precision,double precision,double precision,uuid,uuid[])', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.bino_service_finish_trip(uuid,uuid,uuid,bigint,bigint,double precision,double precision,double precision,timestamptz,double precision,double precision,double precision,uuid,uuid[])', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.bino_service_finish_trip(uuid,uuid,uuid,bigint,bigint,double precision,double precision,double precision,timestamptz,double precision,double precision,double precision,uuid,uuid[])', 'EXECUTE'),
  'só service_role fecha viagem pela entrada do núcleo');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.bino_service_open_trip(uuid,uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.bino_service_open_trip(uuid,uuid,uuid)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.bino_service_open_trip(uuid,uuid,uuid)', 'EXECUTE'),
  'só service_role abre viagem pela entrada do núcleo');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.bino_service_record_station_identity(uuid,uuid,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.bino_service_record_station_identity(uuid,uuid,jsonb)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.bino_service_record_station_identity(uuid,uuid,jsonb)', 'EXECUTE'),
  'só service_role registra identidade do posto pela entrada do núcleo');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.bino_service_undo_launch(uuid,text,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.bino_service_undo_launch(uuid,text,uuid)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.bino_service_undo_launch(uuid,text,uuid)', 'EXECUTE'),
  'só service_role desfaz lançamento pela entrada do núcleo');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.bino_service_undo_batch(uuid,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.bino_service_undo_batch(uuid,jsonb)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.bino_service_undo_batch(uuid,jsonb)', 'EXECUTE'),
  'só service_role desfaz lote pela entrada do núcleo');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.bino_service_undo_open_trip(uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.bino_service_undo_open_trip(uuid,uuid)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.bino_service_undo_open_trip(uuid,uuid)', 'EXECUTE'),
  'só service_role desfaz abertura pela entrada do núcleo');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.bino_service_reopen_trip(uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.bino_service_reopen_trip(uuid,uuid)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.bino_service_reopen_trip(uuid,uuid)', 'EXECUTE'),
  'só service_role reabre viagem pela entrada do núcleo');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.bino_service_assert_whatsapp(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.bino_service_assert_whatsapp(uuid)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.bino_service_assert_whatsapp(uuid)', 'EXECUTE'),
  'só service_role confere vínculo e Command na porta do núcleo');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'private.bino_service_assert_whatsapp(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'private.bino_service_assert_whatsapp(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('service_role',
    'private.bino_service_assert_whatsapp(uuid)', 'EXECUTE'),
  'trava privada de vínculo não é chamável de fora');

SELECT * FROM finish();
ROLLBACK;

BEGIN;
SELECT plan(12);

-- Usuário descartável só para este teste; tudo volta no ROLLBACK.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-000000000530', 'midia-53@example.invalid')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.whatsapp_links (user_id, phone_e164)
VALUES ('00000000-0000-4000-8000-000000000530', '5551000000530')
ON CONFLICT (user_id) DO UPDATE
  SET phone_e164 = EXCLUDED.phone_e164, revoked_at = NULL;
INSERT INTO public.user_plan_grants (user_id, plan, source, starts_at, ends_at)
VALUES ('00000000-0000-4000-8000-000000000530', 'command', 'manual_admin',
        now() - interval '1 day', now() + interval '1 day')
ON CONFLICT (user_id, source) DO UPDATE
  SET plan = 'command', starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at;

SELECT is(
  public.whatsapp_set_media_consent('5551000000999'), false,
  'número sem vínculo não registra consentimento');
SELECT is(
  public.whatsapp_set_media_consent('5551000000530'), true,
  'Command vinculado registra consentimento');
SELECT ok(
  (SELECT media_consent_at IS NOT NULL
     FROM public.whatsapp_context('5551000000530')),
  'contexto devolve o consentimento registrado');

-- Trava de turno: primeiro pega, segundo espera, dono renova e
-- solta, depois o próximo entra.
SELECT is(
  (public.whatsapp_claim_turn(repeat('a', 64), 300) ->> 'outcome'),
  'claimed', 'primeiro turno pega a trava');
SELECT is(
  (public.whatsapp_claim_turn(repeat('a', 64), 300) ->> 'outcome'),
  'busy', 'segundo turno do mesmo número espera');
SELECT ok(
  public.whatsapp_renew_turn(
    repeat('a', 64),
    (SELECT lease_token FROM public.whatsapp_turn_locks
      WHERE phone_hash = repeat('a', 64)), 300),
  'dono renova a trava');
SELECT is(
  public.whatsapp_release_turn(
    repeat('a', 64), '00000000-0000-4000-8000-000000000531'::uuid),
  false, 'token errado não solta a trava');
SELECT ok(
  public.whatsapp_release_turn(
    repeat('a', 64),
    (SELECT lease_token FROM public.whatsapp_turn_locks
      WHERE phone_hash = repeat('a', 64))),
  'dono solta a trava');
SELECT is(
  (public.whatsapp_claim_turn(repeat('a', 64), 300) ->> 'outcome'),
  'claimed', 'depois de soltar o próximo turno entra');

SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.whatsapp_set_media_consent(text)', 'EXECUTE'),
  'consentimento não executa para authenticated');
SELECT ok(
  NOT has_function_privilege('anon',
    'public.whatsapp_claim_turn(text,integer)', 'EXECUTE'),
  'trava de turno não executa para anon');
SELECT ok(
  has_function_privilege('service_role',
    'public.whatsapp_claim_turn(text,integer)', 'EXECUTE'),
  'trava de turno executa só para service_role');

ROLLBACK;

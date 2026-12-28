BEGIN;
SELECT plan(10);

-- Usuário descartável só para este teste; tudo volta no ROLLBACK.
INSERT INTO auth.users (id, email)
VALUES ('00000000-0000-4000-8000-000000000500', 'cancel-50-test@example.invalid')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.profiles (user_id, display_name)
VALUES ('00000000-0000-4000-8000-000000000500', 'Teste cancelamento')
ON CONFLICT (user_id) DO NOTHING;
INSERT INTO public.whatsapp_links (user_id, phone_e164)
VALUES ('00000000-0000-4000-8000-000000000500', '5551000000500')
ON CONFLICT (user_id) DO UPDATE SET phone_e164 = EXCLUDED.phone_e164, revoked_at = NULL;
INSERT INTO public.user_plan_grants (user_id, plan, source, starts_at, ends_at)
VALUES ('00000000-0000-4000-8000-000000000500', 'command', 'manual_admin',
        now() - interval '1 day', now() + interval '1 day')
ON CONFLICT (user_id, source) DO UPDATE
  SET plan = 'command', starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at;
INSERT INTO public.whatsapp_sessions (
  phone_e164, user_id, mode, pending_proposal, pending_expires_at,
  pending_ambiguous_text, pending_ambiguous_expires_at
) VALUES (
  '5551000000500', '00000000-0000-4000-8000-000000000500', 'bino',
  '{"kind":"despesa","idempotencyKey":"00000000-0000-4000-8000-000000000501","version":2,"tripId":"00000000-0000-4000-8000-000000000502","value":50,"date":"2026-12-28","category":"pedagio"}'::jsonb,
  now() + interval '10 minutes', 'WA_COLETA:coleta antiga', now() + interval '10 minutes'
)
ON CONFLICT (phone_e164) DO UPDATE SET
  user_id = EXCLUDED.user_id, mode = 'bino',
  pending_proposal = EXCLUDED.pending_proposal,
  pending_expires_at = EXCLUDED.pending_expires_at,
  pending_ambiguous_text = EXCLUDED.pending_ambiguous_text,
  pending_ambiguous_expires_at = EXCLUDED.pending_ambiguous_expires_at;

SELECT is(
  public.whatsapp_confirm_launch(
    '5551000000500', '00000000-0000-4000-8000-000000000501', 1)->>'outcome',
  'stale', 'botão de versão antiga não confirma');
SELECT ok(
  (SELECT pending_proposal IS NOT NULL AND pending_ambiguous_text IS NOT NULL
     FROM public.whatsapp_sessions WHERE phone_e164 = '5551000000500'),
  'confirmação antiga preserva proposta e ambiguidade');
SELECT is(
  public.whatsapp_clear_pending(
    '5551000000500', '00000000-0000-4000-8000-000000000599', 2,
    'WA_COLETA:coleta antiga')->>'outcome',
  'stale', 'limpeza de outra chave não cancela o atual');
SELECT is(
  public.whatsapp_clear_pending(
    '5551000000500', '00000000-0000-4000-8000-000000000501', 1,
    'WA_COLETA:coleta antiga')->>'outcome',
  'stale', 'limpeza de versão antiga não cancela o atual');
SELECT is(
  public.whatsapp_clear_pending(
    '5551000000500', '00000000-0000-4000-8000-000000000501', 2,
    'WA_COLETA:outra')->>'outcome',
  'stale', 'ambiguidade diferente não é apagada');
SELECT is(
  public.whatsapp_clear_pending(
    '5551000000500', '00000000-0000-4000-8000-000000000501', 2,
    'WA_COLETA:coleta antiga')->>'outcome',
  'cleared', 'chave, versão e ambiguidade exatas limpam');
SELECT ok(
  (SELECT pending_proposal IS NULL AND pending_expires_at IS NULL
      AND pending_ambiguous_text IS NULL
      AND pending_ambiguous_expires_at IS NULL
     FROM public.whatsapp_sessions WHERE phone_e164 = '5551000000500'),
  'zero pendência depois da limpeza');
SELECT is(
  public.whatsapp_clear_pending('5551000000500', NULL, NULL, NULL)->>'outcome',
  'no_pending', 'limpeza repetida é curta e idempotente');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.whatsapp_confirm_launch(text,uuid,integer)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.whatsapp_confirm_launch(text,uuid,integer)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.whatsapp_confirm_launch(text,uuid,integer)', 'EXECUTE'),
  'só service_role confirma com chave e versão');
SELECT ok(
  NOT has_function_privilege('authenticated',
    'public.whatsapp_clear_pending(text,uuid,integer,text)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.whatsapp_clear_pending(text,uuid,integer,text)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.whatsapp_clear_pending(text,uuid,integer,text)', 'EXECUTE'),
  'só service_role limpa pendente');

SELECT * FROM finish();
ROLLBACK;

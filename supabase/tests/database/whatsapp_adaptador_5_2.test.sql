BEGIN;
SELECT plan(20);

-- Dedupe durável por wamid com lease (Passo 5.2). Tudo volta no
-- ROLLBACK; nenhum usuário real é tocado.
SELECT is(
  (public.whatsapp_claim_event(
    'wamid.teste-5-2', repeat('a', 64), 120
  ) ->> 'outcome'),
  'claimed',
  'primeira entrega reivindica o evento'
);
SELECT is(
  (public.whatsapp_claim_event(
    'wamid.teste-5-2', repeat('a', 64), 120
  ) ->> 'outcome'),
  'processing',
  'reentrega com lease vivo não duplica'
);

-- Token errado não conclui o evento de outro processamento.
SELECT is(
  public.whatsapp_finish_event(
    'wamid.teste-5-2',
    '00000000-0000-4000-8000-000000000520'::uuid,
    'done'
  ),
  false,
  'finish com token errado não conclui'
);

CREATE TEMP TABLE claim_52 ON COMMIT DROP AS
SELECT (public.whatsapp_claim_event(
  'wamid.teste-5-2-falha', repeat('b', 64), 120
) ->> 'lease_token')::uuid AS token;
SELECT is(
  public.whatsapp_finish_event(
    'wamid.teste-5-2-falha', (SELECT token FROM claim_52), 'failed'
  ),
  true,
  'falha conclui com o token do lease'
);
SELECT is(
  (public.whatsapp_claim_event(
    'wamid.teste-5-2-falha', repeat('b', 64), 120
  ) ->> 'outcome'),
  'claimed',
  'evento falho pode ser reivindicado pela reentrega'
);
SELECT is(
  (SELECT attempts FROM public.whatsapp_events
    WHERE message_id = 'wamid.teste-5-2-falha'),
  2,
  'tentativas contam a reentrega'
);

-- Concluído nunca reexecuta, mesmo com lease vencido no papel.
UPDATE public.whatsapp_events
   SET status = 'done', lease_expires_at = now() - interval '1 hour'
 WHERE message_id = 'wamid.teste-5-2-falha';
SELECT is(
  (public.whatsapp_claim_event(
    'wamid.teste-5-2-falha', repeat('b', 64), 120
  ) ->> 'outcome'),
  'done',
  'evento concluído não reexecuta'
);

-- Lease vencido em processamento é reivindicável (processo morreu).
UPDATE public.whatsapp_events
   SET lease_expires_at = now() - interval '1 minute'
 WHERE message_id = 'wamid.teste-5-2';
SELECT is(
  (public.whatsapp_claim_event(
    'wamid.teste-5-2', repeat('a', 64), 120
  ) ->> 'outcome'),
  'claimed',
  'lease vencido libera nova reivindicação'
);

SELECT throws_ok(
  $$SELECT public.whatsapp_claim_event('wamid.x', 'hash-torto', 120)$$,
  '22023',
  'whatsapp_event_invalid',
  'hash inválido é recusado'
);
SELECT throws_ok(
  $$SELECT public.whatsapp_finish_event(
      'wamid.teste-5-2',
      '00000000-0000-4000-8000-000000000520'::uuid, 'sumiu')$$,
  '22023',
  'whatsapp_event_invalid',
  'desfecho inválido é recusado'
);

-- Janela de 24h: last_inbound só anda para frente.
SELECT ok(
  public.whatsapp_touch_inbound(
    '5551000000520', now() - interval '2 hours'
  ) IS NOT NULL,
  'touch registra last_inbound'
);
SELECT is(
  public.whatsapp_touch_inbound(
    '5551000000520', now() - interval '3 hours'
  ),
  (SELECT last_inbound_at FROM public.whatsapp_sessions
    WHERE phone_e164 = '5551000000520'),
  'mensagem antiga não volta o relógio da janela'
);

-- Resultado concluído guardado: falha de envio reentrega só o
-- plano, sem repetir o turno. Token errado não grava resultado.
CREATE TEMP TABLE claim_result_52 ON COMMIT DROP AS
SELECT (public.whatsapp_claim_event(
  'wamid.teste-5-2-resultado', repeat('c', 64), 120
) ->> 'lease_token')::uuid AS token;
SELECT is(
  public.whatsapp_save_event_result(
    'wamid.teste-5-2-resultado',
    '00000000-0000-4000-8000-000000000520'::uuid,
    '{"messages":[{"body":"oi"}],"sent":0}'::jsonb
  ),
  false,
  'resultado com token errado não grava'
);
SELECT is(
  public.whatsapp_save_event_result(
    'wamid.teste-5-2-resultado', (SELECT token FROM claim_result_52),
    '{"messages":[{"body":"oi"}],"sent":0}'::jsonb
  ),
  true,
  'resultado concluído grava com o token do lease'
);
SELECT is(
  public.whatsapp_finish_event(
    'wamid.teste-5-2-resultado', (SELECT token FROM claim_result_52),
    'failed'
  ),
  true,
  'falha de envio marca o evento para reentrega'
);
SELECT is(
  (public.whatsapp_claim_event(
    'wamid.teste-5-2-resultado', repeat('c', 64), 120
  ) -> 'result_payload' -> 'messages' -> 0 ->> 'body'),
  'oi',
  'reentrega devolve o plano guardado sem repetir o turno'
);

-- RLS e grants: cliente nenhum lê evento/sessão nem executa RPC.
SELECT ok(
  NOT has_table_privilege('anon', 'public.whatsapp_events', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.whatsapp_events', 'SELECT'),
  'anon e authenticated sem leitura em whatsapp_events'
);
SELECT ok(
  NOT has_table_privilege('anon', 'public.whatsapp_sessions', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.whatsapp_sessions', 'SELECT'),
  'anon e authenticated sem leitura em whatsapp_sessions'
);
SELECT ok(
  NOT has_function_privilege('anon',
    'public.whatsapp_claim_event(text,text,integer)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated',
    'public.whatsapp_claim_event(text,text,integer)', 'EXECUTE'),
  'claim só para service_role'
);
SELECT ok(
  (SELECT bool_and(relrowsecurity) FROM pg_class
    WHERE relname IN ('whatsapp_events', 'whatsapp_sessions')),
  'RLS ligada nas duas tabelas do adaptador'
);

SELECT * FROM finish();
ROLLBACK;

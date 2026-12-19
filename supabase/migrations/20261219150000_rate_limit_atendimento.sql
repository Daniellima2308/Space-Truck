-- Atendimento (send-contact-email) entra na quota diária das Edge Functions:
-- cada chamada vira e-mail pelo Resend, sem teto um usuário logado lotaria a
-- caixa do Daniel e esgotaria a cota compartilhada com o aviso de lote.
-- Teto aplicado na função: 10 mensagens/dia por usuário
-- (DAILY_LIMIT_SUPPORT_PER_USER em supabase/functions/_shared/rateLimit.ts).

ALTER TABLE public.edge_function_rate_limits
  DROP CONSTRAINT IF EXISTS edge_function_rate_limits_function_name_check;

ALTER TABLE public.edge_function_rate_limits
  ADD CONSTRAINT edge_function_rate_limits_function_name_check
  CHECK (function_name IN ('calculate-route', 'calculate-toll', 'send-contact-email'));

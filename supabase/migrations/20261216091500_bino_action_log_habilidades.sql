-- Log de ações do Bino: amplia os CHECKs para as habilidades novas.
--
-- Além de confirmar/desfazer lançamento, o Bino agora abre viagem pela
-- conversa (actions confirmar_habilidade e desfazer_habilidade, tabela
-- trips). Sem ampliar os CHECKs, o log dessas ações falharia em
-- silêncio (a escrita na função é best effort) e a auditoria ficaria
-- incompleta. Nenhuma policy muda: RLS continua só do próprio usuário.

ALTER TABLE public.bino_action_log
  DROP CONSTRAINT IF EXISTS bino_action_log_action_check;
ALTER TABLE public.bino_action_log
  ADD CONSTRAINT bino_action_log_action_check
  CHECK (action IN (
    'confirmar_lancamento',
    'desfazer_lancamento',
    'abrir_viagem',
    'desfazer_habilidade'
  ));

ALTER TABLE public.bino_action_log
  DROP CONSTRAINT IF EXISTS bino_action_log_record_table_check;
ALTER TABLE public.bino_action_log
  ADD CONSTRAINT bino_action_log_record_table_check
  CHECK (record_table IN ('expenses', 'fuelings', 'freights', 'trips'));

COMMENT ON TABLE public.bino_action_log IS
  'Log das ações do Bino confirmadas/desfeitas pelo usuário (lançamentos em expenses, fuelings e freights; abertura de viagem em trips).';

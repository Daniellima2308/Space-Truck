-- Log de ações do Bino com dados do usuário (confirmar/desfazer lançamento).
--
-- O Bino propõe lançamentos no chat e só grava depois que o usuário
-- confirma o cartão (Edge Function `bino`, actions confirmar_lancamento e
-- desfazer_lancamento). Esta tabela registra cada ação confirmada ou
-- desfeita, para auditoria e para o usuário poder ver o que o Bino lançou
-- na conta dele. A escrita na função é best effort: sem esta tabela, a
-- confirmação continua funcionando, só sem log.
--
-- Segurança: RLS ligado e policies só do próprio usuário
-- (auth.uid() = user_id) para select/insert/delete. Sem policy de update:
-- log não se edita. A função escreve com o JWT do usuário (nunca service
-- role), então a RLS é quem manda também aqui.

CREATE TABLE IF NOT EXISTS public.bino_action_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  action text NOT NULL
    CHECK (action IN ('confirmar_lancamento', 'desfazer_lancamento')),
  record_table text NOT NULL
    CHECK (record_table IN ('expenses', 'fuelings', 'freights')),
  record_id uuid NOT NULL,
  summary text,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.bino_action_log IS
  'Log das ações do Bino confirmadas/desfeitas pelo usuário (lançamentos em expenses, fuelings e freights).';

CREATE INDEX IF NOT EXISTS bino_action_log_user_id_created_at_idx
  ON public.bino_action_log (user_id, created_at DESC);

ALTER TABLE public.bino_action_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.bino_action_log FROM PUBLIC;
REVOKE ALL ON TABLE public.bino_action_log FROM anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.bino_action_log TO authenticated;

DROP POLICY IF EXISTS "bino_action_log_select_own" ON public.bino_action_log;
CREATE POLICY "bino_action_log_select_own"
  ON public.bino_action_log
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "bino_action_log_insert_own" ON public.bino_action_log;
CREATE POLICY "bino_action_log_insert_own"
  ON public.bino_action_log
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "bino_action_log_delete_own" ON public.bino_action_log;
CREATE POLICY "bino_action_log_delete_own"
  ON public.bino_action_log
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

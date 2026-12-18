-- Space PX Fase 5 (Avisos, issue #273): encerramento pela galera.
--
-- Decisão de Daniel (2026-12-11, cap. 25): 2 marcações de "Já saiu"
-- encerram o aviso. Quem marca não é o autor e o RLS de
-- space_px_alerts só deixa o autor atualizar o próprio aviso, então
-- o encerramento precisa acontecer no banco: trigger SECURITY
-- DEFINER que reconta os "Já saiu" a cada inserção, troca ou
-- remoção de confirmação e ajusta o status.
--
-- Recontagem nos dois sentidos: se um "Já saiu" é desfeito ou trocado
-- para "Ainda tá lá" e a contagem cai abaixo de 2, o aviso encerrado
-- pela galera volta a "ativo" (a expiração continua sendo calculada
-- do tipo + última confirmação; aviso expirado não é reaberto aqui
-- porque o status "expirado" nunca é tocado).
CREATE OR REPLACE FUNCTION public.space_px_alert_confirmations_close_alert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target_alert_id UUID;
  gone_count INTEGER;
BEGIN
  FOREACH target_alert_id IN ARRAY ARRAY[OLD.alert_id, NEW.alert_id]
  LOOP
    CONTINUE WHEN target_alert_id IS NULL;
    SELECT count(*) INTO gone_count
      FROM public.space_px_alert_confirmations
      WHERE alert_id = target_alert_id AND verdict = 'ja_saiu';
    IF gone_count >= 2 THEN
      UPDATE public.space_px_alerts
        SET status = 'encerrado'
        WHERE id = target_alert_id AND status = 'ativo';
    ELSIF TG_OP <> 'INSERT' AND OLD.verdict = 'ja_saiu' THEN
      -- Só reabre quando um "Já saiu" foi desfeito/trocado; confirmação
      -- nova nunca reabre aviso que o autor encerrou.
      UPDATE public.space_px_alerts
        SET status = 'ativo'
        WHERE id = target_alert_id AND status = 'encerrado';
    END IF;
  END LOOP;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS space_px_alert_confirmations_close_alert
  ON public.space_px_alert_confirmations;

CREATE TRIGGER space_px_alert_confirmations_close_alert
  AFTER INSERT OR UPDATE OR DELETE ON public.space_px_alert_confirmations
  FOR EACH ROW EXECUTE FUNCTION public.space_px_alert_confirmations_close_alert();

-- ============================================================================
-- ATENÇÃO — NÃO APLICAR EM PRODUÇÃO SEM AUTORIZAÇÃO EXPLÍCITA DO DANIEL.
-- ============================================================================
-- Esta migration re-semeia os 12 canais públicos do PX (B2, issue #254).
--
-- Causa-raiz: a migration 20260301170858 fez
--   DELETE FROM public.px_channels WHERE type = 'public';
-- "para re-semear", mas nunca reinseriu os canais. O único INSERT dos
-- canais existe na migration original 20260228195345, que já tinha rodado.
-- Resultado: todo banco que rodou as duas migrations ficou com 0 canais
-- e o PX 100% vazio, sem nenhuma forma de criar um canal pela UI.
--
-- Esta migration é idempotente: só insere os canais cujos nomes ainda não
-- existem, então pode rodar com segurança em qualquer ambiente (não duplica
-- canais criados por usuários nem os que já foram re-semeados).
--
-- A criação de canal pela UI (PR desta branch) já permite que usuários
-- criem comunidades mesmo sem esta migration; ela só devolve os 12 canais
-- padrão (CH Geral, Dutra, Régis Bittencourt, etc.).
-- ============================================================================

insert into public.px_channels (name, type)
select seed.name, 'public'
from (values
  ('CH Geral'),
  ('Dutra (BR-116)'),
  ('Régis Bittencourt (BR-116)'),
  ('Rio-Bahia (BR-116)'),
  ('Planalto Sul (BR-116)'),
  ('Fernão Dias (BR-381)'),
  ('Transbrasiliana (BR-153)'),
  ('Rota da Soja (BR-163)'),
  ('Litorânea (BR-101)'),
  ('BR-040'),
  ('BR-277 (PR)'),
  ('Anhanguera/Bandeirantes')
) as seed(name)
where not exists (
  select 1 from public.px_channels existing
  where existing.name = seed.name
);

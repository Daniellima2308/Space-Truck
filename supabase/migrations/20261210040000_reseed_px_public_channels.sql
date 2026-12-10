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
-- Esta migration é idempotente quanto aos canais de sistema: só insere um
-- canal padrão quando ainda não existe um canal PÚBLICO DE SISTEMA com
-- aquele nome (creator_id IS NULL). Um canal privado homônimo não impede
-- o re-seed do público, e um canal público criado por um usuário também
-- não impede — o canal padrão volta como canal de sistema (sem dono, e
-- portanto sem ninguém que possa apagá-lo pela policy "Creators can delete
-- own channels"). Caso raro: se um usuário já criou um canal público com
-- o nome de um padrão, haverá dois canais com o mesmo nome na lista; o de
-- sistema é o canônico e não pode ser apagado.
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
    and existing.type = 'public'
    and existing.creator_id is null
);

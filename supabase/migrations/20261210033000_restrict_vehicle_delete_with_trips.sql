-- ============================================================================
-- ATENÇÃO — NÃO APLICAR EM PRODUÇÃO SEM AUTORIZAÇÃO EXPLÍCITA DO DANIEL.
-- ============================================================================
-- Esta migration é defesa em profundidade do bloqueador B1 (issue #254):
-- hoje trips.vehicle_id tem ON DELETE CASCADE, então apagar um veículo
-- apagaria as viagens dele (aberta e finalizadas) com fretes,
-- abastecimentos e despesas — sem aviso.
--
-- A correção principal já está na camada do app (PR desta branch):
-- deleteVehicle barra a exclusão quando o veículo tem viagens, e a tela
-- de Veículos avisa antes de confirmar. A guarda do app estreita a janela
-- de corrida (TOCTOU) com uma re-checagem antes do delete, mas só o banco
-- elimina a corrida de vez — por isso esta migration existe.
--
-- ATENÇÃO — CONFLITO COM A EXCLUSÃO CONFIRMADA DE HISTÓRICO: o app permite
-- excluir um veículo que só tem viagens finalizadas, com confirmação
-- explícita do motorista (allowFinishedTrips). Com RESTRICT aplicado, o
-- Postgres recusa TODA exclusão de veículo que ainda tem viagens,
-- finalizadas inclusive (erro 23503), então essa confirmação vira um beco
-- sem saída: o motorista confirma e o banco recusa. O app traduz o 23503
-- em mensagem amigável, mas a exclusão não acontece. Antes de aplicar,
-- o Daniel precisa decidir: (a) aplicar o RESTRICT e passar a bloquear
-- qualquer exclusão de veículo com viagens (remover o allowFinishedTrips);
-- ou (b) manter a exclusão confirmada de histórico e aceitar a janela de
-- corrida residual da guarda do app. Não aplique sem essa decisão.
--
-- O que esta migration faz: troca o CASCADE por RESTRICT, para que o
-- próprio banco recuse apagar um veículo que ainda tem viagens, mesmo
-- que algum outro cliente ou SQL direto tente fazê-lo.
--
-- Por que ela NÃO vai junto com a aplicação automática: trocar a FK é
-- uma mudança de comportamento do banco em produção. Ela só deve ser
-- aplicada depois de autorização explícita, com o app já em produção
-- com a guarda da camada do app.
-- ============================================================================

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'trips_vehicle_id_fkey'
      and conrelid = 'public.trips'::regclass
      and confdeltype = 'c' -- 'c' = ON DELETE CASCADE
  ) then
    alter table public.trips drop constraint trips_vehicle_id_fkey;
    alter table public.trips
      add constraint trips_vehicle_id_fkey
      foreign key (vehicle_id) references public.vehicles(id) on delete restrict;
  end if;
end
$$;

notify pgrst, 'reload schema';

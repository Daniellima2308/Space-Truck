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
-- de Veículos avisa antes de confirmar. O app funciona corretamente com
-- ou sem esta migration.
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

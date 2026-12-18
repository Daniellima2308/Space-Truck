-- Fatia 4 da #245: fechar o legado.
-- As transições protegidas (concluir frete, encerrar viagem, mexer no
-- odômetro/revisão) só acontecem dentro das RPCs transacionais, cuja
-- dona é a role restrita st245_finish_writer. UPDATE direto de
-- authenticated/anon contornando a RPC é recusado pelo banco, mesmo
-- com cliente antigo. Edições legítimas de outros campos e o início
-- condicional de frete (planned -> in_progress, fatia 2) seguem livres.
-- service_role/postgres (operação administrativa) não são barrados.
-- Uma função por tabela: campo de NEW só é referenciado na tabela dona.

CREATE OR REPLACE FUNCTION private.st245_block_direct_freight_completion()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND NEW.status = 'completed'
     AND OLD.status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'freight_completion_requires_rpc'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.st245_block_direct_trip_finish()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND (
       (NEW.status = 'finished' AND OLD.status IS DISTINCT FROM 'finished')
       OR NEW.finished_at IS DISTINCT FROM OLD.finished_at
       OR NEW.st245_revision IS DISTINCT FROM OLD.st245_revision
     ) THEN
    RAISE EXCEPTION 'trip_finish_requires_rpc'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.st245_block_direct_odometer_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND (
       NEW.current_km IS DISTINCT FROM OLD.current_km
       OR NEW.st245_revision IS DISTINCT FROM OLD.st245_revision
     ) THEN
    RAISE EXCEPTION 'odometer_update_requires_rpc'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.st245_block_direct_freight_completion()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.st245_block_direct_trip_finish()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.st245_block_direct_odometer_update()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS st245_block_direct_freight_completion ON public.freights;
CREATE TRIGGER st245_block_direct_freight_completion
  BEFORE UPDATE OF status ON public.freights
  FOR EACH ROW
  EXECUTE FUNCTION private.st245_block_direct_freight_completion();

DROP TRIGGER IF EXISTS st245_block_direct_trip_finish ON public.trips;
CREATE TRIGGER st245_block_direct_trip_finish
  BEFORE UPDATE OF status, finished_at, st245_revision ON public.trips
  FOR EACH ROW
  EXECUTE FUNCTION private.st245_block_direct_trip_finish();

DROP TRIGGER IF EXISTS st245_block_direct_odometer_update ON public.vehicles;
CREATE TRIGGER st245_block_direct_odometer_update
  BEFORE UPDATE OF current_km, st245_revision ON public.vehicles
  FOR EACH ROW
  EXECUTE FUNCTION private.st245_block_direct_odometer_update();

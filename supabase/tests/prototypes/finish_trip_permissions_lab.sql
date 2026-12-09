-- Hipótese de autorização para o laboratório descartável.
-- Não é migration. Revogar DML direto quebraria clientes atuais: não implantar.
BEGIN;
CREATE ROLE st245_finish_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT USAGE ON SCHEMA public, st245_lab TO st245_finish_writer;
-- O schema auth pertence a um role administrado pelo Supabase.
-- O runner concede apenas USAGE e EXECUTE em auth.uid() separadamente, no container local.
GRANT SELECT, UPDATE ON public.vehicles, public.trips, public.freights TO st245_finish_writer;
GRANT SELECT, INSERT, UPDATE ON st245_lab.receipts TO st245_finish_writer;
CREATE POLICY writer_own_receipt ON st245_lab.receipts TO st245_finish_writer
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
-- Políticas existentes das tabelas públicas usam auth.uid(); role sem BYPASSRLS e sem propriedade das tabelas.
GRANT CREATE ON SCHEMA st245_lab TO st245_finish_writer;
-- O proprietário atual precisa poder assumir o novo role durante a transferência.
-- Configurar a função antes da troca de proprietário.
GRANT st245_finish_writer TO CURRENT_USER WITH SET TRUE;
ALTER FUNCTION st245_lab.finish_trip(uuid,uuid,bigint,bigint,double precision) SECURITY DEFINER;
REVOKE ALL ON FUNCTION st245_lab.finish_trip(uuid,uuid,bigint,bigint,double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION st245_lab.finish_trip(uuid,uuid,bigint,bigint,double precision) TO authenticated;
ALTER FUNCTION st245_lab.finish_trip(uuid,uuid,bigint,bigint,double precision) OWNER TO st245_finish_writer;
REVOKE CREATE ON SCHEMA st245_lab FROM st245_finish_writer;
REVOKE st245_finish_writer FROM CURRENT_USER;

REVOKE ALL ON st245_lab.receipts FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.vehicles, public.trips, public.freights FROM PUBLIC, anon, authenticated;

INSERT INTO public.vehicles(id,user_id,brand,model,year,plate,current_km)
SELECT ('24700000-0000-4000-8000-0000000000'||i)::uuid,
  '24700000-0000-4000-8000-000000000001'::uuid,
  'Teste','Lab',2020,'LAB00'||i,1000 FROM generate_series(15,16) i;
INSERT INTO public.trips(id,user_id,vehicle_id,status)
SELECT ('24700000-0000-4000-8000-0000000000'||i)::uuid,v.user_id,v.id,'open'
FROM generate_series(25,26) i JOIN public.vehicles v ON v.id=('24700000-0000-4000-8000-0000000000'||(i-10))::uuid;
INSERT INTO public.freights(id,user_id,trip_id,origin,destination,status,km_initial)
SELECT ('24700000-0000-4000-8000-0000000000'||i)::uuid,t.user_id,t.id,'A','B','in_progress',1000
FROM generate_series(35,36) i JOIN public.trips t ON t.id=('24700000-0000-4000-8000-0000000000'||(i-10))::uuid;
COMMIT;

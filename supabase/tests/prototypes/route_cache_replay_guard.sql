-- Proposta de reconciliação exclusivamente local. NÃO aplicar ao remoto.
-- Substitui somente a cópia temporária da migration conflitante 20260318224305.
-- Contrato obtido por consulta de catálogo em produção, em leitura, 04/12/2026.
-- Não altera a tabela; rejeita divergências em vez de ocultá-las.
DO $guard$
DECLARE
  previous_path text := current_setting('search_path');
  actual jsonb;
  expected constant jsonb := $contract${"rls":true,"columns":[["id","uuid","NO","gen_random_uuid()"],["user_id","uuid","NO",null],["origin_label","text","NO",null],["destination_label","text","NO",null],["origin_normalized","text","NO",null],["destination_normalized","text","NO",null],["distance_km","double precision","NO",null],["origin_lat","double precision","NO",null],["origin_lon","double precision","NO",null],["destination_lat","double precision","NO",null],["destination_lon","double precision","NO",null],["provider","text","NO","'tomtom'::text"],["last_verified_at","timestamp with time zone","NO","now()"],["last_used_at","timestamp with time zone","YES",null],["hit_count","integer","NO","0"],["created_at","timestamp with time zone","NO","now()"],["updated_at","timestamp with time zone","NO","now()"]],"indexes":[["route_cache_directional_unique","CREATE UNIQUE INDEX route_cache_directional_unique ON public.route_cache USING btree (user_id, origin_normalized, destination_normalized)"],["route_cache_lookup_idx","CREATE INDEX route_cache_lookup_idx ON public.route_cache USING btree (user_id, origin_normalized, destination_normalized)"],["route_cache_pkey","CREATE UNIQUE INDEX route_cache_pkey ON public.route_cache USING btree (id)"]],"policies":[["Users can insert own route cache","PERMISSIVE",["public"],"INSERT",null,"(auth.uid() = user_id)"],["Users can update own route cache","PERMISSIVE",["public"],"UPDATE","(auth.uid() = user_id)",null],["Users can view own route cache","PERMISSIVE",["public"],"SELECT","(auth.uid() = user_id)",null]],"triggers":["CREATE TRIGGER update_route_cache_updated_at BEFORE UPDATE ON public.route_cache FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()"],"constraints":[["route_cache_directional_unique","UNIQUE (user_id, origin_normalized, destination_normalized)"],["route_cache_pkey","PRIMARY KEY (id)"],["route_cache_user_id_fkey","FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE"]]}$contract$::jsonb;
BEGIN
  PERFORM set_config('search_path', 'public, pg_catalog', true);
  SELECT jsonb_build_object(
    'columns',(SELECT jsonb_agg(jsonb_build_array(column_name,data_type,is_nullable,column_default) ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='public' AND table_name='route_cache'),
    'constraints',(SELECT jsonb_agg(jsonb_build_array(conname,pg_get_constraintdef(oid)) ORDER BY conname) FROM pg_constraint WHERE conrelid=to_regclass('public.route_cache')),
    'indexes',(SELECT jsonb_agg(jsonb_build_array(indexname,indexdef) ORDER BY indexname) FROM pg_indexes WHERE schemaname='public' AND tablename='route_cache'),
    'policies',(SELECT jsonb_agg(jsonb_build_array(policyname,permissive,roles,cmd,qual,with_check) ORDER BY policyname) FROM pg_policies WHERE schemaname='public' AND tablename='route_cache'),
    'triggers',(SELECT jsonb_agg(pg_get_triggerdef(oid) ORDER BY tgname) FROM pg_trigger WHERE tgrelid=to_regclass('public.route_cache') AND NOT tgisinternal),
    'rls',(SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('public.route_cache'))
  ) INTO actual;
  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'route_cache: contrato historico divergente (replay interrompido)' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('search_path', previous_path, true);
END
$guard$;

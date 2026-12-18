BEGIN;
SELECT plan(4);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'trips_single_open_per_vehicle_idx'
      AND indexdef ILIKE '%UNIQUE%'
      AND indexdef ILIKE '%WHERE%status = ''open''%'
  ),
  'uma viagem aberta por veiculo e garantida por indice unico parcial'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'freights_single_in_progress_per_trip_idx'
      AND indexdef ILIKE '%UNIQUE%'
      AND indexdef ILIKE '%WHERE%status = ''in_progress''%'
  ),
  'um frete em andamento por viagem e garantido por indice unico parcial'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.bino_open_trip(uuid,uuid)', 'EXECUTE'),
  'authenticated can execute bino_open_trip'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.bino_open_trip(uuid,uuid)', 'EXECUTE'),
  'anon cannot execute bino_open_trip'
);

SELECT * FROM finish();
ROLLBACK;

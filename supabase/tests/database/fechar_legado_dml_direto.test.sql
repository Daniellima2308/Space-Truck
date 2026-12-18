BEGIN;
SELECT plan(4);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'st245_block_direct_freight_completion'
      AND tgrelid = 'public.freights'::regclass
      AND NOT tgisinternal
  ),
  'concluir frete por UPDATE direto e barrado por gatilho'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'st245_block_direct_trip_finish'
      AND tgrelid = 'public.trips'::regclass
      AND NOT tgisinternal
  ),
  'encerrar viagem por UPDATE direto e barrado por gatilho'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'st245_block_direct_odometer_update'
      AND tgrelid = 'public.vehicles'::regclass
      AND NOT tgisinternal
  ),
  'odometro por UPDATE direto e barrado por gatilho'
);

SELECT ok(
  NOT has_function_privilege(
    'authenticated',
    'private.st245_block_direct_freight_completion()',
    'EXECUTE'
  ),
  'authenticated nao executa a funcao do gatilho diretamente'
);

SELECT * FROM finish();
ROLLBACK;

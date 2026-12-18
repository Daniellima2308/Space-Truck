BEGIN;
SELECT plan(4);

SELECT ok(
  has_function_privilege(
    'authenticated',
    'public.correct_vehicle_odometer(uuid,uuid,bigint,double precision,double precision,boolean)',
    'EXECUTE'
  ),
  'authenticated can execute correct_vehicle_odometer'
);

SELECT ok(
  NOT has_function_privilege(
    'anon',
    'public.correct_vehicle_odometer(uuid,uuid,bigint,double precision,double precision,boolean)',
    'EXECUTE'
  ),
  'anon cannot execute correct_vehicle_odometer'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'private'
      AND tablename = 'odometer_operation_receipts'
      AND policyname = 'odometer_writer_owns_receipts'
  ),
  'recibos de odometro tem policy do escritor restrito'
);

SELECT ok(
  (SELECT relrowsecurity FROM pg_class
   WHERE oid = 'private.odometer_operation_receipts'::regclass),
  'recibos de odometro tem RLS ativa'
);

SELECT * FROM finish();
ROLLBACK;

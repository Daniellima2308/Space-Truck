BEGIN;
SELECT plan(17);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname = 'st245_finish_writer'
      AND NOT rolcanlogin
      AND NOT rolsuper
      AND NOT rolcreaterole
      AND NOT rolbypassrls
  ),
  'writer role is no-login, non-superuser and does not bypass RLS'
);

SELECT ok(
  NOT pg_has_role('authenticated', 'st245_finish_writer', 'MEMBER'),
  'authenticated clients cannot assume the writer role'
);

SELECT is(
  (SELECT pg_get_userbyid(p.proowner)
   FROM pg_proc p
   WHERE p.oid = 'public.finish_trip(uuid,uuid,bigint,bigint,double precision,double precision,double precision,timestamptz,double precision,double precision,double precision,uuid,uuid[])'::regprocedure),
  'st245_finish_writer',
  'finish_trip is owned by the dedicated writer role'
);

SELECT ok(
  (SELECT p.prosecdef
   FROM pg_proc p
   WHERE p.oid = 'public.finish_trip(uuid,uuid,bigint,bigint,double precision,double precision,double precision,timestamptz,double precision,double precision,double precision,uuid,uuid[])'::regprocedure),
  'finish_trip is SECURITY DEFINER'
);

SELECT ok(
  has_function_privilege(
    'authenticated',
    'public.finish_trip(uuid,uuid,bigint,bigint,double precision,double precision,double precision,timestamptz,double precision,double precision,double precision,uuid,uuid[])',
    'EXECUTE'
  ),
  'authenticated can execute finish_trip'
);

SELECT diag(
  'finish_trip ACL=' || COALESCE((
    SELECT p.proacl::text FROM pg_proc p
    WHERE p.oid = 'public.finish_trip(uuid,uuid,bigint,bigint,double precision,double precision,double precision,timestamptz,double precision,double precision,double precision,uuid,uuid[])'::regprocedure
  ), 'NULL')
  || '; anon_inherits_authenticated=' || pg_has_role('anon','authenticated','USAGE')::text
  || '; anon_execute=' || has_function_privilege(
    'anon',
    'public.finish_trip(uuid,uuid,bigint,bigint,double precision,double precision,double precision,timestamptz,double precision,double precision,double precision,uuid,uuid[])',
    'EXECUTE'
  )::text
);
SELECT ok(
  NOT has_function_privilege(
    'anon',
    'public.finish_trip(uuid,uuid,bigint,bigint,double precision,double precision,double precision,timestamptz,double precision,double precision,double precision,uuid,uuid[])',
    'EXECUTE'
  ),
  'anon cannot execute finish_trip'
);

SELECT ok(
  NOT has_schema_privilege('authenticated', 'private', 'USAGE'),
  'private schema is not accessible to authenticated clients'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'private.finish_trip_receipts', 'SELECT'),
  'authenticated cannot read operation receipts'
);

SELECT ok(
  has_column_privilege('st245_finish_writer', 'public.vehicles', 'current_km', 'UPDATE')
  AND has_column_privilege('st245_finish_writer', 'public.vehicles', 'st245_revision', 'UPDATE')
  AND has_column_privilege('st245_finish_writer', 'public.trips', 'status', 'UPDATE')
  AND has_column_privilege('st245_finish_writer', 'public.freights', 'status', 'UPDATE'),
  'writer receives only the operational update columns it needs'
);

SELECT ok(
  has_column_privilege('st245_finish_writer', 'public.fuelings', 'km_current', 'SELECT')
  AND NOT has_column_privilege('st245_finish_writer', 'public.fuelings', 'km_current', 'UPDATE'),
  'writer can read fueling checkpoints but cannot mutate fuelings'
);

SELECT ok(
  NOT has_table_privilege('st245_finish_writer', 'public.vehicles', 'DELETE')
  AND NOT has_table_privilege('st245_finish_writer', 'public.trips', 'DELETE')
  AND NOT has_table_privilege('st245_finish_writer', 'public.freights', 'DELETE'),
  'writer has no delete privileges on operational tables'
);

SELECT ok(
  (SELECT relrowsecurity
   FROM pg_class
   WHERE oid = 'private.finish_trip_receipts'::regclass),
  'operation receipt table has RLS enabled'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'trips'
      AND policyname = 'finish_trip_writer_update_trips'
      AND 'st245_finish_writer' = ANY(roles)
      AND with_check IS NOT NULL
  ),
  'writer update policy has an explicit WITH CHECK'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'vehicles'
      AND policyname = 'Users can update own vehicles'
      AND 'authenticated' = ANY(roles)
  ),
  'existing vehicle update policy remains for authenticated clients'
);

SELECT ok(
  has_table_privilege('authenticated', 'public.trips', 'UPDATE')
  AND has_table_privilege('authenticated', 'public.vehicles', 'UPDATE')
  AND has_table_privilege('authenticated', 'public.freights', 'UPDATE'),
  'legacy direct DML privileges remain unchanged pending the B-9 decision'
);

SELECT ok(
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='trips' AND column_name='st245_revision')
  AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vehicles' AND column_name='st245_revision'),
  'revision columns are present on trips and vehicles'
);

SELECT ok(
  NOT has_schema_privilege('anon', 'private', 'USAGE')
  AND NOT has_schema_privilege('service_role', 'private', 'USAGE'),
  'private schema is not exposed to API roles'
);

SELECT * FROM finish();
ROLLBACK;

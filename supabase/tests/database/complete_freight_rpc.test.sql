BEGIN;
SELECT plan(8);

SELECT is(
  (SELECT pg_get_userbyid(p.proowner)
   FROM pg_proc p
   WHERE p.oid = 'public.complete_and_promote_freight(uuid,uuid,uuid,boolean,uuid)'::regprocedure),
  'st245_finish_writer',
  'complete_and_promote_freight is owned by the dedicated writer role'
);

SELECT ok(
  (SELECT p.prosecdef
   FROM pg_proc p
   WHERE p.oid = 'public.complete_and_promote_freight(uuid,uuid,uuid,boolean,uuid)'::regprocedure),
  'complete_and_promote_freight is SECURITY DEFINER'
);

SELECT ok(
  has_function_privilege(
    'authenticated',
    'public.complete_and_promote_freight(uuid,uuid,uuid,boolean,uuid)',
    'EXECUTE'
  ),
  'authenticated can execute complete_and_promote_freight'
);

SELECT ok(
  NOT has_function_privilege(
    'anon',
    'public.complete_and_promote_freight(uuid,uuid,uuid,boolean,uuid)',
    'EXECUTE'
  ),
  'anon cannot execute complete_and_promote_freight'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'private.freight_operation_receipts', 'SELECT'),
  'authenticated cannot read freight operation receipts'
);

SELECT ok(
  (SELECT relrowsecurity FROM pg_class
   WHERE oid = 'private.freight_operation_receipts'::regclass),
  'freight operation receipts have RLS enabled'
);

SELECT ok(
  has_column_privilege('st245_finish_writer', 'public.freights', 'status', 'UPDATE')
  AND has_column_privilege('st245_finish_writer', 'public.freights', 'created_at', 'SELECT'),
  'writer role has only the freight columns the RPC needs'
);

SELECT ok(
  NOT has_table_privilege('st245_finish_writer', 'public.freights', 'UPDATE'),
  'writer role has no table-wide UPDATE on freights'
);

SELECT * FROM finish();
ROLLBACK;

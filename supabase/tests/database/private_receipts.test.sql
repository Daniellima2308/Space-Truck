BEGIN;
SELECT plan(5);

SELECT is((SELECT public FROM storage.buckets WHERE id = 'receipts'), false, 'receipts bucket is private');
SELECT ok(NOT EXISTS (
  SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
  AND policyname = 'Public can view receipts'
), 'public receipt policy removed');
SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
  AND policyname = 'st254_receipt_guard' AND permissive = 'RESTRICTIVE'
  AND cmd = 'ALL' AND qual IS NOT NULL AND with_check IS NOT NULL
), 'receipt guard covers both read and write');
SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
  AND policyname = 'Users can view own receipts' AND cmd = 'SELECT'
), 'owner read policy remains');
SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
  AND policyname = 'Users can upload receipts' AND cmd = 'INSERT'
), 'owner upload policy remains');
SELECT * FROM finish();
ROLLBACK;

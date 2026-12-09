-- S1 #254: corte somente após distribuição do leitor compatível.
-- Não reescreve referências ou objetos existentes.
BEGIN;

UPDATE storage.buckets SET public = false WHERE id = 'receipts';
DROP POLICY IF EXISTS "Public can view receipts" ON storage.objects;

-- Limita inclusive políticas permissivas presentes ou adicionadas no futuro.
CREATE POLICY st254_receipt_guard ON storage.objects
AS RESTRICTIVE FOR ALL TO public
USING (
  bucket_id <> 'receipts'
  OR (auth.uid() IS NOT NULL AND (storage.foldername(name))[1] = auth.uid()::text)
)
WITH CHECK (
  bucket_id <> 'receipts'
  OR (auth.uid() IS NOT NULL AND (storage.foldername(name))[1] = auth.uid()::text)
);

COMMIT;

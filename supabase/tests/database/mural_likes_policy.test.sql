BEGIN;
SELECT plan(5);

SELECT ok(NOT EXISTS (
  SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_posts'
  AND policyname = 'Anyone can update likes'
), 'overly permissive mural likes policy removed');
SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_posts'
  AND policyname = 'Users can update own posts' AND cmd = 'UPDATE'
), 'owner update policy remains');
SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_posts'
  AND policyname = 'Anyone authenticated can read posts' AND cmd = 'SELECT'
), 'public read policy remains');
SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_likes'
  AND policyname = 'Users can insert own likes' AND cmd = 'INSERT'
), 'likes insert policy remains');
SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_likes'
  AND policyname = 'Users can delete own likes' AND cmd = 'DELETE'
), 'likes delete policy remains');
SELECT * FROM finish();
ROLLBACK;

-- Space PX — Fase 1: teste pgTAP da fundação (issue #273).
--
-- Segue o padrão de supabase/tests/database/*.test.sql: roda dentro de
-- uma transação e dá ROLLBACK no fim. Verifica estrutura, RLS, políticas
-- e seeds da migration 20261210170000_space_px_foundation.sql.
-- Não roda no `npm test` (Vitest cobre só src/**) nem localmente sem um
-- banco Postgres/Supabase: execute contra um banco descartável com a
-- migration aplicada, como no workflow sql-finish-trip-rpc-disposable.yml.
BEGIN;
SELECT plan(20);

-- 1. As 15 tabelas do Space PX existem.
SELECT is(
  (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'space_px\_%'),
  15::bigint,
  '15 tabelas space_px_* existem'
);

-- 2. RLS ativado em todas as 15.
SELECT is(
  (SELECT count(*) FROM pg_tables t
    JOIN pg_class c ON c.relname = t.tablename AND c.relnamespace = 'public'::regnamespace
   WHERE t.schemaname = 'public' AND t.tablename LIKE 'space_px\_%' AND c.relrowsecurity),
  15::bigint,
  'RLS ativado nas 15 tabelas'
);

-- 3. Seed das 5 comunidades de lançamento (cap. 5 / Q24).
SELECT is(
  (SELECT count(*) FROM public.space_px_communities),
  5::bigint,
  '5 comunidades de lançamento semeadas'
);

-- 4. Slugs exatos das comunidades de lançamento.
SELECT is(
  (SELECT array_agg(slug ORDER BY slug) FROM public.space_px_communities),
  ARRAY['avisos', 'frete', 'humor', 'manutencao', 'vendas']::text[],
  'slugs das comunidades de lançamento'
);

-- 5-6. Realtime ativo para avisos e posts (mesmo padrão do px_messages).
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'space_px_alerts'
  ),
  'space_px_alerts na publicação supabase_realtime'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'space_px_posts'
  ),
  'space_px_posts na publicação supabase_realtime'
);

-- 7. Uma reação por usuário e post.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.space_px_reactions'::regclass AND contype = 'u'
  ),
  'reactions: UNIQUE(post_id, user_id)'
);

-- 8. Uma confirmação por usuário e aviso.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.space_px_alert_confirmations'::regclass AND contype = 'u'
  ),
  'confirmations: UNIQUE(alert_id, user_id)'
);

-- 9. Um único par por conversa, em qualquer ordem.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'space_px_conversations'
      AND indexname = 'space_px_conversations_pair_idx'
  ),
  'conversations: índice único do par (LEAST/GREATEST)'
);

-- 10. Salvo aponta para exatamente um alvo (post OU aviso).
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.space_px_saves'::regclass AND contype = 'c'
  ),
  'saves: CHECK de exatamente um alvo'
);

-- 11. Um follow por usuário, tipo e alvo.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.space_px_follows'::regclass AND contype = 'u'
  ),
  'follows: UNIQUE(user_id, target_type, target_id)'
);

-- 12. month_key dos anúncios é gerado a partir de created_at.
SELECT is(
  (SELECT is_generated FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'space_px_ads' AND column_name = 'month_key'),
  'ALWAYS',
  'ads: month_key é coluna gerada (YYYY-MM)'
);

-- 13. Leitura de posts exige usuário autenticado (nada de anônimo).
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_posts'
      AND policyname = 'Authenticated users can read posts'
      AND cmd = 'SELECT' AND qual LIKE '%auth.uid() IS NOT NULL%'
  ),
  'posts: leitura pública só para autenticados'
);

-- 14. Posts têm as 4 políticas de dono (SELECT/INSERT/UPDATE/DELETE).
SELECT is(
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'space_px_posts'),
  4::bigint,
  'posts: 4 políticas'
);

-- 15. Comunidade não nasce por INSERT direto (só por pedido aprovado).
SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_communities' AND cmd = 'INSERT'
  ),
  'communities: sem política de INSERT para usuários'
);

-- 16. Denúncia não é editável pelo usuário (triagem é do painel/Bino).
SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_reports' AND cmd = 'UPDATE'
  ),
  'reports: sem política de UPDATE para usuários'
);

-- 17. Pedido de comunidade não é editável pelo usuário (aprovação é do painel/Bino).
SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_community_requests' AND cmd = 'UPDATE'
  ),
  'community_requests: sem política de UPDATE para usuários'
);

-- 18. Mensagem privada só entra em conversa aceita.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_conversation_messages'
      AND policyname = 'Participants can insert messages in accepted conversations'
      AND cmd = 'INSERT' AND with_check LIKE '%aceita%'
  ),
  'conversation_messages: INSERT exige conversa aceita'
);

-- 19. Perfil do Space PX tem user_id como chave primária.
SELECT is(
  (SELECT a.attname FROM pg_index i
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
   WHERE i.indrelid = 'public.space_px_profiles'::regclass AND i.indisprimary),
  'user_id',
  'profiles: PK é user_id'
);

-- 20. Salvos têm unicidade por usuário+alvo (2 índices parciais).
SELECT ok(
  (SELECT count(*) = 2 FROM pg_index i
   WHERE i.indrelid = 'public.space_px_saves'::regclass AND i.indisunique AND i.indpred IS NOT NULL),
  'saves: 2 índices únicos parciais (post e aviso)'
);

SELECT * FROM finish();
ROLLBACK;

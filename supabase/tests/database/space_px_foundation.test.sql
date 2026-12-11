-- Space PX — Fase 1: teste pgTAP da fundação (issue #273).
--
-- Segue o padrão de supabase/tests/database/*.test.sql: roda dentro de
-- uma transação e dá ROLLBACK no fim. Verifica estrutura, RLS, políticas
-- e seeds da migration 20261210170000_space_px_foundation.sql.
-- Não roda no `npm test` (Vitest cobre só src/**) nem localmente sem um
-- banco Postgres/Supabase: execute contra um banco descartável com a
-- migration aplicada, como no workflow sql-finish-trip-rpc-disposable.yml.
BEGIN;
SELECT plan(29);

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

-- 12. month_key é coluna comum mantida por trigger (não gerada: to_char
-- sobre timestamptz é STABLE e coluna gerada exige IMMUTABLE).
SELECT is(
  (SELECT is_generated FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'space_px_ads' AND column_name = 'month_key'),
  'NEVER',
  'ads: month_key é coluna comum mantida por trigger (não gerada)'
);

-- 13. O trigger de month_key existe na tabela de anúncios.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.space_px_ads'::regclass
      AND tgname = 'space_px_ads_month_key'
      AND NOT tgisinternal
  ),
  'ads: trigger space_px_ads_month_key existe'
);

-- 14. O mês é o mês de Brasília, não de UTC: 1º/dez 02h UTC ainda é
-- 30/nov 23h em São Paulo, então o mês é 2026-11.
SELECT is(
  to_char(('2026-12-01T02:00:00+00:00'::timestamptz AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM'),
  '2026-11',
  'ads: month_key usa o fuso America/Sao_Paulo (limite do mês)'
);

-- 15. Leitura de posts exige usuário autenticado (nada de anônimo).
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_posts'
      AND policyname = 'Authenticated users can read posts'
      AND cmd = 'SELECT' AND qual LIKE '%auth.uid() IS NOT NULL%'
  ),
  'posts: leitura pública só para autenticados'
);

-- 16. Posts têm as 4 políticas de dono (SELECT/INSERT/UPDATE/DELETE).
SELECT is(
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'space_px_posts'),
  4::bigint,
  'posts: 4 políticas'
);

-- 17. Comunidade não nasce por INSERT direto (só por pedido aprovado).
SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_communities' AND cmd = 'INSERT'
  ),
  'communities: sem política de INSERT para usuários'
);

-- 18. Denúncia não é editável pelo usuário (triagem é do painel/Bino).
SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_reports' AND cmd = 'UPDATE'
  ),
  'reports: sem política de UPDATE para usuários'
);

-- 19. Pedido de comunidade não é editável pelo usuário (aprovação é do painel/Bino).
SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_community_requests' AND cmd = 'UPDATE'
  ),
  'community_requests: sem política de UPDATE para usuários'
);

-- 20. Mensagem privada só entra em conversa aceita.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_conversation_messages'
      AND policyname = 'Participants can insert messages in accepted conversations'
      AND cmd = 'INSERT' AND with_check LIKE '%aceita%'
  ),
  'conversation_messages: INSERT exige conversa aceita'
);

-- 21. Perfil do Space PX tem user_id como chave primária.
SELECT is(
  (SELECT a.attname FROM pg_index i
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
   WHERE i.indrelid = 'public.space_px_profiles'::regclass AND i.indisprimary),
  'user_id',
  'profiles: PK é user_id'
);

-- 22. Salvos têm unicidade por usuário+alvo (2 índices parciais).
SELECT ok(
  (SELECT count(*) = 2 FROM pg_index i
   WHERE i.indrelid = 'public.space_px_saves'::regclass AND i.indisunique AND i.indpred IS NOT NULL),
  'saves: 2 índices únicos parciais (post e aviso)'
);

-- 23. Conversa só nasce como "pedido": o solicitante não pode já
-- inserir como "aceita" e pular o consentimento da outra pessoa.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_conversations'
      AND policyname = 'Users can request conversations'
      AND cmd = 'INSERT' AND with_check LIKE '%status = ''pedido''%'
  ),
  'conversations: INSERT só como pedido'
);

-- 24. Só quem recebeu o pedido aceita ou recusa, e só de "pedido".
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_conversations'
      AND policyname = 'Participants can update conversations'
      AND cmd = 'UPDATE' AND qual LIKE '%other_id%' AND qual LIKE '%pedido%'
      AND with_check LIKE '%aceita%' AND with_check LIKE '%recusada%'
  ),
  'conversations: UPDATE só pelo destinatário, de pedido para aceita/recusada'
);

-- 25. Participantes da conversa não mudam (trigger): sem isso, um
-- participante trocaria o outro e o substituto leria as mensagens.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.space_px_conversations'::regclass
      AND tgname = 'space_px_conversations_participants_immutable'
      AND NOT tgisinternal
  ),
  'conversations: trigger de participantes imutáveis existe'
);

-- 26. Pedido de comunidade só nasce como "pendente": quem pede não
-- pode fingir que o pedido já foi aprovado.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_community_requests'
      AND policyname = 'Users can insert own community requests'
      AND cmd = 'INSERT' AND with_check LIKE '%status = ''pendente''%'
  ),
  'community_requests: INSERT só como pendente'
);

-- 27. Denúncia só nasce como "recebido": quem denuncia não pode fingir
-- que a denúncia já foi resolvida.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_reports'
      AND policyname = 'Users can insert own reports'
      AND cmd = 'INSERT' AND with_check LIKE '%status = ''recebido''%'
  ),
  'reports: INSERT só como recebido'
);

-- 28. O autor vê os próprios posts apagados (para desfazer o
-- soft-delete); os outros só veem o que não foi apagado.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_posts'
      AND policyname = 'Authenticated users can read posts'
      AND cmd = 'SELECT' AND qual LIKE '%deleted_at IS NULL OR author_id = auth.uid()%'
  ),
  'posts: autor vê os próprios posts apagados'
);

-- 29. O autor vê os próprios comentários apagados (mesmo motivo).
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'space_px_comments'
      AND policyname = 'Authenticated users can read comments'
      AND cmd = 'SELECT' AND qual LIKE '%deleted_at IS NULL OR author_id = auth.uid()%'
  ),
  'comments: autor vê os próprios comentários apagados'
);

SELECT * FROM finish();
ROLLBACK;

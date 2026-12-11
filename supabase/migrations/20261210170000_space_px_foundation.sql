-- Space PX — Fase 1: modelo de dados (issue #273)
--
-- Fundação do Space PX (capítulos 1–14 do desenho completo, decididos):
-- perfis, comunidades, posts, comentários, reações, avisos em tempo real,
-- confirmações, salvos, follows, anúncios, mural de frete, conversas
-- privadas, denúncias e pedidos de comunidade.
--
-- Segurança: RLS ativado em TODAS as tabelas. Conteúdo público é legível
-- por qualquer usuário autenticado (Q6: aberto a todos os usuários) e
-- NUNCA por anônimo (toda política de leitura exige auth.uid() IS NOT NULL).
-- Escrita é sempre do próprio dono (auth.uid() = coluna de autoria).
-- Comunidades e moderação (aprovar/editar/excluir) ficam para o painel de
-- Daniel / Bino (service role) nas próximas fases: não há política de
-- INSERT/UPDATE/DELETE para usuários autenticados nessas tabelas.
--
-- Esta migration NÃO foi aplicada em produção: ela viaja na PR e só é
-- aplicada pelo fluxo de deploy de migrations após o merge.

-- ========================
-- PERFIS DO SPACE PX
-- ========================
CREATE TABLE public.space_px_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  nickname TEXT,
  truck TEXT,
  route TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.space_px_profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read Space PX profiles" ON public.space_px_profiles
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "Users can insert own Space PX profile" ON public.space_px_profiles
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own Space PX profile" ON public.space_px_profiles
  FOR UPDATE USING (auth.uid() = user_id);

CREATE TRIGGER update_space_px_profiles_updated_at
  BEFORE UPDATE ON public.space_px_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- ========================
-- COMUNIDADES
-- ========================
CREATE TABLE public.space_px_communities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa', 'arquivada')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.space_px_communities ENABLE ROW LEVEL SECURITY;

-- Leitura pública para autenticados; criação só por pedido aprovado
-- (space_px_community_requests) via painel/service role — sem política
-- de escrita para usuários autenticados nesta fase.
CREATE POLICY "Authenticated users can read communities" ON public.space_px_communities
  FOR SELECT USING (auth.uid() IS NOT NULL);

-- Comunidades de lançamento (cap. 5 / Q24): avisos, manutenção, frete,
-- humor e vendas.
INSERT INTO public.space_px_communities (slug, name, description) VALUES
  ('avisos', 'Avisos', 'Avisos de estrada e confirmações da galera'),
  ('manutencao', 'Manutenção', 'Dúvidas, dicas e ajuda sobre o caminhão'),
  ('frete', 'Frete', 'Mural de frete e conversa sobre cargas'),
  ('humor', 'Humor', 'Piada, resenha e vida na comunidade'),
  ('vendas', 'Vendas', 'Compra e venda entre a galera')
ON CONFLICT (slug) DO NOTHING;

-- ========================
-- POSTS
-- ========================
CREATE TABLE public.space_px_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id UUID NOT NULL REFERENCES public.space_px_communities(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'post' CHECK (kind IN ('post', 'dica')),
  body TEXT NOT NULL DEFAULT '',
  media_type TEXT NOT NULL DEFAULT 'none' CHECK (media_type IN ('none', 'foto', 'video', 'audio')),
  media_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX space_px_posts_community_id_idx ON public.space_px_posts (community_id);
CREATE INDEX space_px_posts_author_id_idx ON public.space_px_posts (author_id);
CREATE INDEX space_px_posts_created_at_idx ON public.space_px_posts (created_at DESC);

ALTER TABLE public.space_px_posts ENABLE ROW LEVEL SECURITY;

-- Leitura pública para autenticados. O autor vê os próprios posts
-- apagados (deleted_at preenchido) para poder desfazer o soft-delete;
-- para os outros, só aparece o que não foi apagado. Sem o "OR author",
-- o UPDATE de soft-delete falharia: o Postgres aplica a política de
-- SELECT à linha nova (deleted_at preenchido) e barraria o próprio autor.
CREATE POLICY "Authenticated users can read posts" ON public.space_px_posts
  FOR SELECT USING (auth.uid() IS NOT NULL AND (deleted_at IS NULL OR author_id = auth.uid()));

CREATE POLICY "Users can insert own posts" ON public.space_px_posts
  FOR INSERT WITH CHECK (auth.uid() = author_id);

CREATE POLICY "Users can update own posts" ON public.space_px_posts
  FOR UPDATE USING (auth.uid() = author_id);

CREATE POLICY "Users can delete own posts" ON public.space_px_posts
  FOR DELETE USING (auth.uid() = author_id);

CREATE TRIGGER update_space_px_posts_updated_at
  BEFORE UPDATE ON public.space_px_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- ========================
-- COMENTÁRIOS
-- ========================
CREATE TABLE public.space_px_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.space_px_posts(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '',
  audio_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  CHECK (body <> '' OR audio_url IS NOT NULL)
);

CREATE INDEX space_px_comments_post_id_idx ON public.space_px_comments (post_id);
CREATE INDEX space_px_comments_author_id_idx ON public.space_px_comments (author_id);

ALTER TABLE public.space_px_comments ENABLE ROW LEVEL SECURITY;

-- Mesmo padrão dos posts: o autor vê os próprios comentários apagados
-- para poder desfazer o soft-delete; os outros só veem o que não foi
-- apagado. Sem isso, o UPDATE de soft-delete do autor seria barrado
-- pela própria política de SELECT.
CREATE POLICY "Authenticated users can read comments" ON public.space_px_comments
  FOR SELECT USING (auth.uid() IS NOT NULL AND (deleted_at IS NULL OR author_id = auth.uid()));

CREATE POLICY "Users can insert own comments" ON public.space_px_comments
  FOR INSERT WITH CHECK (auth.uid() = author_id);

CREATE POLICY "Users can update own comments" ON public.space_px_comments
  FOR UPDATE USING (auth.uid() = author_id);

CREATE POLICY "Users can delete own comments" ON public.space_px_comments
  FOR DELETE USING (auth.uid() = author_id);

-- ========================
-- REAÇÕES (botão inteligente: curtir / útil)
-- ========================
CREATE TABLE public.space_px_reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.space_px_posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('curtir', 'util')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (post_id, user_id)
);

CREATE INDEX space_px_reactions_post_id_idx ON public.space_px_reactions (post_id);

ALTER TABLE public.space_px_reactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read reactions" ON public.space_px_reactions
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "Users can insert own reactions" ON public.space_px_reactions
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own reactions" ON public.space_px_reactions
  FOR DELETE USING (auth.uid() = user_id);

-- ========================
-- AVISOS EM TEMPO REAL
-- ========================
CREATE TABLE public.space_px_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('policia', 'fila', 'buraco', 'assalto', 'outro')),
  route TEXT,
  city TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  location_label TEXT,
  status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'encerrado', 'expirado')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  last_confirmed_at TIMESTAMPTZ
);

CREATE INDEX space_px_alerts_author_id_idx ON public.space_px_alerts (author_id);
CREATE INDEX space_px_alerts_status_created_at_idx ON public.space_px_alerts (status, created_at DESC);
CREATE INDEX space_px_alerts_route_idx ON public.space_px_alerts (route);

ALTER TABLE public.space_px_alerts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read alerts" ON public.space_px_alerts
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "Users can insert own alerts" ON public.space_px_alerts
  FOR INSERT WITH CHECK (auth.uid() = author_id);

CREATE POLICY "Users can update own alerts" ON public.space_px_alerts
  FOR UPDATE USING (auth.uid() = author_id);

CREATE POLICY "Users can delete own alerts" ON public.space_px_alerts
  FOR DELETE USING (auth.uid() = author_id);

-- Trava as colunas de tempo de vida do aviso (created_at, expires_at,
-- last_confirmed_at) contra o autor: no INSERT, created_at é sempre now(),
-- expires_at é sempre NULL (a expiração é calculada do tipo + base, e um
-- expires_at gravado teria prioridade) e last_confirmed_at é sempre NULL;
-- no UPDATE, created_at e expires_at são sempre os valores antigos, e
-- last_confirmed_at só muda quando a atualização vem do trigger de
-- confirmação (que marca a sessão antes de atualizar). Sem isso, o autor
-- fixaria o relógio e o aviso nunca expiraria.
CREATE OR REPLACE FUNCTION public.space_px_alerts_pin_lifetime()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.expires_at := NULL;
    NEW.last_confirmed_at := NULL;
  ELSE
    NEW.created_at := OLD.created_at;
    NEW.expires_at := OLD.expires_at;
    IF current_setting('space_px.confirmation_update', true) IS DISTINCT FROM 'true' THEN
      NEW.last_confirmed_at := OLD.last_confirmed_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER space_px_alerts_pin_lifetime
  BEFORE INSERT OR UPDATE ON public.space_px_alerts
  FOR EACH ROW EXECUTE FUNCTION public.space_px_alerts_pin_lifetime();

-- ========================
-- CONFIRMAÇÕES DE AVISO ("Ainda tá lá" / "Já saiu")
-- ========================
CREATE TABLE public.space_px_alert_confirmations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_id UUID NOT NULL REFERENCES public.space_px_alerts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  verdict TEXT NOT NULL CHECK (verdict IN ('ainda_la', 'ja_saiu')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (alert_id, user_id)
);

CREATE INDEX space_px_alert_confirmations_alert_id_idx ON public.space_px_alert_confirmations (alert_id);

ALTER TABLE public.space_px_alert_confirmations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read alert confirmations" ON public.space_px_alert_confirmations
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "Users can insert own alert confirmations" ON public.space_px_alert_confirmations
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own alert confirmations" ON public.space_px_alert_confirmations
  FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own alert confirmations" ON public.space_px_alert_confirmations
  FOR DELETE USING (auth.uid() = user_id);

-- Confirmação "Ainda tá lá" reinicia o relógio de expiração do aviso:
-- atualiza last_confirmed_at para agora, então a expiração passa a ser
-- calculada do tipo + última confirmação. SECURITY DEFINER porque a
-- atualização do aviso precisa furar o RLS (só o autor pode atualizar o
-- próprio aviso, mas quem confirma é outro usuário); a função só toca
-- last_confirmed_at do aviso confirmado. Marca a sessão antes de atualizar
-- para o trigger de trava (space_px_alerts_pin_lifetime) permitir a mudança.
CREATE OR REPLACE FUNCTION public.space_px_alert_confirmations_touch_alert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.verdict = 'ainda_la' THEN
    PERFORM set_config('space_px.confirmation_update', 'true', true);
    UPDATE public.space_px_alerts
      SET last_confirmed_at = now()
      WHERE id = NEW.alert_id;
    PERFORM set_config('space_px.confirmation_update', 'false', true);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER space_px_alert_confirmations_touch_alert
  AFTER INSERT OR UPDATE ON public.space_px_alert_confirmations
  FOR EACH ROW EXECUTE FUNCTION public.space_px_alert_confirmations_touch_alert();

-- ========================
-- SALVOS (atalho vivo: aponta para o original, nunca cópia)
-- ========================
CREATE TABLE public.space_px_saves (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  post_id UUID REFERENCES public.space_px_posts(id) ON DELETE CASCADE,
  alert_id UUID REFERENCES public.space_px_alerts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((post_id IS NULL) <> (alert_id IS NULL))
);

CREATE INDEX space_px_saves_user_id_idx ON public.space_px_saves (user_id);
-- Exatamente um salvo por usuário e alvo (post ou aviso).
CREATE UNIQUE INDEX space_px_saves_user_post_idx ON public.space_px_saves (user_id, post_id) WHERE post_id IS NOT NULL;
CREATE UNIQUE INDEX space_px_saves_user_alert_idx ON public.space_px_saves (user_id, alert_id) WHERE alert_id IS NOT NULL;

ALTER TABLE public.space_px_saves ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own saves" ON public.space_px_saves
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own saves" ON public.space_px_saves
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own saves" ON public.space_px_saves
  FOR DELETE USING (auth.uid() = user_id);

-- ========================
-- FOLLOWS (rota, comunidade, pessoa — e mais, no futuro)
-- ========================
CREATE TABLE public.space_px_follows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('rota', 'comunidade', 'pessoa')),
  target_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, target_type, target_id)
);

CREATE INDEX space_px_follows_user_id_idx ON public.space_px_follows (user_id);
CREATE INDEX space_px_follows_target_idx ON public.space_px_follows (target_type, target_id);

ALTER TABLE public.space_px_follows ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read follows" ON public.space_px_follows
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "Users can insert own follows" ON public.space_px_follows
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own follows" ON public.space_px_follows
  FOR DELETE USING (auth.uid() = user_id);

-- ========================
-- ANÚNCIOS (mercado: veículo ou produto)
-- ========================
CREATE TABLE public.space_px_ads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('veiculo', 'produto')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  city TEXT,
  photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'vendido', 'removido')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Mês de criação ("YYYY-MM", fuso de Brasília), usado no limite grátis
  -- mensal. É mantido por trigger, e NÃO por coluna gerada: to_char sobre
  -- timestamptz é STABLE (depende do fuso da sessão) e o Postgres exige
  -- expressão IMMUTABLE em coluna gerada — a migration falhava antes de
  -- criar as tabelas. O trigger usa o fuso explícito America/Sao_Paulo.
  month_key TEXT NOT NULL
);

CREATE INDEX space_px_ads_author_id_idx ON public.space_px_ads (author_id);
CREATE INDEX space_px_ads_month_key_idx ON public.space_px_ads (author_id, month_key);
CREATE INDEX space_px_ads_status_created_at_idx ON public.space_px_ads (status, created_at DESC);

-- Mantém month_key a partir de created_at (mês de Brasília) e trava
-- created_at contra o cliente: no INSERT, created_at é sempre now() (o
-- autor não pode mandar data passada para burlar o limite de 5 anúncios
-- grátis/mês); no UPDATE, created_at é sempre o valor antigo (imutável).
-- Dispara em qualquer INSERT ou UPDATE — não só em UPDATE OF created_at —
-- então nem um UPDATE direto em month_key passa: o valor é sempre
-- recalculado do created_at travado, nunca confiado no que veio na escrita.
CREATE OR REPLACE FUNCTION public.space_px_ads_set_month_key()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
  ELSE
    NEW.created_at := OLD.created_at;
  END IF;
  NEW.month_key := to_char((NEW.created_at AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM');
  RETURN NEW;
END;
$$;

CREATE TRIGGER space_px_ads_month_key
  BEFORE INSERT OR UPDATE ON public.space_px_ads
  FOR EACH ROW EXECUTE FUNCTION public.space_px_ads_set_month_key();

ALTER TABLE public.space_px_ads ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read ads" ON public.space_px_ads
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "Users can insert own ads" ON public.space_px_ads
  FOR INSERT WITH CHECK (auth.uid() = author_id);

CREATE POLICY "Users can update own ads" ON public.space_px_ads
  FOR UPDATE USING (auth.uid() = author_id);

CREATE POLICY "Users can delete own ads" ON public.space_px_ads
  FOR DELETE USING (auth.uid() = author_id);

-- ========================
-- MURAL DE FRETE
-- ========================
CREATE TABLE public.space_px_freight_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'encerrado', 'removido')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX space_px_freight_offers_author_id_idx ON public.space_px_freight_offers (author_id);
CREATE INDEX space_px_freight_offers_status_created_at_idx ON public.space_px_freight_offers (status, created_at DESC);

ALTER TABLE public.space_px_freight_offers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read freight offers" ON public.space_px_freight_offers
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "Users can insert own freight offers" ON public.space_px_freight_offers
  FOR INSERT WITH CHECK (auth.uid() = author_id);

CREATE POLICY "Users can update own freight offers" ON public.space_px_freight_offers
  FOR UPDATE USING (auth.uid() = author_id);

CREATE POLICY "Users can delete own freight offers" ON public.space_px_freight_offers
  FOR DELETE USING (auth.uid() = author_id);

-- ========================
-- CONVERSAS PRIVADAS (só com pedido aprovado)
-- ========================
CREATE TABLE public.space_px_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  other_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pedido' CHECK (status IN ('pedido', 'aceita', 'recusada')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (requester_id <> other_id)
);

-- Um único par de usuários, em qualquer ordem (pedido duplicado ou
-- invertido não cria segunda conversa).
CREATE UNIQUE INDEX space_px_conversations_pair_idx
  ON public.space_px_conversations (LEAST(requester_id, other_id), GREATEST(requester_id, other_id));

ALTER TABLE public.space_px_conversations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Participants can read conversations" ON public.space_px_conversations
  FOR SELECT USING (auth.uid() IN (requester_id, other_id));

-- Quem pede só pode criar a conversa como "pedido". Sem o status fixo
-- aqui, o solicitante poderia já inserir como "aceita" e pular o
-- consentimento da outra pessoa — o portão de "só mensagem em conversa
-- aceita" não provaria nada.
CREATE POLICY "Users can request conversations" ON public.space_px_conversations
  FOR INSERT WITH CHECK (auth.uid() = requester_id AND status = 'pedido');

-- Só quem RECEBEU o pedido pode aceitar ou recusar, e só enquanto está
-- "pedido". O solicitante não aceita o próprio pedido, e ninguém muda
-- os participantes (ver trigger abaixo): sem isso, um participante
-- poderia trocar o outro usuário e o substituto leria as mensagens
-- antigas, porque a leitura de mensagens usa os participantes atuais.
CREATE POLICY "Participants can update conversations" ON public.space_px_conversations
  FOR UPDATE USING (auth.uid() = other_id AND status = 'pedido')
  WITH CHECK (auth.uid() = other_id AND status IN ('aceita', 'recusada'));

-- Participantes não mudam: trocar requester_id/other_id reatribuiria a
-- conversa (e o acesso às mensagens) a outra pessoa. A política de
-- UPDATE não consegue expressar "coluna não muda" — o trigger garante.
CREATE OR REPLACE FUNCTION public.space_px_conversations_no_participant_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.requester_id IS DISTINCT FROM OLD.requester_id
    OR NEW.other_id IS DISTINCT FROM OLD.other_id THEN
    RAISE EXCEPTION 'participantes da conversa não podem mudar';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER space_px_conversations_participants_immutable
  BEFORE UPDATE ON public.space_px_conversations
  FOR EACH ROW EXECUTE FUNCTION public.space_px_conversations_no_participant_change();

CREATE TABLE public.space_px_conversation_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.space_px_conversations(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body TEXT,
  audio_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (body IS NOT NULL OR audio_url IS NOT NULL)
);

CREATE INDEX space_px_conversation_messages_conversation_id_idx
  ON public.space_px_conversation_messages (conversation_id, created_at);

ALTER TABLE public.space_px_conversation_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Participants can read conversation messages" ON public.space_px_conversation_messages
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.space_px_conversations c
    WHERE c.id = conversation_id
      AND auth.uid() IN (c.requester_id, c.other_id)
  ));

-- Só envia mensagem quem participa E cuja conversa foi aceita.
CREATE POLICY "Participants can insert messages in accepted conversations" ON public.space_px_conversation_messages
  FOR INSERT WITH CHECK (
    auth.uid() = author_id AND EXISTS (
      SELECT 1 FROM public.space_px_conversations c
      WHERE c.id = conversation_id
        AND c.status = 'aceita'
        AND auth.uid() IN (c.requester_id, c.other_id)
    )
  );

CREATE POLICY "Users can delete own conversation messages" ON public.space_px_conversation_messages
  FOR DELETE USING (auth.uid() = author_id);

-- ========================
-- DENÚNCIAS (fila de revisão do Bino)
-- ========================
CREATE TABLE public.space_px_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('post', 'comentario', 'anuncio', 'aviso', 'usuario', 'comunidade', 'conversa')),
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'recebido' CHECK (status IN ('recebido', 'em_analise', 'resolvido')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX space_px_reports_reporter_id_idx ON public.space_px_reports (reporter_id);
CREATE INDEX space_px_reports_status_idx ON public.space_px_reports (status, created_at DESC);

ALTER TABLE public.space_px_reports ENABLE ROW LEVEL SECURITY;

-- Quem denuncia vê as próprias denúncias; a triagem (UPDATE) fica para
-- o painel de Daniel / Bino (service role) nas próximas fases.
CREATE POLICY "Users can read own reports" ON public.space_px_reports
  FOR SELECT USING (auth.uid() = reporter_id);

CREATE POLICY "Users can insert own reports" ON public.space_px_reports
  FOR INSERT WITH CHECK (auth.uid() = reporter_id AND status = 'recebido');

-- ========================
-- PEDIDOS DE COMUNIDADE (não cria na hora)
-- ========================
CREATE TABLE public.space_px_community_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovada', 'recusada', 'ajustada')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX space_px_community_requests_requester_id_idx ON public.space_px_community_requests (requester_id);
CREATE INDEX space_px_community_requests_status_idx ON public.space_px_community_requests (status, created_at DESC);

ALTER TABLE public.space_px_community_requests ENABLE ROW LEVEL SECURITY;

-- Quem pede vê os próprios pedidos; a aprovação (UPDATE) fica para o
-- painel de Daniel / Bino (service role) nas próximas fases.
CREATE POLICY "Users can read own community requests" ON public.space_px_community_requests
  FOR SELECT USING (auth.uid() = requester_id);

CREATE POLICY "Users can insert own community requests" ON public.space_px_community_requests
  FOR INSERT WITH CHECK (auth.uid() = requester_id AND status = 'pendente');

-- ========================
-- REALTIME (mesmo padrão do px_messages)
-- ========================
ALTER PUBLICATION supabase_realtime ADD TABLE public.space_px_alerts, public.space_px_posts;

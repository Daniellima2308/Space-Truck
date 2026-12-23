-- PR 2 do cérebro unificado do Bino: conversa canônica (app + WhatsApp),
-- propostas pendentes, anexos de comprovante e medição de uso persistente.
--
-- Segurança:
-- * RLS em todas as tabelas novas; cliente autenticado só lê as próprias
--   linhas ((select auth.uid()) = user_id). Nenhuma escrita direta do
--   cliente: quem grava é a Edge Function com service_role, depois de
--   validar a identidade (JWT do app ou vínculo do WhatsApp). O user_id
--   nunca vem de texto livre nem da saída do modelo.
-- * Áudio bruto não é armazenado: anexo só aceita imagem de comprovante.
-- * Foto temporária expira com a proposta; a limpeza marca o anexo e
--   devolve o caminho para a função apagar o objeto do bucket privado.
-- * Uso justo sem franquia mensal de respostas: teto diário de turnos de
--   IA com subtetos de áudio e foto, contado de forma atômica no banco.
--   Telemetria separa custo de IA, mensagens gratuitas dentro da janela
--   de 24 horas e modelos pagos fora da janela (zerados nesta fase).
--
-- Idempotente: IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF EXISTS.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------
-- Conversa canônica
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bino_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text CHECK (title IS NULL OR char_length(title) BETWEEN 1 AND 160),
  origin_channel text NOT NULL DEFAULT 'app'
    CHECK (origin_channel IN ('app', 'whatsapp')),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'archived')),
  summary text CHECK (summary IS NULL OR char_length(summary) <= 2000),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bino_conversations_user_recent_idx
  ON public.bino_conversations (user_id, status, last_message_at DESC);
-- Uma única conversa ativa por usuário: aplicativo e WhatsApp compartilham
-- o mesmo histórico, mesmo em primeiras mensagens simultâneas.
CREATE UNIQUE INDEX IF NOT EXISTS bino_conversations_one_active_idx
  ON public.bino_conversations (user_id)
  WHERE status = 'active';

-- ---------------------------------------------------------------------
-- Anexos de comprovante (somente imagem; áudio bruto nunca é guardado)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bino_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES public.bino_conversations(id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'receipt_image'
    CHECK (kind IN ('receipt_image')),
  storage_bucket text NOT NULL DEFAULT 'receipts'
    CHECK (storage_bucket = 'receipts'),
  storage_path text NOT NULL
    CHECK (storage_path LIKE user_id::text || '/%'),
  mime_type text NOT NULL
    CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  sha256 text CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'temporary'
    CHECK (status IN ('temporary', 'linked', 'expired', 'deleted')),
  linked_table text CHECK (
    linked_table IS NULL
    OR linked_table IN ('expenses', 'fuelings', 'freights')
  ),
  linked_id uuid,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'temporary' OR expires_at IS NOT NULL),
  CHECK (
    status <> 'linked'
    OR (linked_table IS NOT NULL AND linked_id IS NOT NULL)
  ),
  UNIQUE (storage_bucket, storage_path)
);

CREATE INDEX IF NOT EXISTS bino_attachments_user_status_idx
  ON public.bino_attachments (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS bino_attachments_expiry_idx
  ON public.bino_attachments (expires_at)
  WHERE status = 'temporary';

-- O bucket privado de comprovantes só aceita imagem, com teto de tamanho:
-- áudio bruto não entra nem por upload direto do cliente.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'],
    file_size_limit = 10485760
WHERE id = 'receipts';

-- ---------------------------------------------------------------------
-- Mensagens da conversa canônica (texto sanitizado; áudio vira transcrição)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bino_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL
    REFERENCES public.bino_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('app', 'whatsapp')),
  role text NOT NULL CHECK (role IN ('user', 'bino', 'system')),
  kind text NOT NULL DEFAULT 'text'
    CHECK (kind IN ('text', 'audio_transcript', 'image', 'tool')),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 8000),
  attachment_id uuid REFERENCES public.bino_attachments(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bino_messages_conversation_recent_idx
  ON public.bino_messages (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS bino_messages_user_recent_idx
  ON public.bino_messages (user_id, created_at DESC);

-- ---------------------------------------------------------------------
-- Propostas e ações pendentes (validade curta + idempotência)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bino_pending_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL
    REFERENCES public.bino_conversations(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('app', 'whatsapp')),
  action_type text NOT NULL CHECK (char_length(action_type) BETWEEN 1 AND 80),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'cancelled', 'expired')),
  idempotency_key text NOT NULL
    CHECK (char_length(idempotency_key) BETWEEN 8 AND 200),
  attachment_id uuid REFERENCES public.bino_attachments(id) ON DELETE SET NULL,
  result jsonb CHECK (result IS NULL OR jsonb_typeof(result) = 'object'),
  expires_at timestamptz NOT NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);

-- Uma proposta pendente por conversa: confirmar ou cancelar resolve antes
-- de outra nascer, sem ambiguidade entre app e WhatsApp.
CREATE UNIQUE INDEX IF NOT EXISTS bino_pending_actions_one_pending_idx
  ON public.bino_pending_actions (conversation_id)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS bino_pending_actions_user_status_idx
  ON public.bino_pending_actions (user_id, status, expires_at);

-- ---------------------------------------------------------------------
-- Medição de uso: eventos detalhados + contador diário atômico
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bino_usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('app', 'whatsapp')),
  event_type text NOT NULL
    CHECK (event_type IN ('ai_turn', 'whatsapp_message')),
  media_kind text NOT NULL DEFAULT 'text'
    CHECK (media_kind IN ('text', 'audio', 'image', 'none')),
  provider text CHECK (provider IS NULL OR char_length(provider) <= 60),
  model text CHECK (model IS NULL OR char_length(model) <= 120),
  input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  estimated_cost_micro_usd bigint NOT NULL DEFAULT 0
    CHECK (estimated_cost_micro_usd >= 0),
  whatsapp_window text CHECK (
    whatsapp_window IS NULL
    OR whatsapp_window IN ('free_24h', 'template_outside')
  ),
  event_key text CHECK (
    event_key IS NULL OR char_length(event_key) BETWEEN 8 AND 200
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (event_type = 'whatsapp_message' AND whatsapp_window IS NOT NULL)
    OR (event_type = 'ai_turn' AND whatsapp_window IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS bino_usage_events_user_recent_idx
  ON public.bino_usage_events (user_id, created_at DESC);
-- Repetição do mesmo evento (resposta perdida) não duplica custo nem contador.
CREATE UNIQUE INDEX IF NOT EXISTS bino_usage_events_event_key_idx
  ON public.bino_usage_events (user_id, event_key)
  WHERE event_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.bino_usage_daily (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date date NOT NULL,
  ai_turns integer NOT NULL DEFAULT 0 CHECK (ai_turns >= 0),
  audio_turns integer NOT NULL DEFAULT 0 CHECK (audio_turns >= 0),
  image_turns integer NOT NULL DEFAULT 0 CHECK (image_turns >= 0),
  whatsapp_free_messages integer NOT NULL DEFAULT 0
    CHECK (whatsapp_free_messages >= 0),
  whatsapp_template_messages integer NOT NULL DEFAULT 0
    CHECK (whatsapp_template_messages >= 0),
  input_tokens bigint NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens bigint NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  estimated_cost_micro_usd bigint NOT NULL DEFAULT 0
    CHECK (estimated_cost_micro_usd >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, usage_date)
);

-- ---------------------------------------------------------------------
-- RLS rígido: leitura somente do dono; escrita somente do serviço
-- ---------------------------------------------------------------------
ALTER TABLE public.bino_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bino_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bino_pending_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bino_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bino_usage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bino_usage_daily ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.bino_conversations, public.bino_messages,
  public.bino_pending_actions, public.bino_attachments,
  public.bino_usage_events, public.bino_usage_daily
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bino_conversations, public.bino_messages,
  public.bino_pending_actions, public.bino_attachments,
  public.bino_usage_events, public.bino_usage_daily
  TO authenticated;

DROP POLICY IF EXISTS bino_conversations_select_own
  ON public.bino_conversations;
CREATE POLICY bino_conversations_select_own
  ON public.bino_conversations FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS bino_messages_select_own ON public.bino_messages;
CREATE POLICY bino_messages_select_own
  ON public.bino_messages FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS bino_pending_actions_select_own
  ON public.bino_pending_actions;
CREATE POLICY bino_pending_actions_select_own
  ON public.bino_pending_actions FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS bino_attachments_select_own ON public.bino_attachments;
CREATE POLICY bino_attachments_select_own
  ON public.bino_attachments FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS bino_usage_events_select_own ON public.bino_usage_events;
CREATE POLICY bino_usage_events_select_own
  ON public.bino_usage_events FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS bino_usage_daily_select_own ON public.bino_usage_daily;
CREATE POLICY bino_usage_daily_select_own
  ON public.bino_usage_daily FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------
-- Consumo atômico do teto diário (somente service_role)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bino_consume_ai_turn(
  p_user_id uuid,
  p_media_kind text,
  p_turn_limit integer DEFAULT 40,
  p_audio_limit integer DEFAULT 8,
  p_image_limit integer DEFAULT 5
)
RETURNS TABLE (
  allowed boolean,
  ai_turns integer,
  audio_turns integer,
  image_turns integer,
  usage_date date
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_date date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_row public.bino_usage_daily%ROWTYPE;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id é obrigatório';
  END IF;
  IF p_media_kind NOT IN ('text', 'audio', 'image') THEN
    RAISE EXCEPTION 'p_media_kind inválido';
  END IF;
  IF p_turn_limit <= 0 OR p_audio_limit < 0 OR p_image_limit < 0 THEN
    RAISE EXCEPTION 'limites inválidos';
  END IF;

  INSERT INTO public.bino_usage_daily (user_id, usage_date)
  VALUES (p_user_id, v_date)
  ON CONFLICT ON CONSTRAINT bino_usage_daily_pkey DO NOTHING;

  SELECT d.* INTO v_row
  FROM public.bino_usage_daily AS d
  WHERE d.user_id = p_user_id AND d.usage_date = v_date
  FOR UPDATE;

  IF v_row.ai_turns >= p_turn_limit
     OR (p_media_kind = 'audio' AND v_row.audio_turns >= p_audio_limit)
     OR (p_media_kind = 'image' AND v_row.image_turns >= p_image_limit) THEN
    RETURN QUERY SELECT false, v_row.ai_turns, v_row.audio_turns,
      v_row.image_turns, v_date;
    RETURN;
  END IF;

  UPDATE public.bino_usage_daily AS d SET
    ai_turns = d.ai_turns + 1,
    audio_turns = d.audio_turns + CASE WHEN p_media_kind = 'audio' THEN 1 ELSE 0 END,
    image_turns = d.image_turns + CASE WHEN p_media_kind = 'image' THEN 1 ELSE 0 END,
    updated_at = now()
  WHERE d.user_id = p_user_id AND d.usage_date = v_date
  RETURNING d.user_id, d.usage_date, d.ai_turns, d.audio_turns,
    d.image_turns, d.whatsapp_free_messages, d.whatsapp_template_messages,
    d.input_tokens, d.output_tokens, d.estimated_cost_micro_usd, d.updated_at
  INTO v_row;

  RETURN QUERY SELECT true, v_row.ai_turns, v_row.audio_turns,
    v_row.image_turns, v_date;
END;
$$;

COMMENT ON FUNCTION public.bino_consume_ai_turn(uuid, text, integer, integer, integer) IS
  'Consome um turno do teto diário de uso justo do Bino de forma atômica. Somente service_role, com user_id já validado pela Edge Function.';

REVOKE ALL ON FUNCTION public.bino_consume_ai_turn(uuid, text, integer, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_consume_ai_turn(uuid, text, integer, integer, integer)
  TO service_role;

-- ---------------------------------------------------------------------
-- Registro de uso detalhado + contadores do dia (somente service_role)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bino_record_usage(
  p_user_id uuid,
  p_channel text,
  p_event_type text,
  p_media_kind text DEFAULT 'text',
  p_provider text DEFAULT NULL,
  p_model text DEFAULT NULL,
  p_input_tokens integer DEFAULT 0,
  p_output_tokens integer DEFAULT 0,
  p_estimated_cost_micro_usd bigint DEFAULT 0,
  p_whatsapp_window text DEFAULT NULL,
  p_event_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_date date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_id uuid;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id é obrigatório';
  END IF;

  INSERT INTO public.bino_usage_events (
    user_id, channel, event_type, media_kind, provider, model,
    input_tokens, output_tokens, estimated_cost_micro_usd, whatsapp_window,
    event_key
  ) VALUES (
    p_user_id, p_channel, p_event_type, p_media_kind, p_provider, p_model,
    GREATEST(p_input_tokens, 0), GREATEST(p_output_tokens, 0),
    GREATEST(p_estimated_cost_micro_usd, 0), p_whatsapp_window, p_event_key
  )
  ON CONFLICT (user_id, event_key) WHERE event_key IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    -- Mesmo evento repetido: devolve o registro existente sem somar de novo.
    SELECT e.id INTO v_id
    FROM public.bino_usage_events AS e
    WHERE e.user_id = p_user_id AND e.event_key = p_event_key;
    RETURN v_id;
  END IF;

  INSERT INTO public.bino_usage_daily (user_id, usage_date)
  VALUES (p_user_id, v_date)
  ON CONFLICT ON CONSTRAINT bino_usage_daily_pkey DO NOTHING;

  UPDATE public.bino_usage_daily AS d SET
    whatsapp_free_messages = d.whatsapp_free_messages
      + CASE WHEN p_whatsapp_window = 'free_24h' THEN 1 ELSE 0 END,
    whatsapp_template_messages = d.whatsapp_template_messages
      + CASE WHEN p_whatsapp_window = 'template_outside' THEN 1 ELSE 0 END,
    input_tokens = d.input_tokens + GREATEST(p_input_tokens, 0),
    output_tokens = d.output_tokens + GREATEST(p_output_tokens, 0),
    estimated_cost_micro_usd = d.estimated_cost_micro_usd
      + GREATEST(p_estimated_cost_micro_usd, 0),
    updated_at = now()
  WHERE d.user_id = p_user_id AND d.usage_date = v_date;

  RETURN v_id;
END;
$$;

COMMENT ON FUNCTION public.bino_record_usage(uuid, text, text, text, text, text, integer, integer, bigint, text, text) IS
  'Registra evento de uso do Bino e soma os contadores do dia, separando IA, janela gratuita de 24 horas e modelo pago fora da janela. Somente service_role.';

REVOKE ALL ON FUNCTION public.bino_record_usage(uuid, text, text, text, text, text, integer, integer, bigint, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_record_usage(uuid, text, text, text, text, text, integer, integer, bigint, text, text)
  TO service_role;


-- ---------------------------------------------------------------------
-- Gravação atômica de mensagem (somente service_role): valida que a
-- conversa e o anexo pertencem ao usuário e atualiza a conversa na
-- mesma transação, sem mensagem órfã em falha parcial.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bino_append_message(
  p_user_id uuid,
  p_conversation_id uuid,
  p_channel text,
  p_role text,
  p_kind text,
  p_content text,
  p_attachment_id uuid DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS public.bino_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_message public.bino_messages%ROWTYPE;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id é obrigatório';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.bino_conversations AS c
    WHERE c.id = p_conversation_id AND c.user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'conversa não pertence ao usuário';
  END IF;
  IF p_attachment_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.bino_attachments AS a
    WHERE a.id = p_attachment_id AND a.user_id = p_user_id
      AND (
        a.status = 'linked'
        OR (a.status = 'temporary' AND a.expires_at > now())
      )
  ) THEN
    RAISE EXCEPTION 'anexo não pertence ao usuário ou não está disponível';
  END IF;

  INSERT INTO public.bino_messages (
    conversation_id, user_id, channel, role, kind, content,
    attachment_id, metadata
  ) VALUES (
    p_conversation_id, p_user_id, p_channel, p_role, p_kind, p_content,
    p_attachment_id, COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING * INTO v_message;

  UPDATE public.bino_conversations AS c
  SET last_message_at = GREATEST(c.last_message_at, v_message.created_at),
      updated_at = GREATEST(c.updated_at, v_message.created_at)
  WHERE c.id = p_conversation_id AND c.user_id = p_user_id;

  RETURN v_message;
END;
$$;

COMMENT ON FUNCTION public.bino_append_message(uuid, uuid, text, text, text, text, uuid, jsonb) IS
  'Grava mensagem na conversa canônica de forma atômica, validando dono da conversa e do anexo. Somente service_role.';

REVOKE ALL ON FUNCTION public.bino_append_message(uuid, uuid, text, text, text, text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_append_message(uuid, uuid, text, text, text, text, uuid, jsonb)
  TO service_role;


-- ---------------------------------------------------------------------
-- Resolução atômica de proposta (somente service_role): confirmar ou
-- cancelar só dentro da validade, expirar só depois dela, e o anexo
-- temporário vence junto na mesma transação quando não confirma.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bino_resolve_pending_action(
  p_user_id uuid,
  p_action_id uuid,
  p_status text,
  p_result jsonb DEFAULT NULL
)
RETURNS public.bino_pending_actions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_action public.bino_pending_actions%ROWTYPE;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id é obrigatório';
  END IF;
  IF p_status NOT IN ('confirmed', 'cancelled', 'expired') THEN
    RAISE EXCEPTION 'status inválido';
  END IF;

  UPDATE public.bino_pending_actions AS a
  SET status = p_status,
      result = p_result,
      resolved_at = now(),
      updated_at = now()
  WHERE a.id = p_action_id
    AND a.user_id = p_user_id
    AND a.status = 'pending'
    AND (
      (p_status = 'expired' AND a.expires_at <= now())
      OR (p_status <> 'expired' AND a.expires_at > now())
    )
  RETURNING a.* INTO v_action;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'proposta não está pendente dentro da validade';
  END IF;

  IF v_action.attachment_id IS NOT NULL AND p_status <> 'confirmed' THEN
    UPDATE public.bino_attachments AS att
    SET expires_at = now(), updated_at = now()
    WHERE att.id = v_action.attachment_id
      AND att.user_id = p_user_id
      AND att.status = 'temporary';
  END IF;

  RETURN v_action;
END;
$$;

COMMENT ON FUNCTION public.bino_resolve_pending_action(uuid, uuid, text, jsonb) IS
  'Resolve proposta pendente de forma atômica, respeitando a validade e vencendo o anexo temporário quando não confirma. Somente service_role.';

REVOKE ALL ON FUNCTION public.bino_resolve_pending_action(uuid, uuid, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_resolve_pending_action(uuid, uuid, text, jsonb)
  TO service_role;

-- ---------------------------------------------------------------------
-- Expiração de propostas e anexos temporários (somente service_role)
-- Devolve os caminhos para a função apagar os objetos do bucket privado.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bino_expire_stale()
RETURNS TABLE (attachment_id uuid, storage_bucket text, storage_path text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.bino_pending_actions
  SET status = 'expired', resolved_at = now(), updated_at = now()
  WHERE status = 'pending' AND expires_at <= now();

  -- Anexo já marcado como expirado continua elegível até a função
  -- confirmar a remoção do objeto e marcar como deleted: falha no
  -- Storage não deixa comprovante órfão sem nova tentativa.
  RETURN QUERY
  UPDATE public.bino_attachments a
  SET status = 'expired', updated_at = now()
  WHERE (a.status = 'temporary' AND a.expires_at <= now())
     OR a.status = 'expired'
  RETURNING a.id, a.storage_bucket, a.storage_path;
END;
$$;

COMMENT ON FUNCTION public.bino_expire_stale() IS
  'Expira propostas vencidas e anexos temporários vencidos, devolvendo os caminhos para remoção do bucket privado. Somente service_role.';

REVOKE ALL ON FUNCTION public.bino_expire_stale()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_expire_stale() TO service_role;

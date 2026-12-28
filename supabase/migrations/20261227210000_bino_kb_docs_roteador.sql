-- Motor 1 do Bino, PR 4.1: biblioteca técnica versionada e telemetria
-- de rota. A tabela bino_kb_docs guarda fichas técnicas (mecânica,
-- legislação e operação) lidas somente pelo servidor na rota técnica
-- do porteiro. Nenhum dado de usuário mora aqui. Escrita somente por
-- migration/service_role: authenticated, anon e PUBLIC não leem nem
-- escrevem. A telemetria de uso ganha a rota do turno e os slugs das
-- fichas usadas, sem texto do motorista.

CREATE TABLE IF NOT EXISTS public.bino_kb_docs (
  slug text PRIMARY KEY
    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 80),
  tema text NOT NULL CHECK (char_length(tema) BETWEEN 3 AND 160),
  body text NOT NULL CHECK (char_length(body) BETWEEN 40 AND 6000),
  tags text[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(tags) <= 24),
  fonte text NOT NULL CHECK (char_length(fonte) BETWEEN 3 AND 200),
  versao integer NOT NULL DEFAULT 1 CHECK (versao >= 1),
  vigencia_inicio date NOT NULL,
  vigencia_fim date
    CHECK (vigencia_fim IS NULL OR vigencia_fim >= vigencia_inicio),
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bino_kb_docs_vigencia_idx
  ON public.bino_kb_docs (ativo, vigencia_inicio, vigencia_fim);

ALTER TABLE public.bino_kb_docs ENABLE ROW LEVEL SECURITY;

-- Leitura somente do servidor: nenhuma policy para authenticated ou
-- anon, nenhum grant de escrita para cliente. service_role ignora RLS
-- e é quem a Edge Function usa depois de validar a identidade.
REVOKE ALL ON public.bino_kb_docs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bino_kb_docs TO service_role;

COMMENT ON TABLE public.bino_kb_docs IS
  'Biblioteca técnica versionada do Bino (Motor 1): fichas por slug, tema, tags, fonte e vigência, lidas somente pelo servidor na rota técnica. Sem dado de usuário.';

-- Seed dos 12 temas iniciais. Conteúdo conservador: orientação geral
-- e limite honesto, sem torque, código, pressão ou valor legal
-- inventado. Atualizar ficha é subir a versão pelo ON CONFLICT slug.
INSERT INTO public.bino_kb_docs
  (slug, tema, body, tags, fonte, versao, vigencia_inicio, vigencia_fim, ativo)
VALUES
  ('piso-minimo-frete', 'Piso mínimo do frete',
   'O piso mínimo é o valor mínimo legal do frete rodoviário de cargas, calculado por tabelas oficiais que consideram distância, tipo de carga, eixos e retorno vazio. O valor exato muda por tabela vigente e pela operação, então nunca chute um número: confira a tabela oficial atual da ANTT para a sua operação antes de fechar. Contrato abaixo do piso pode gerar multa para quem contrata. Na dúvida, peça a memória de cálculo por escrito.',
   ARRAY['piso minimo','frete','antt','tabela','contrato'],
   'Biblioteca técnica Space-Truck v1; conferir tabela oficial ANTT vigente',
   1, DATE '2026-12-27', NULL, true),
  ('multa-pontos-recurso', 'Multa, pontos e recurso',
   'Multa de trânsito tem valor, gravidade e pontos conforme a infração registrada no auto. O prazo e o caminho de defesa vêm na notificação: primeiro a defesa prévia, depois recurso à junta e, se preciso, à instância seguinte. Guarde a notificação, confira placa, local, data e enquadramento, e não deixe o prazo passar. Valor e pontos exatos só valem os do auto e da norma vigente; sem o documento na mão, não afirme número.',
   ARRAY['multa','pontos','recurso','infracao','notificacao','cnh'],
   'Biblioteca técnica Space-Truck v1; conferir auto de infração e norma vigente',
   1, DATE '2026-12-27', NULL, true),
  ('lei-do-descanso', 'Lei do descanso e jornada',
   'A lei do motorista regula jornada, pausas e descanso entre jornadas para quem dirige profissionalmente. Os tempos exatos e as exceções dependem da norma vigente e do tipo de operação, e o registro é feito no tacógrafo e no controle de jornada. Fadiga é risco de vida: sono ao volante pede parar em local seguro, nunca seguir no café e na força. Confira a regra atual antes de planejar a viagem.',
   ARRAY['descanso','jornada','lei do motorista','pausa','fadiga'],
   'Biblioteca técnica Space-Truck v1; conferir legislação vigente do motorista profissional',
   1, DATE '2026-12-27', NULL, true),
  ('tacografo', 'Tacógrafo e disco',
   'O tacógrafo registra velocidade, distância e tempo de direção e é item de fiscalização. Disco ou fita precisam estar corretos, legíveis e dentro do prazo de troca do equipamento, e o aparelho passa por verificação periódica. Tacógrafo vencido, sem disco ou com registro adulterado gera autuação e retenção. Prazo exato de troca e de verificação depende do tipo do equipamento: confira o manual e a etiqueta do seu aparelho.',
   ARRAY['tacografo','disco','fiscalizacao','velocidade','registro'],
   'Biblioteca técnica Space-Truck v1; conferir manual do equipamento e norma vigente',
   1, DATE '2026-12-27', NULL, true),
  ('arla-32', 'Arla 32 e luz no painel',
   'O Arla 32 é o reagente que reduz as emissões dos motores a diesel com sistema SCR. Luz do Arla acesa costuma indicar nível baixo, qualidade fora do padrão ou falha no sistema de dosagem. Complete com produto certificado, nunca com água nem mistura caseira, e se a luz continuar acesa procure oficina com scanner: rodar com o sistema em falha pode limitar a potência do motor. O código exato da falha só o scanner confirma.',
   ARRAY['arla','painel','emissoes','scr','luz acesa'],
   'Biblioteca técnica Space-Truck v1; conferir manual do veículo',
   1, DATE '2026-12-27', NULL, true),
  ('oleo-troca-filtro', 'Óleo do motor, troca e filtro',
   'Óleo e filtro se trocam pelo prazo do manual do veículo, contando quilometragem e tempo, o que vencer primeiro, e com a especificação exata do motor. Nível se confere com o caminhão nivelado e o motor frio ou após esperar o óleo descer. Óleo abaixo do mínimo, pressão baixa no painel ou luz de óleo acesa pedem parar e verificar antes de seguir. Viscosidade e volume exatos são do manual do seu motor, nunca de chute.',
   ARRAY['oleo','troca de oleo','filtro','motor','viscosidade'],
   'Biblioteca técnica Space-Truck v1; conferir manual do veículo',
   1, DATE '2026-12-27', NULL, true),
  ('freio-lona', 'Freio, lona e frenagem',
   'Lona gasta, tambor riscado, vazamento de ar e válvula com problema aumentam a distância de frenagem e podem travar ou puxar a roda. Sinal de alerta: pedal ou manete diferente, chiado, cheiro de queimado, perda de pressão no manômetro e freio puxando para um lado. Freio é item de vida: qualquer sintoma pede oficina antes de carregar, e descida de serra se faz com freio motor e marcha reduzida, sem cozinhar o freio de serviço.',
   ARRAY['freio','lona','tambor','frenagem','cuica','ar'],
   'Biblioteca técnica Space-Truck v1; conferir manual do veículo e oficina de freios',
   1, DATE '2026-12-27', NULL, true),
  ('pneu-calibragem', 'Pneu e calibragem',
   'Pressão certa é a da tabela do fabricante do pneu e do veículo para a carga e o eixo, medida com o pneu frio. Pneu murcho esquenta, gasta a lateral e pode estourar; cheio demais gasta o centro e perde aderência. Confira também cortes, bolhas, desgaste irregular e o aperto das porcas depois de troca de roda, com reaperto no prazo que a borracharia indicar. Número exato de pressão e de torque só da tabela e do manual, nunca de memória.',
   ARRAY['pneu','calibragem','pressao','roda','torque'],
   'Biblioteca técnica Space-Truck v1; conferir tabela do fabricante e manual do veículo',
   1, DATE '2026-12-27', NULL, true),
  ('luzes-painel-codigos', 'Luzes do painel e códigos de falha',
   'Luz vermelha no painel é parar e verificar: óleo, temperatura, freio e carga da bateria não esperam a próxima parada. Luz amarela é atenção e diagnóstico na primeira oficina com scanner. Código de falha exato só aparece no scanner e muda por montadora e modelo, então nunca invente código nem apague a falha sem corrigir a causa. Anote qual luz acendeu, quando e se o caminhão perdeu força, que isso ajuda o mecânico.',
   ARRAY['painel','luz acesa','codigo de falha','scanner','diagnostico'],
   'Biblioteca técnica Space-Truck v1; conferir manual do veículo',
   1, DATE '2026-12-27', NULL, true),
  ('eixo-suspenso-pedagio', 'Eixo suspenso e pedágio',
   'Caminhão vazio com eixo suspenso tem regra própria de cobrança em pedágio, e a isenção ou desconto depende da norma vigente e da concessionária da rodovia. Eixo levantado com carga, ou fora das condições da regra, pode ser cobrado cheio e ainda gerar autuação por excesso de peso por eixo. Antes de passar, confirme a regra da praça e ande com o eixo na posição correta para a carga que você leva.',
   ARRAY['eixo suspenso','pedagio','isencao','eixo','praca'],
   'Biblioteca técnica Space-Truck v1; conferir norma vigente e concessionária',
   1, DATE '2026-12-27', NULL, true),
  ('cnh-categoria-exame', 'CNH, categoria e exame toxicológico',
   'A categoria da CNH precisa cobrir o veículo e a combinação que você dirige, e motorista profissional tem exigências próprias de renovação e exame toxicológico conforme a norma vigente. CNH vencida, categoria errada ou exame fora do prazo geram autuação e podem impedir o trabalho. Prazos exatos mudam por idade, categoria e regra atual: confira a sua situação no órgão de trânsito antes de vencer.',
   ARRAY['cnh','categoria','exame toxicologico','renovacao','habilitacao'],
   'Biblioteca técnica Space-Truck v1; conferir órgão de trânsito e norma vigente',
   1, DATE '2026-12-27', NULL, true),
  ('rntrc-antt', 'RNTRC e registro na ANTT',
   'Quem transporta carga por conta de terceiros precisa do registro nacional de transportadores rodoviários de cargas ativo e regular, com os veículos vinculados corretamente. Registro vencido, veículo fora do cadastro ou documento divergente travam contratação e geram autuação em fiscalização. Mantenha os dados atualizados no canal oficial da ANTT e confira a situação antes de aceitar carga nova.',
   ARRAY['rntrc','antt','registro','transportador','cadastro'],
   'Biblioteca técnica Space-Truck v1; conferir canal oficial da ANTT',
   1, DATE '2026-12-27', NULL, true)
ON CONFLICT (slug) DO UPDATE SET
  tema = EXCLUDED.tema,
  body = EXCLUDED.body,
  tags = EXCLUDED.tags,
  fonte = EXCLUDED.fonte,
  versao = EXCLUDED.versao,
  vigencia_inicio = EXCLUDED.vigencia_inicio,
  vigencia_fim = EXCLUDED.vigencia_fim,
  ativo = EXCLUDED.ativo,
  updated_at = now();

-- Telemetria de rota: financeira ou técnica, e os slugs das fichas
-- usadas na técnica. Sem texto do motorista, sem dado pessoal.
ALTER TABLE public.bino_usage_events
  ADD COLUMN IF NOT EXISTS route text
    CHECK (route IS NULL OR route IN ('financeira', 'tecnica')),
  ADD COLUMN IF NOT EXISTS kb_slugs text[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(kb_slugs) <= 3);

-- A função de registro ganha rota e slugs com padrão nulo/vazio, para
-- chamador antigo continuar funcionando. Troca de assinatura exige
-- derrubar a antiga antes, senão o PostgREST fica ambíguo.
DROP FUNCTION IF EXISTS public.bino_record_usage(
  uuid, text, text, text, text, text, integer, integer, bigint, text, text
);

CREATE FUNCTION public.bino_record_usage(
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
  p_event_key text DEFAULT NULL,
  p_route text DEFAULT NULL,
  p_kb_slugs text[] DEFAULT '{}'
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
  IF p_route IS NOT NULL AND p_route NOT IN ('financeira', 'tecnica') THEN
    RAISE EXCEPTION 'rota inválida';
  END IF;

  INSERT INTO public.bino_usage_events (
    user_id, channel, event_type, media_kind, provider, model,
    input_tokens, output_tokens, estimated_cost_micro_usd, whatsapp_window,
    event_key, route, kb_slugs
  ) VALUES (
    p_user_id, p_channel, p_event_type, p_media_kind, p_provider, p_model,
    GREATEST(p_input_tokens, 0), GREATEST(p_output_tokens, 0),
    GREATEST(p_estimated_cost_micro_usd, 0), p_whatsapp_window, p_event_key,
    p_route, COALESCE(p_kb_slugs, '{}')
  )
  ON CONFLICT (user_id, event_key) WHERE event_key IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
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

COMMENT ON FUNCTION public.bino_record_usage(uuid, text, text, text, text, text, integer, integer, bigint, text, text, text, text[]) IS
  'Registra evento de uso do Bino e soma os contadores do dia, com rota do porteiro e slugs da biblioteca técnica. Somente service_role.';

REVOKE ALL ON FUNCTION public.bino_record_usage(uuid, text, text, text, text, text, integer, integer, bigint, text, text, text, text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bino_record_usage(uuid, text, text, text, text, text, integer, integer, bigint, text, text, text, text[])
  TO service_role;

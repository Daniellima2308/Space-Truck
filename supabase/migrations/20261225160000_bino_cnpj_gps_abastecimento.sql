-- Passo 3 do Bino: CNPJ + GPS do posto, com opt-in do motorista.
--
-- Desenho travado no plano aprovado (Gemini, 2026-12-25):
-- * O metadado mora em tabela auxiliar 1:1 com o abastecimento
--   (fueling_station_identity), nunca em colunas de fuelings.
--   Desfazer o abastecimento apaga o metadado junto, em cascata.
-- * profiles.station_mapping_enabled é o opt-in, desligado por
--   padrão. Sem opt-in, nada grava. Desligar interrompe o futuro
--   e exclui o passado da agregação (share_for_station_base).
-- * O cliente autenticado só lê a própria linha. Sem INSERT,
--   UPDATE ou DELETE direto: escrita só pelas RPCs validadas
--   abaixo, SECURITY DEFINER de uma role restrita sem login e
--   sem BYPASSRLS (mesmo padrão da 4B), EXECUTE só para
--   authenticated, zero para PUBLIC, anon e service_role.
-- * A RPC de gravação confere dono, viagem do abastecimento,
--   opt-in e idempotência (uma linha por abastecimento, sem
--   sobrescrever nem ressuscitar metadado apagado) e revalida
--   formato, faixas e elegibilidade do GPS no banco.
-- * Precisão travada no banco: latitude numeric(8,4) e longitude
--   numeric(9,4), 4 casas decimais (~11 m), que separam postos
--   em sentidos opostos da rodovia sem guardar a coordenada
--   bruta. Precisão do aparelho só como faixa; rumo só como
--   setor de 16 faixas, e só com deslocamento válido.
-- * Nada daqui volta no contexto enviado ao modelo.
--
-- Idempotente: IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF
-- EXISTS. Aplicar a migration antes de publicar a função bino nova,
-- em transação única.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS station_mapping_enabled boolean
    NOT NULL DEFAULT false;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS station_locations_deleted_at timestamptz;

COMMENT ON COLUMN public.profiles.station_mapping_enabled IS
  'Opt-in do motorista para mapear postos (CNPJ/GPS) de forma anonima. Desligado por padrao.';
COMMENT ON COLUMN public.profiles.station_locations_deleted_at IS
  'Marca do ultimo apagar localizacao: captura anterior nao ressuscita em gravacao assincrona.';

CREATE TABLE IF NOT EXISTS public.fueling_station_identity (
  fueling_id uuid PRIMARY KEY
    REFERENCES public.fuelings (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  station_cnpj text
    CHECK (station_cnpj IS NULL OR station_cnpj ~ '^[0-9]{14}$'),
  cnpj_source text
    CHECK (
      cnpj_source IS NULL
      OR cnpj_source IN ('nfce_qr', 'receipt_image', 'manual')
    ),
  receipt_issued_at timestamptz,
  fuel_type text
    CHECK (
      fuel_type IS NULL
      OR fuel_type IN (
        'diesel_s10', 'diesel_s500', 'diesel', 'gasolina',
        'etanol', 'gnv', 'arla32'
      )
    ),
  latitude numeric(8, 4)
    CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude numeric(9, 4)
    CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  heading_sector smallint
    CHECK (heading_sector IS NULL OR heading_sector BETWEEN 0 AND 15),
  accuracy_bucket text
    CHECK (
      accuracy_bucket IS NULL
      OR accuracy_bucket IN ('le_10', '11_25', '26_50')
    ),
  captured_at timestamptz,
  location_eligibility text NOT NULL DEFAULT 'ineligible'
    CHECK (
      location_eligibility IN (
        'receipt_window', 'explicit_now', 'ineligible'
      )
    ),
  share_for_station_base boolean NOT NULL DEFAULT true,
  consent_version text NOT NULL DEFAULT '2026-12-25-v1',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- CNPJ e origem andam juntos.
  CHECK ((station_cnpj IS NULL) = (cnpj_source IS NULL)),
  -- Coordenada pela metade nunca existe: ou o par inteiro, ou nada.
  CHECK ((latitude IS NULL) = (longitude IS NULL)),
  -- GPS só existe inteiro e elegível; sem GPS, nada de rumo,
  -- faixa de precisão ou captura soltos.
  CHECK (
    (
      latitude IS NOT NULL
      AND captured_at IS NOT NULL
      AND accuracy_bucket IS NOT NULL
      AND location_eligibility IN ('receipt_window', 'explicit_now')
    )
    OR (
      latitude IS NULL
      AND heading_sector IS NULL
      AND accuracy_bucket IS NULL
      AND captured_at IS NULL
      AND location_eligibility = 'ineligible'
    )
  )
  -- Linha sem CNPJ e sem GPS é a lápide do apagar localização:
  -- ela impede a confirmação repetida de ressuscitar o metadado.
);

CREATE INDEX IF NOT EXISTS fueling_station_identity_user_idx
  ON public.fueling_station_identity (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS fueling_station_identity_cnpj_idx
  ON public.fueling_station_identity (station_cnpj)
  WHERE station_cnpj IS NOT NULL AND share_for_station_base;

ALTER TABLE public.fueling_station_identity ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.fueling_station_identity
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.fueling_station_identity TO authenticated;

DROP POLICY IF EXISTS "fueling_station_identity_select_own"
  ON public.fueling_station_identity;
CREATE POLICY "fueling_station_identity_select_own"
  ON public.fueling_station_identity FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

-- Role restrita das RPCs: sem login, sem BYPASSRLS, só as colunas
-- e policies que as funções abaixo precisam, sempre amarradas ao
-- uid do JWT pelo helper private.current_auth_uid() da 4B.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = 'st_station_writer'
  ) THEN
    CREATE ROLE st_station_writer NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public, private TO st_station_writer;
GRANT EXECUTE ON FUNCTION private.current_auth_uid()
  TO st_station_writer;

GRANT SELECT, INSERT, UPDATE ON TABLE public.fueling_station_identity
  TO st_station_writer;
GRANT SELECT (id, user_id, trip_id, date)
  ON TABLE public.fuelings TO st_station_writer;
GRANT SELECT (
  user_id, station_mapping_enabled, station_locations_deleted_at
) ON TABLE public.profiles TO st_station_writer;
GRANT UPDATE (station_mapping_enabled, station_locations_deleted_at)
  ON TABLE public.profiles TO st_station_writer;

-- As policies antigas de profiles e fuelings valem para PUBLIC e
-- chamam auth.uid(): a role restrita não tem acesso ao schema
-- auth e quebraria nelas. Restringe a authenticated, como a 4B
-- fez com as policies de leitura, sem mudar o predicado.
DO $$
DECLARE
  v_policy record;
BEGIN
  FOR v_policy IN
    SELECT policyname, tablename
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('profiles', 'fuelings')
      AND roles @> ARRAY['public']::name[]
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER POLICY %I ON public.%I TO authenticated',
      v_policy.policyname, v_policy.tablename
    );
  END LOOP;
END
$$;

DROP POLICY IF EXISTS "station_writer_select_identity"
  ON public.fueling_station_identity;
CREATE POLICY "station_writer_select_identity"
  ON public.fueling_station_identity FOR SELECT TO st_station_writer
  USING (private.current_auth_uid() = user_id);
DROP POLICY IF EXISTS "station_writer_insert_identity"
  ON public.fueling_station_identity;
CREATE POLICY "station_writer_insert_identity"
  ON public.fueling_station_identity FOR INSERT TO st_station_writer
  WITH CHECK (private.current_auth_uid() = user_id);
DROP POLICY IF EXISTS "station_writer_update_identity"
  ON public.fueling_station_identity;
CREATE POLICY "station_writer_update_identity"
  ON public.fueling_station_identity FOR UPDATE TO st_station_writer
  USING (private.current_auth_uid() = user_id)
  WITH CHECK (private.current_auth_uid() = user_id);

DROP POLICY IF EXISTS "station_writer_select_fuelings"
  ON public.fuelings;
CREATE POLICY "station_writer_select_fuelings"
  ON public.fuelings FOR SELECT TO st_station_writer
  USING (private.current_auth_uid() = user_id);

DROP POLICY IF EXISTS "station_writer_select_profiles"
  ON public.profiles;
CREATE POLICY "station_writer_select_profiles"
  ON public.profiles FOR SELECT TO st_station_writer
  USING (private.current_auth_uid() = user_id);
DROP POLICY IF EXISTS "station_writer_update_profiles"
  ON public.profiles;
CREATE POLICY "station_writer_update_profiles"
  ON public.profiles FOR UPDATE TO st_station_writer
  USING (private.current_auth_uid() = user_id)
  WITH CHECK (private.current_auth_uid() = user_id);

-- Gravação validada do metadado, chamada pela função bino com o
-- JWT do motorista depois da confirmação. Confere opt-in, dono e
-- viagem do abastecimento, revalida o GPS (lançamento de hoje em
-- America/Sao_Paulo, captura dentro da validade da proposta e
-- janela do comprovante quando a elegibilidade é essa) e insere
-- uma vez só: repetição devolve already_recorded sem tocar na
-- linha, então metadado apagado nunca ressuscita numa
-- confirmação repetida. Qualquer recusa é outcome, nunca erro
-- que derrube o lançamento já gravado.
-- Dígitos verificadores do CNPJ reaplicados no limite do banco:
-- a RPC é executável por authenticated e não confia só no
-- TypeScript do fluxo normal.
CREATE OR REPLACE FUNCTION public.bino_cnpj_check_digits_ok(p_cnpj text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog
AS $$
DECLARE
  v_first integer;
  v_second integer;
BEGIN
  IF p_cnpj IS NULL OR p_cnpj !~ '^[0-9]{14}$' THEN
    RETURN false;
  END IF;
  SELECT CASE WHEN rest < 2 THEN 0 ELSE 11 - rest END INTO v_first
  FROM (
    SELECT pg_catalog.sum(
      pg_catalog.substr(p_cnpj, i, 1)::integer
      * (ARRAY[5,4,3,2,9,8,7,6,5,4,3,2])[i]
    ) % 11 AS rest
    FROM pg_catalog.generate_series(1, 12) AS i
  ) AS first_digit;
  IF v_first <> pg_catalog.substr(p_cnpj, 13, 1)::integer THEN
    RETURN false;
  END IF;
  SELECT CASE WHEN rest < 2 THEN 0 ELSE 11 - rest END INTO v_second
  FROM (
    SELECT pg_catalog.sum(
      pg_catalog.substr(p_cnpj, i, 1)::integer
      * (ARRAY[6,5,4,3,2,9,8,7,6,5,4,3,2])[i]
    ) % 11 AS rest
    FROM pg_catalog.generate_series(1, 13) AS i
  ) AS second_digit;
  RETURN v_second = pg_catalog.substr(p_cnpj, 14, 1)::integer;
END;
$$;

REVOKE ALL ON FUNCTION public.bino_cnpj_check_digits_ok(text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bino_cnpj_check_digits_ok(text)
  TO st_station_writer;

CREATE OR REPLACE FUNCTION public.bino_record_station_identity(
  p_fueling_id uuid,
  p_identity jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_uid uuid := private.current_auth_uid();
  v_enabled boolean;
  v_locations_deleted_at timestamptz;
  v_fueling record;
  v_cnpj text := p_identity ->> 'station_cnpj';
  v_source text := p_identity ->> 'cnpj_source';
  v_receipt timestamptz;
  v_fuel text := p_identity ->> 'fuel_type';
  v_lat numeric;
  v_lon numeric;
  v_heading smallint;
  v_bucket text := p_identity ->> 'accuracy_bucket';
  v_captured timestamptz;
  v_eligibility text := COALESCE(p_identity ->> 'location_eligibility', 'ineligible');
  v_today text := pg_catalog.to_char(
    pg_catalog.now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD'
  );
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  IF p_fueling_id IS NULL OR p_identity IS NULL
     OR pg_catalog.jsonb_typeof(p_identity) <> 'object' THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'invalid');
  END IF;

  -- Cast protegido: valor malformado vira ausência em silêncio,
  -- nunca erro de cast vazando pelo PostgREST.
  BEGIN
    v_receipt := NULLIF(p_identity ->> 'receipt_issued_at', '')::timestamptz;
  EXCEPTION WHEN OTHERS THEN v_receipt := NULL;
  END;
  BEGIN
    v_lat := NULLIF(p_identity ->> 'latitude', '')::numeric;
    v_lon := NULLIF(p_identity ->> 'longitude', '')::numeric;
    v_heading := NULLIF(p_identity ->> 'heading_sector', '')::smallint;
    v_captured := NULLIF(p_identity ->> 'captured_at', '')::timestamptz;
  EXCEPTION WHEN OTHERS THEN
    v_lat := NULL; v_lon := NULL; v_heading := NULL; v_captured := NULL;
  END;

  SELECT pr.station_mapping_enabled, pr.station_locations_deleted_at
    INTO v_enabled, v_locations_deleted_at
  FROM public.profiles AS pr
  WHERE pr.user_id = v_uid
  FOR UPDATE;
  IF v_enabled IS DISTINCT FROM true THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'opt_in_off');
  END IF;

  SELECT f.id, f.trip_id, f.date INTO v_fueling
  FROM public.fuelings AS f
  WHERE f.id = p_fueling_id AND f.user_id = v_uid;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'fueling_not_found');
  END IF;

  -- CNPJ inválido ou origem desconhecida cai em silêncio; o GPS
  -- elegível ainda pode gravar sozinho, e vice-versa.
  IF v_cnpj IS NULL THEN
    v_source := NULL;
  ELSIF v_cnpj !~ '^[0-9]{14}$'
    OR v_cnpj ~ '^([0-9])\1{13}$'
    OR v_source NOT IN ('nfce_qr', 'receipt_image', 'manual')
    OR NOT public.bino_cnpj_check_digits_ok(v_cnpj)
  THEN
    v_cnpj := NULL;
    v_source := NULL;
  END IF;
  IF v_fuel IS NOT NULL AND v_fuel NOT IN (
    'diesel_s10', 'diesel_s500', 'diesel', 'gasolina',
    'etanol', 'gnv', 'arla32'
  ) THEN
    v_fuel := NULL;
  END IF;

  -- GPS revalidado no banco, fail-closed: lançamento de hoje,
  -- captura recente dentro da validade da proposta, faixa de
  -- precisão conhecida e, na janela do comprovante, emissão a
  -- até 30 minutos da captura. Qualquer dúvida apaga o GPS e
  -- mantém só o CNPJ válido, se houver.
  IF v_lat IS NULL OR v_lon IS NULL
     OR v_lat NOT BETWEEN -90 AND 90
     OR v_lon NOT BETWEEN -180 AND 180
     OR (v_lat = 0 AND v_lon = 0)
     OR v_bucket NOT IN ('le_10', '11_25', '26_50')
     OR v_captured IS NULL
     OR v_fueling.date::text IS DISTINCT FROM v_today
     OR v_captured < pg_catalog.now() - pg_catalog.make_interval(mins => 30)
     OR v_captured > pg_catalog.now() + pg_catalog.make_interval(mins => 1)
     OR (
       v_locations_deleted_at IS NOT NULL
       AND v_captured <= v_locations_deleted_at
         + pg_catalog.make_interval(mins => 1)
     )
     OR v_eligibility NOT IN ('receipt_window', 'explicit_now')
     OR (
       v_eligibility = 'receipt_window'
       AND (
         v_receipt IS NULL
         OR pg_catalog.abs(
           pg_catalog.extract(epoch FROM (v_captured - v_receipt))
         ) > 1800
       )
     )
  THEN
    v_lat := NULL;
    v_lon := NULL;
    v_heading := NULL;
    v_bucket := NULL;
    v_captured := NULL;
    v_eligibility := 'ineligible';
  END IF;
  IF v_heading IS NOT NULL AND v_heading NOT BETWEEN 0 AND 15 THEN
    v_heading := NULL;
  END IF;

  IF v_cnpj IS NULL AND v_lat IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'nothing_to_record');
  END IF;

  INSERT INTO public.fueling_station_identity (
    fueling_id, user_id, station_cnpj, cnpj_source,
    receipt_issued_at, fuel_type, latitude, longitude,
    heading_sector, accuracy_bucket, captured_at,
    location_eligibility, share_for_station_base, consent_version
  ) VALUES (
    p_fueling_id, v_uid, v_cnpj, v_source,
    v_receipt, v_fuel, v_lat, v_lon,
    v_heading, v_bucket, v_captured,
    v_eligibility, true, '2026-12-25-v1'
  )
  ON CONFLICT (fueling_id) DO NOTHING;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'already_recorded');
  END IF;
  RETURN pg_catalog.jsonb_build_object(
    'outcome', 'recorded',
    'has_cnpj', v_cnpj IS NOT NULL,
    'has_location', v_lat IS NOT NULL
  );
END;
$$;

-- Apagar a localização já guardada, sem tocar nos abastecimentos:
-- coordenada, rumo, faixa e captura saem de todas as linhas do
-- motorista e o compartilhamento delas é revogado junto. A linha
-- fica como registro de que aquele abastecimento não deve
-- ressuscitar metadado numa confirmação repetida.
CREATE OR REPLACE FUNCTION private.strip_station_identity_payload(p_value jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog
AS $$
DECLARE
  v_result jsonb;
  v_key text;
  v_item jsonb;
BEGIN
  IF pg_catalog.jsonb_typeof(p_value) = 'object' THEN
    v_result := '{}'::jsonb;
    FOR v_key, v_item IN SELECT * FROM pg_catalog.jsonb_each(p_value) LOOP
      IF v_key NOT IN (
        'stationCnpj', 'cnpjSource', 'receiptIssuedAt', 'fuelType',
        'explicitNow', 'stationLocation'
      ) THEN
        v_result := v_result || pg_catalog.jsonb_build_object(
          v_key, private.strip_station_identity_payload(v_item)
        );
      END IF;
    END LOOP;
    RETURN v_result;
  ELSIF pg_catalog.jsonb_typeof(p_value) = 'array' THEN
    SELECT COALESCE(
      pg_catalog.jsonb_agg(private.strip_station_identity_payload(item)),
      '[]'::jsonb
    ) INTO v_result
    FROM pg_catalog.jsonb_array_elements(p_value) AS item;
    RETURN v_result;
  END IF;
  RETURN p_value;
END;
$$;

REVOKE ALL ON FUNCTION private.strip_station_identity_payload(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.strip_station_identity_payload(jsonb)
  TO st_station_writer;
GRANT SELECT, UPDATE ON TABLE public.bino_pending_actions
  TO st_station_writer;
DROP POLICY IF EXISTS "station_writer_update_pending_actions"
  ON public.bino_pending_actions;
CREATE POLICY "station_writer_update_pending_actions"
  ON public.bino_pending_actions FOR UPDATE TO st_station_writer
  USING (private.current_auth_uid() = user_id)
  WITH CHECK (private.current_auth_uid() = user_id);
DROP POLICY IF EXISTS "station_writer_select_pending_actions"
  ON public.bino_pending_actions;
CREATE POLICY "station_writer_select_pending_actions"
  ON public.bino_pending_actions FOR SELECT TO st_station_writer
  USING (private.current_auth_uid() = user_id);

CREATE OR REPLACE FUNCTION public.bino_delete_station_locations()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_uid uuid := private.current_auth_uid();
  v_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  -- Mesma trava do perfil usada pela gravação assíncrona: apagar
  -- grava a marca antes de limpar, e captura anterior à marca
  -- nunca ressuscita quando o waitUntil terminar depois.
  PERFORM 1 FROM public.profiles WHERE user_id = v_uid FOR UPDATE;
  UPDATE public.profiles
  SET station_locations_deleted_at = pg_catalog.now()
  WHERE user_id = v_uid;
  UPDATE public.fueling_station_identity
  SET latitude = NULL,
      longitude = NULL,
      heading_sector = NULL,
      accuracy_bucket = NULL,
      captured_at = NULL,
      location_eligibility = 'ineligible',
      share_for_station_base = false,
      updated_at = pg_catalog.now()
  WHERE user_id = v_uid AND latitude IS NOT NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN pg_catalog.jsonb_build_object(
    'outcome', 'deleted', 'locations_deleted', v_count
  );
END;
$$;

-- Revogar o compartilhamento: desliga o opt-in (interrompe o
-- futuro) e exclui tudo que já foi guardado da base de postos
-- (passado fora da agregação), sem apagar abastecimento nenhum.
CREATE OR REPLACE FUNCTION public.bino_revoke_station_sharing()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_uid uuid := private.current_auth_uid();
  v_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  -- Trava a linha do perfil antes de desligar: gravação que já
  -- leu o opt-in ligado espera aqui e enxerga o desligado ao
  -- reler, sem inserir linha compartilhada depois da revogação.
  PERFORM 1 FROM public.profiles WHERE user_id = v_uid FOR UPDATE;
  UPDATE public.profiles
  SET station_mapping_enabled = false
  WHERE user_id = v_uid;
  UPDATE public.bino_pending_actions AS action
  SET payload = private.strip_station_identity_payload(action.payload),
      updated_at = pg_catalog.now()
  WHERE action.user_id = v_uid
    AND action.status = 'pending';
  UPDATE public.fueling_station_identity
  SET share_for_station_base = false,
      updated_at = pg_catalog.now()
  WHERE user_id = v_uid AND share_for_station_base;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN pg_catalog.jsonb_build_object(
    'outcome', 'revoked', 'rows_unshared', v_count
  );
END;
$$;

-- Transferência controlada do ownership para a role restrita,
-- igual à 4B: as funções rodam como ela e só authenticated
-- executa. PUBLIC, anon e service_role ficam sem EXECUTE.
GRANT CREATE ON SCHEMA public TO st_station_writer;
GRANT st_station_writer TO CURRENT_USER WITH SET TRUE;
ALTER FUNCTION public.bino_record_station_identity(uuid, jsonb)
  OWNER TO st_station_writer;
ALTER FUNCTION public.bino_delete_station_locations()
  OWNER TO st_station_writer;
ALTER FUNCTION public.bino_revoke_station_sharing()
  OWNER TO st_station_writer;

SET ROLE st_station_writer;
REVOKE ALL ON FUNCTION public.bino_record_station_identity(uuid, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bino_record_station_identity(uuid, jsonb)
  TO authenticated;
REVOKE ALL ON FUNCTION public.bino_delete_station_locations()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bino_delete_station_locations()
  TO authenticated;
REVOKE ALL ON FUNCTION public.bino_revoke_station_sharing()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bino_revoke_station_sharing()
  TO authenticated;
RESET ROLE;

REVOKE CREATE ON SCHEMA public FROM st_station_writer;
REVOKE st_station_writer FROM CURRENT_USER;

COMMENT ON TABLE public.fueling_station_identity IS
  'Identidade do posto por abastecimento (CNPJ/GPS), so com opt-in. Leitura so do dono; escrita so pelas RPCs validadas. Nunca enviado ao modelo.';

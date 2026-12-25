-- CNPJ + GPS dos abastecimentos (PR dedicada pós-4B).
--
-- Metadado do posto gravado só junto de abastecimento confirmado e
-- só com o opt-in do motorista ligado (station_mapping_enabled,
-- desligado por padrão). A base futura de postos usa isso de forma
-- agregada e anonimizada; aqui o dado continua isolado por usuário
-- pelas policies existentes de fuelings/profiles (auth.uid()).
--
-- Precisão travada no banco: numeric com 4 casas decimais (~11 m)
-- separa postos em sentidos opostos da rodovia sem guardar a
-- coordenada bruta do aparelho. Latitude e longitude só existem
-- juntas; CNPJ só com 14 dígitos (verificadores validados no código
-- antes de gravar). Nada daqui volta no contexto enviado ao modelo.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS station_mapping_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE public.fuelings
  ADD COLUMN IF NOT EXISTS station_cnpj text
    CHECK (station_cnpj IS NULL OR station_cnpj ~ '^[0-9]{14}$'),
  ADD COLUMN IF NOT EXISTS station_latitude numeric(6, 4)
    CHECK (station_latitude IS NULL OR station_latitude BETWEEN -90 AND 90),
  ADD COLUMN IF NOT EXISTS station_longitude numeric(7, 4)
    CHECK (station_longitude IS NULL OR station_longitude BETWEEN -180 AND 180),
  ADD COLUMN IF NOT EXISTS station_heading smallint
    CHECK (station_heading IS NULL OR station_heading BETWEEN 0 AND 359),
  ADD COLUMN IF NOT EXISTS station_location_captured_at timestamptz;

-- Coordenada pela metade nunca existe: ou o par inteiro, ou nada.
ALTER TABLE public.fuelings
  DROP CONSTRAINT IF EXISTS fuelings_station_location_pair_check;
ALTER TABLE public.fuelings
  ADD CONSTRAINT fuelings_station_location_pair_check
    CHECK ((station_latitude IS NULL) = (station_longitude IS NULL));

COMMENT ON COLUMN public.profiles.station_mapping_enabled IS
  'Opt-in do motorista para mapear postos (CNPJ/GPS) de forma anonima. Desligado por padrao.';
COMMENT ON COLUMN public.fuelings.station_cnpj IS
  'CNPJ do posto lido do comprovante, 14 digitos validados. Nunca enviado ao modelo.';
COMMENT ON COLUMN public.fuelings.station_latitude IS
  'Latitude do posto arredondada para 4 casas (~11 m), capturada na confirmacao de lancamento do dia.';
COMMENT ON COLUMN public.fuelings.station_longitude IS
  'Longitude do posto arredondada para 4 casas (~11 m), capturada na confirmacao de lancamento do dia.';

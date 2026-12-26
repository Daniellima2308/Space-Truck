// Identidade do posto (CNPJ + GPS) — metadado do abastecimento.
//
// Regras travadas no plano aprovado (Gemini, 2026-12-25, Passo 3):
// - O dado mora em tabela auxiliar 1:1 (fueling_station_identity),
//   nunca em colunas de fuelings. Escrita só pela RPC validada.
// - Captura congelada no início do fluxo: a coordenada viaja na
//   proposta pendente e o servidor revalida tudo na confirmação.
//   Capturar no toque de confirmar gravaria onde o motorista está
//   ao confirmar, que pode não ser o posto.
// - Retroativo fail-closed: GPS só com opt-in, lançamento de hoje
//   (America/Sao_Paulo), captura recente dentro da validade da
//   proposta (30 min) E (comprovante emitido a até 30 min da
//   captura, normalizando o fuso do comprovante) OU o motorista
//   disse explicitamente que abasteceu agora ou aqui. Dúvida ou
//   ausência é GPS nulo em silêncio, sem pergunta e sem EXIF.
//   Abastecimento de manhã confirmado à noite nunca pega o GPS
//   da noite. CNPJ válido pode gravar sem GPS, com opt-in.
// - Precisão: coordenada arredondada para 4 casas (~11 m) separa
//   postos em sentidos opostos da rodovia. Precisão pior que
//   50 m descarta; o banco guarda só a faixa, nunca o valor bruto.
// - Rumo só como setor de 16 faixas e só com deslocamento válido:
//   parado, o rumo do aparelho é ruído e vira null.
// - CNPJ só com dígitos verificadores válidos; QR ou chave NFC-e
//   é determinístico quando existe, senão a imagem do comprovante,
//   senão o que o motorista digitou. Inválido vira null e nunca
//   trava o lançamento. A chave completa nunca é guardada.
// - Nada daqui volta no contexto do modelo, no histórico, nos
//   logs nem na intenção devolvida. Só a imagem vai à visão,
//   como já ia.

export type StationCnpjSource = "nfce_qr" | "receipt_image" | "manual";

export type StationAccuracyBucket = "le_10" | "11_25" | "26_50";

export type StationLocationEligibility =
  | "receipt_window"
  | "explicit_now"
  | "ineligible";

export const STATION_FUEL_TYPES = [
  "diesel_s10",
  "diesel_s500",
  "diesel",
  "gasolina",
  "etanol",
  "gnv",
  "arla32",
] as const;

export type StationFuelType = (typeof STATION_FUEL_TYPES)[number];

export function cleanStationFuelType(
  value: unknown,
): StationFuelType | null {
  return typeof value === "string" &&
      (STATION_FUEL_TYPES as readonly string[]).includes(value)
    ? value as StationFuelType
    : null;
}

/** Validade da proposta pendente: a captura precisa caber nela. */
export const STATION_PROPOSAL_VALIDITY_MS = 30 * 60 * 1000;
/** Janela entre a emissão do comprovante e a captura do GPS. */
export const STATION_RECEIPT_WINDOW_MS = 30 * 60 * 1000;
/** Precisão pior que isso não separa lado de rodovia: descarta. */
export const STATION_LOCATION_MAX_ACCURACY_M = 50;
/** Abaixo disso o aparelho está parado e o rumo é ruído. */
export const STATION_HEADING_MIN_SPEED_MPS = 2.0;

const CNPJ_WEIGHTS_FIRST = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const CNPJ_WEIGHTS_SECOND = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

function cnpjCheckDigit(digits: string, weights: number[]): number {
  const sum = weights.reduce(
    (total, weight, index) => total + Number(digits[index]) * weight,
    0,
  );
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

/**
 * CNPJ válido (14 dígitos + verificadores) ou null. Aceita com ou
 * sem pontuação; devolve só os dígitos. Sequência repetida
 * (000...0, 111...1) nunca é CNPJ de verdade.
 */
export function cleanStationCnpj(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // Só dígitos e a pontuação do CNPJ: texto solto em volta de uma
  // leitura incerta do modelo descarta, não vira CNPJ guardado.
  if (!/^[\d.\-/ ]+$/.test(value.trim())) return null;
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 14) return null;
  if (/^(\d)\1{13}$/.test(digits)) return null;
  if (cnpjCheckDigit(digits, CNPJ_WEIGHTS_FIRST) !== Number(digits[12])) {
    return null;
  }
  if (cnpjCheckDigit(digits, CNPJ_WEIGHTS_SECOND) !== Number(digits[13])) {
    return null;
  }
  return digits;
}

export interface NfceIdentity {
  stationCnpj: string;
  cnpjSource: "nfce_qr";
}

/**
 * CNPJ determinístico da chave de acesso NFC-e (44 dígitos), venha
 * ela solta, formatada em blocos ou dentro da URL do QR Code
 * (parâmetro p=). A chave carrega o CNPJ do emitente nas posições
 * 7 a 20 e tem dígito verificador próprio (módulo 11): chave com
 * verificador errado ou CNPJ inválido devolve null. A chave
 * completa nunca sai daqui nem é guardada em lugar nenhum.
 */
export function parseNfceIdentity(text: unknown): NfceIdentity | null {
  if (typeof text !== "string") return null;
  const candidates = new Set<string>();
  for (const match of text.matchAll(/\d{44}/g)) candidates.add(match[0]);
  const grouped = text.replace(/(?<=\d) (?=\d)/g, "");
  for (const match of grouped.matchAll(/\d{44}/g)) candidates.add(match[0]);
  for (const key of candidates) {
    const model = key.slice(20, 22);
    if (model !== "65" && model !== "55") continue;
    let sum = 0;
    let weight = 2;
    for (let index = 42; index >= 0; index -= 1) {
      sum += Number(key[index]) * weight;
      weight = weight === 9 ? 2 : weight + 1;
    }
    const rest = sum % 11;
    const checkDigit = rest === 0 || rest === 1 ? 0 : 11 - rest;
    if (checkDigit !== Number(key[43])) continue;
    const stationCnpj = cleanStationCnpj(key.slice(6, 20));
    if (stationCnpj) return { stationCnpj, cnpjSource: "nfce_qr" };
  }
  return null;
}

/**
 * CNPJ que o motorista digitou ou colou na conversa, com ou sem
 * pontuação. Só aceita candidato com verificadores válidos; o
 * texto em si é mascarado antes de ir ao modelo e ao histórico.
 */
export function extractManualStationCnpj(
  text: unknown,
): { stationCnpj: string; cnpjSource: "manual" } | null {
  if (typeof text !== "string") return null;
  const formatted = text.match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g) ?? [];
  const bare = text.match(/(?<!\d)\d{14}(?!\d)/g) ?? [];
  for (const candidate of [...formatted, ...bare]) {
    const stationCnpj = cleanStationCnpj(candidate);
    if (stationCnpj) return { stationCnpj, cnpjSource: "manual" };
  }
  return null;
}

/**
 * O motorista disse explicitamente que acabou de abastecer ou que
 * abasteceu agora ou aqui. Frase vaga ("abasteci hoje",
 * "abasteci no posto") não conta: sem essa certeza, o GPS cai em
 * silêncio. Os vetos vêm primeiro e vencem qualquer positivo no
 * mesmo turno, para linguagem natural nunca afrouxar o
 * retroativo.
 */
function normalizeStationText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * Veto absoluto à localização: retroativo, negação explícita ou
 * futuro/intenção no turno descartam a captura inteira, inclusive
 * a janela do comprovante. "Não foi agora" com foto de nota perto
 * da captura continua sendo GPS nulo.
 */
export function hasStationLocationVeto(text: unknown): boolean {
  if (typeof text !== "string") return false;
  const normalized = normalizeStationText(text);
  // Veto retroativo absoluto: passado misturado com "agora" ou
  // "aqui" no mesmo turno nunca libera, mesmo que outra parte da
  // frase pareça recém-concluída.
  if (
    /\b(ontem|anteontem|semana passada|mes passado|ano passado|mais cedo|hoje cedo|de manha|pela manha|a tarde|pela tarde|a noite passada)\b/
      .test(normalized) ||
    /\b(faz|ha)\s+\d+\s*(h|hora|horas|dia|dias)\b/.test(normalized) ||
    /\bdia\s+\d{1,2}\b/.test(normalized) ||
    /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/.test(normalized)
  ) {
    return true;
  }
  // Negação explícita nunca libera: "não abasteci agora", "não
  // foi agora" e "não tô mais no posto" são o contrário de
  // abastecer aqui.
  if (
    /\b(nao|nunca|nem)\b[^.!?\n]{0,32}\b(abasteci|abastecendo|abastecer|foi|estou|to|botei|coloquei|pus|enchi|completei)\b/
      .test(normalized) ||
    /\b(nao|nunca|nem)\b[^.!?\n]{0,24}\b(mais\s+)?(no|nesse|neste|aqui no)\s+posto\b/
      .test(normalized)
  ) {
    return true;
  }
  // Futuro ou intenção também não é abastecimento concluído na
  // bomba: "vou abastecer agora" e "tô indo abastecer aqui"
  // gravam GPS nulo.
  if (
    /\b(vou|indo|pretendo|quero|preciso|planejo|pensando em)\b[^.!?\n]{0,24}\b(abastecer|encher o tanque|completar o tanque|botar (diesel|gasolina|etanol|arla)|colocar (diesel|gasolina|etanol|arla)|por (diesel|gasolina|etanol|arla))\b/
      .test(normalized) ||
    /\ba caminho (do|de um|pro|para o) posto\b/.test(normalized)
  ) {
    return true;
  }
  return false;
}

export function hasExplicitFuelingNow(text: unknown): boolean {
  if (typeof text !== "string" || hasStationLocationVeto(text)) return false;
  const normalized = normalizeStationText(text);
  return /\bacabei de (abastecer|encher o tanque|completar o tanque|botar (diesel|gasolina|etanol|arla)|colocar (diesel|gasolina|etanol|arla)|por (diesel|gasolina|etanol|arla))\b/
      .test(normalized) ||
    /\b(abasteci|abastecendo|completei o tanque|enchi o tanque|botei (diesel|gasolina|etanol|arla)|coloquei (diesel|gasolina|etanol|arla)|pus (diesel|gasolina|etanol|arla))\b[^.!?\n]{0,40}\b(agora|aqui|nesse posto|neste posto|agorinha)\b/
      .test(normalized) ||
    /\b(agora|aqui)\b[^.!?\n]{0,30}\b(abasteci|abastecendo)\b/.test(
      normalized,
    ) ||
    /\bto (no|aqui no|nesse|neste) posto\b/.test(normalized) ||
    /\bestou (no|aqui no|nesse|neste) posto\b/.test(normalized);
}

/**
 * Instante de emissão do comprovante, normalizado. Aceita ISO com
 * fuso (o NFC-e imprime o horário local com o offset do estado,
 * UTC-3, UTC-4 ou UTC-5) e devolve o instante em UTC. Sem fuso
 * explícito não dá para saber se a hora é de Brasília ou do Acre:
 * devolve null e a janela do comprovante não libera GPS.
 */
export function cleanReceiptIssuedAt(
  value: unknown,
  now: Date = new Date(),
): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (
    !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?([+-]\d{2}:?\d{2}|Z)$/i
      .test(text)
  ) {
    return null;
  }
  const parsed = new Date(text.replace(" ", "T"));
  if (Number.isNaN(parsed.getTime())) return null;
  if (parsed.getTime() > now.getTime() + 10 * 60 * 1000) return null;
  return parsed.toISOString();
}

/** 4 casas decimais (~11 m): separa os dois lados da rodovia. */
export function roundStationCoordinate(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function stationAccuracyBucket(
  accuracyMeters: unknown,
): StationAccuracyBucket | null {
  if (
    typeof accuracyMeters !== "number" ||
    !Number.isFinite(accuracyMeters) ||
    accuracyMeters < 0 ||
    accuracyMeters > STATION_LOCATION_MAX_ACCURACY_M
  ) {
    return null;
  }
  if (accuracyMeters <= 10) return "le_10";
  if (accuracyMeters <= 25) return "11_25";
  return "26_50";
}

/**
 * Setor de rumo em 16 faixas (0 = norte, girando no sentido
 * horário), só com deslocamento válido. Parado ou sem velocidade
 * conhecida, devolve null: o rumo de aparelho parado é ruído.
 */
export function stationHeadingSector(
  heading: unknown,
  speedMps: unknown,
): number | null {
  if (
    typeof heading !== "number" || !Number.isFinite(heading) ||
    heading < 0 || heading >= 360 ||
    typeof speedMps !== "number" || !Number.isFinite(speedMps) ||
    speedMps < STATION_HEADING_MIN_SPEED_MPS
  ) {
    return null;
  }
  return Math.floor(((heading + 11.25) % 360) / 22.5);
}

export interface StationLocationCapture {
  latitude: number;
  longitude: number;
  heading: number | null;
  speedMps: number | null;
  accuracyMeters: number;
  capturedAt: string;
}

export interface StationLocation {
  latitude: number;
  longitude: number;
  headingSector: number | null;
  accuracyBucket: StationAccuracyBucket;
  capturedAt: string;
  eligibility: Exclude<StationLocationEligibility, "ineligible">;
}

export interface StationLocationOptions {
  launchDate: string;
  today: string;
  now?: Date;
  receiptIssuedAt?: string | null;
  explicitNow?: boolean;
  locationVeto?: boolean;
}

/**
 * Revalida a captura congelada na proposta. Qualquer dúvida
 * devolve null em silêncio e o abastecimento confirma do mesmo
 * jeito, só sem GPS: lançamento que não é de hoje, captura fora
 * da validade da proposta (30 min), precisão pior que 50 m ou
 * desconhecida, ou falta de elegibilidade (janela do comprovante
 * com instantes já normalizados, então meia-noite e fuso UTC-4/-5
 * não quebram a conta, ou o motorista disse que abasteceu agora).
 */
export function cleanStationLocation(
  input: Partial<StationLocationCapture> | null | undefined,
  options: StationLocationOptions,
): StationLocation | null {
  if (!input || typeof input !== "object") return null;
  if (options.locationVeto === true) return null;
  if (options.launchDate !== options.today) return null;
  const { latitude, longitude, heading, speedMps, accuracyMeters, capturedAt } =
    input;
  if (
    typeof latitude !== "number" || !Number.isFinite(latitude) ||
    latitude < -90 || latitude > 90 ||
    typeof longitude !== "number" || !Number.isFinite(longitude) ||
    longitude < -180 || longitude > 180 ||
    (latitude === 0 && longitude === 0)
  ) {
    return null;
  }
  const accuracyBucket = stationAccuracyBucket(accuracyMeters);
  if (!accuracyBucket) return null;
  const captured = typeof capturedAt === "string"
    ? new Date(capturedAt)
    : null;
  if (!captured || Number.isNaN(captured.getTime())) return null;
  const now = options.now ?? new Date();
  const ageMs = now.getTime() - captured.getTime();
  if (ageMs < -60_000 || ageMs > STATION_PROPOSAL_VALIDITY_MS) return null;

  let eligibility: StationLocation["eligibility"] | null = null;
  const issued = options.receiptIssuedAt
    ? new Date(options.receiptIssuedAt)
    : null;
  if (
    issued && !Number.isNaN(issued.getTime()) &&
    Math.abs(captured.getTime() - issued.getTime()) <=
      STATION_RECEIPT_WINDOW_MS
  ) {
    eligibility = "receipt_window";
  } else if (options.explicitNow === true) {
    eligibility = "explicit_now";
  }
  if (!eligibility) return null;

  return {
    latitude: roundStationCoordinate(latitude),
    longitude: roundStationCoordinate(longitude),
    headingSector: stationHeadingSector(heading, speedMps),
    accuracyBucket,
    capturedAt: captured.toISOString(),
    eligibility,
  };
}

/**
 * Forma da captura como ela viaja na proposta pendente: só os
 * campos conhecidos, já conferidos de faixa. A elegibilidade é
 * decidida de novo na confirmação, com o relógio do servidor.
 */
export function cleanStationCapture(
  input: unknown,
): StationLocationCapture | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return null;
  }
  const record = input as Record<string, unknown>;
  const { latitude, longitude, heading, speedMps, accuracyMeters, capturedAt } =
    record;
  if (
    typeof latitude !== "number" || !Number.isFinite(latitude) ||
    latitude < -90 || latitude > 90 ||
    typeof longitude !== "number" || !Number.isFinite(longitude) ||
    longitude < -180 || longitude > 180 ||
    (latitude === 0 && longitude === 0) ||
    !stationAccuracyBucket(accuracyMeters) ||
    typeof capturedAt !== "string" ||
    Number.isNaN(new Date(capturedAt).getTime())
  ) {
    return null;
  }
  // A proposta pendente guarda só o reduzido: precisão vira o
  // teto da faixa, rumo vira o centro do setor e velocidade vira
  // só "em movimento ou parado". Telemetria bruta não fica
  // guardada esperando confirmação.
  const bucket = stationAccuracyBucket(accuracyMeters);
  const sector = stationHeadingSector(heading, speedMps);
  return {
    latitude: roundStationCoordinate(latitude),
    longitude: roundStationCoordinate(longitude),
    heading: sector === null ? null : sector * 22.5,
    speedMps: sector === null ? 0 : STATION_HEADING_MIN_SPEED_MPS,
    accuracyMeters: bucket === "le_10" ? 10 : bucket === "11_25" ? 25 : 50,
    capturedAt: new Date(capturedAt).toISOString(),
  };
}

export interface StationIdentityProposalShape {
  kind: string;
  date: string;
  stationCnpj?: string;
  cnpjSource?: StationCnpjSource;
  receiptIssuedAt?: string;
  fuelType?: StationFuelType;
  explicitNow?: boolean;
  locationVeto?: boolean;
  stationLocation?: StationLocationCapture;
}

/**
 * Anexa a captura congelada do início do fluxo e a identidade
 * lida da conversa às propostas recém-montadas, antes de elas
 * virarem cartão pendente. GPS só vai para exatamente um
 * abastecimento elegível; lote com dois abastecimentos não
 * divide coordenada. Sem captura nova, a congelada na proposta
 * (correção de lote, preservado da abertura de viagem) fica se
 * ainda for elegível. Inelegível sai da proposta: dúvida é GPS
 * nulo em silêncio, sem pergunta.
 */
export function attachStationIdentityToProposals<
  T extends StationIdentityProposalShape,
>(
  proposals: T[],
  capture: StationLocationCapture | null,
  spoken: {
    stationCnpj?: string;
    cnpjSource?: StationCnpjSource;
    explicitNow?: boolean;
    locationVeto?: boolean;
  },
  today: string,
  now: Date = new Date(),
): T[] {
  const fuelings = proposals.filter((item) => item.kind === "abastecimento");
  return proposals.map((proposal) => {
    if (proposal.kind !== "abastecimento") return proposal;
    const next: T = { ...proposal };
    if (!next.stationCnpj && spoken.stationCnpj) {
      next.stationCnpj = spoken.stationCnpj;
      next.cnpjSource = spoken.cnpjSource ?? "manual";
    }
    if (spoken.locationVeto) {
      next.locationVeto = true;
      delete next.explicitNow;
    } else if (spoken.explicitNow) next.explicitNow = true;
    const candidate = next.stationLocation ?? capture ?? null;
    delete next.stationLocation;
    if (candidate && fuelings.length === 1) {
      const eligible = cleanStationLocation(candidate, {
        launchDate: next.date,
        today,
        now,
        receiptIssuedAt: next.receiptIssuedAt ?? null,
        explicitNow: next.explicitNow === true,
        locationVeto: next.locationVeto === true,
      });
      if (eligible) next.stationLocation = candidate;
    }
    return next;
  });
}

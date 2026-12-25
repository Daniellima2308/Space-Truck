// Identidade do posto (CNPJ + GPS) — metadado do abastecimento.
//
// Regras travadas no plano (Gemini, 2026-12-25):
// - Precisão de 4 casas decimais (~11 m): separa postos em sentidos
//   opostos da mesma rodovia duplicada (30–60 m de largura). Mais
//   precisão que isso não entra: o banco guarda só o arredondado.
// - Lançamento retroativo nunca captura GPS: se a data do lançamento
//   não é hoje (America/Sao_Paulo) ou a captura não é de agora, a
//   coordenada cai em silêncio — nunca grava a casa do motorista
//   achando que é o posto.
// - Falha de GPS nunca trava nem atrasa a confirmação: metadado
//   inválido ou ausente vira null, o abastecimento grava igual.
// - CNPJ só entra com dígitos verificadores válidos; leitura incerta
//   ou inválida vira null, nunca chute.
// - Nada daqui volta no contexto enviado ao modelo.

export interface StationLocation {
  latitude: number;
  longitude: number;
  /** Sentido de deslocamento (0–359), quando o aparelho informa. */
  heading: number | null;
  capturedAt: string;
}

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

/** 4 casas decimais (~11 m): separa os dois lados da rodovia. */
export function roundStationCoordinate(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export interface StationLocationInput {
  latitude?: unknown;
  longitude?: unknown;
  heading?: unknown;
  accuracyMeters?: unknown;
  capturedAt?: unknown;
}

/** Janela em que a captura ainda é "agora, no posto". */
export const STATION_LOCATION_MAX_AGE_MS = 30 * 60 * 1000;
/** Precisão pior que isso não separa lado de rodovia: descarta. */
export const STATION_LOCATION_MAX_ACCURACY_M = 100;

/**
 * Valida a localização capturada na confirmação. Qualquer problema
 * (fora de faixa, velha, imprecisa, lançamento de outro dia) devolve
 * null em silêncio: o abastecimento confirma do mesmo jeito.
 */
export function cleanStationLocation(
  input: StationLocationInput | null | undefined,
  options: { launchDate: string; today: string; now?: Date },
): StationLocation | null {
  if (!input || typeof input !== "object") return null;
  // Trava do retroativo: lançamento que não é de hoje nunca pega o
  // GPS de onde o motorista está agora (casa, pátio, outro posto).
  if (options.launchDate !== options.today) return null;
  const { latitude, longitude, heading, accuracyMeters, capturedAt } = input;
  if (
    typeof latitude !== "number" || !Number.isFinite(latitude) ||
    latitude < -90 || latitude > 90 ||
    typeof longitude !== "number" || !Number.isFinite(longitude) ||
    longitude < -180 || longitude > 180 ||
    (latitude === 0 && longitude === 0)
  ) {
    return null;
  }
  if (
    typeof accuracyMeters === "number" &&
    (!Number.isFinite(accuracyMeters) ||
      accuracyMeters > STATION_LOCATION_MAX_ACCURACY_M)
  ) {
    return null;
  }
  const captured = typeof capturedAt === "string"
    ? new Date(capturedAt)
    : null;
  if (!captured || Number.isNaN(captured.getTime())) return null;
  const now = options.now ?? new Date();
  const ageMs = now.getTime() - captured.getTime();
  // Captura velha ou do futuro (relógio torto) não é "no posto agora".
  if (ageMs < -60_000 || ageMs > STATION_LOCATION_MAX_AGE_MS) return null;
  return {
    latitude: roundStationCoordinate(latitude),
    longitude: roundStationCoordinate(longitude),
    heading: typeof heading === "number" && Number.isFinite(heading) &&
        heading >= 0 && heading < 360
      ? Math.round(heading) % 360
      : null,
    capturedAt: captured.toISOString(),
  };
}

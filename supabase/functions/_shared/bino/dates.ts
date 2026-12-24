// Datas do Bino sempre no calendário de America/Sao_Paulo.
// Timestamp de banco é instante UTC; data YYYY-MM-DD já é dia civil e
// nunca deve ser deslocada de novo.

export const BINO_TIME_ZONE = "America/Sao_Paulo";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function isDateKey(value: string | null | undefined): value is string {
  if (!value || !DATE_KEY.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function saoPauloDateKey(
  input: Date | string | null | undefined = new Date(),
): string | null {
  if (typeof input === "string" && isDateKey(input)) return input;
  const date = input instanceof Date ? input : input ? new Date(input) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BINO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

export function todaySaoPaulo(now: Date = new Date()): string {
  return saoPauloDateKey(now) ?? "1970-01-01";
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  if (!isDateKey(dateKey)) return dateKey;
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString().slice(0, 10);
}

export function formatDateKeyBR(dateKey: string | null | undefined): string {
  if (!isDateKey(dateKey)) return "";
  const [year, month, day] = dateKey.split("-");
  return `${day}/${month}/${year}`;
}

export function formatSaoPauloDayMonth(
  input: Date | string | null | undefined,
): string | null {
  const key = saoPauloDateKey(input);
  if (!key) return null;
  const [, month, day] = key.split("-");
  return `${day}/${month}`;
}

/** Instante UTC da meia-noite de São Paulo para filtros created_at. */
export function saoPauloDayStartIso(dateKey = todaySaoPaulo()): string {
  if (!isDateKey(dateKey)) return new Date(0).toISOString();
  const [year, month, day] = dateKey.split("-").map(Number);
  const utcMidnight = Date.UTC(year, month - 1, day);
  const offsetAt = (instant: number) => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: BINO_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(instant));
    const value = Object.fromEntries(
      parts.map((part) => [part.type, Number(part.value)]),
    );
    return Date.UTC(
      value.year,
      value.month - 1,
      value.day,
      value.hour,
      value.minute,
      value.second,
    ) - instant;
  };
  // Duas passadas: em virada histórica de horário de verão, o offset da
  // meia-noite UTC pode ser o anterior à transição.
  let candidate = utcMidnight - offsetAt(utcMidnight);
  candidate = utcMidnight - offsetAt(candidate);
  if (saoPauloDateKey(new Date(candidate)) !== dateKey) {
    candidate += 60 * 60 * 1000;
  }
  return new Date(candidate).toISOString();
}

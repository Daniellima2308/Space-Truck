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

// ---------------------------------------------------------------------------
// Data do lançamento: o código manda, o modelo só ajuda.
//
// Prova real do Passo 3 (2026-12-26): sem saber que dia era, o modelo
// inventou `date` de ontem e de amanhã num abastecimento de hoje e o
// GPS caiu fail-closed. A data nasce da fala do motorista (ou do
// comprovante), calculada aqui de forma determinística; a data que o
// modelo chutou só é aceita quando a fala traz marcador explícito que
// o código não sabe mapear sozinho (lote, "semana passada") e ela é
// coerente com esse marcador. Data futura em despesa/abastecimento
// realizado nunca entra em silêncio: devolve null e quem chama
// pergunta a data. Frete planejado preserva data futura explícita.
// ---------------------------------------------------------------------------

export type LaunchDateKind = "despesa" | "abastecimento" | "frete" | null;

export interface LaunchDateInput {
  kind: LaunchDateKind;
  /** Data que o modelo propôs (chute até prova em contrário). */
  modelDate?: string | null;
  /** Fala do motorista neste turno (ou a original, na reemissão). */
  messageText?: string | null;
  /** Emissão do comprovante com fuso: prevalece sobre fala e modelo. */
  receiptIssuedAt?: string | null;
  /** Hoje em America/Sao_Paulo (YYYY-MM-DD). */
  today: string;
  /** Lote: marcador da fala não mapeia item a item. */
  batch?: boolean;
}

function normalizeDateText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const WEEKDAY_INDEX: Record<string, number> = {
  domingo: 0,
  segunda: 1,
  terca: 2,
  quarta: 3,
  quinta: 4,
  sexta: 5,
  sabado: 6,
};

function weekdayOfDateKey(dateKey: string): number {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

const DATE_MARKER_PATTERN =
  /\b(hoje|agora|agorinha|aqui|ontem|anteontem|antes de ontem|amanha|depois de amanha|semana passada|mes passado|ano passado|semana que vem|mes que vem|mais cedo|hoje cedo|de manha|pela manha|a tarde|pela tarde|nesse posto|neste posto|segunda|terca|quarta|quinta|sexta|sabado|domingo)\b|\bdaqui a\s+\d+\s*(dia|dias|semana|semanas)\b|\b(faz|ha)\s+\d+\s*(dia|dias)\b|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2} de (janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b|\bdia \d{1,2}\b/;

/** A fala traz algum marcador de data que o código deva respeitar? */
export function hasLaunchDateMarker(text: string | null | undefined): boolean {
  if (!text) return false;
  return DATE_MARKER_PATTERN.test(normalizeDateText(text));
}

function explicitCalendarDate(
  normalized: string,
  today: string,
  kind: LaunchDateKind,
): string | null | undefined {
  const iso = normalized.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) {
    const key = `${iso[1]}-${iso[2]}-${iso[3]}`;
    return isDateKey(key) ? key : null;
  }
  const spoken = normalized.match(
    /\b(\d{1,2}) de (janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?: de (\d{4}))?\b/,
  );
  if (spoken) {
    const months = [
      "janeiro", "fevereiro", "marco", "abril", "maio", "junho",
      "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
    ];
    const month = months.indexOf(spoken[2]) + 1;
    let year = spoken[3] ? Number(spoken[3]) : Number(today.slice(0, 4));
    let key = `${year}-${String(month).padStart(2, "0")}-${
      String(Number(spoken[1])).padStart(2, "0")
    }`;
    if (!isDateKey(key)) return null;
    if (!spoken[3] && kind === "frete" && key < addDaysToDateKey(today, -180)) {
      year += 1;
      key = `${year}-${key.slice(5)}`;
    }
    return key;
  }
  const br = normalized.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (!br) return undefined;
  const day = Number(br[1]);
  const month = Number(br[2]);
  let year = br[3]
    ? Number(br[3].length === 2 ? `20${br[3]}` : br[3])
    : Number(today.slice(0, 4));
  let key = `${year}-${String(month).padStart(2, "0")}-${
    String(day).padStart(2, "0")
  }`;
  if (!isDateKey(key)) return null;
  // Frete planejado sem ano dito ("10/01" em dezembro) é o janeiro
  // que vem, não o que passou.
  if (!br[3] && kind === "frete" && key < addDaysToDateKey(today, -180)) {
    year += 1;
    key = `${year}-${key.slice(5)}`;
  }
  return key;
}

/**
 * Resolve a data do lançamento sem confiar no modelo.
 * Devolve YYYY-MM-DD, ou null quando a fala pede data futura para
 * despesa/abastecimento realizado (bloqueia e pergunta) ou quando o
 * marcador passado é vago demais para calcular sem chute.
 */
export function resolveLaunchDate(input: LaunchDateInput): string | null {
  const { kind, today } = input;
  const modelDate = input.modelDate && isDateKey(input.modelDate)
    ? input.modelDate
    : null;

  // Comprovante manda: a emissão impressa é fato, não interpretação.
  if (input.receiptIssuedAt) {
    const receiptDate = saoPauloDateKey(input.receiptIssuedAt);
    if (receiptDate && receiptDate <= today) return receiptDate;
  }

  const text = normalizeDateText(input.messageText ?? "");
  const isFreight = kind === "frete";
  const futureOrBlock = (dateKey: string): string | null =>
    isFreight ? dateKey : null;

  if (input.batch) {
    // No lote o marcador da fala não diz qual item é de qual dia:
    // sem marcador nenhum, tudo nasce hoje; com marcador, a data do
    // modelo só fica se for coerente (passado, ou futuro de frete).
    if (!hasLaunchDateMarker(text)) return today;
    if (!modelDate) return today;
    if (modelDate > today && !isFreight) return today;
    return modelDate;
  }

  // Passado relativo calculado, nunca chutado.
  if (/\b(anteontem|antes de ontem)\b/.test(text)) {
    return addDaysToDateKey(today, -2);
  }
  if (/\bontem\b/.test(text)) return addDaysToDateKey(today, -1);

  // Data de calendário dita pelo motorista.
  const explicit = explicitCalendarDate(text, today, kind);
  if (explicit !== undefined) {
    if (explicit === null) return null;
    return explicit > today ? futureOrBlock(explicit) : explicit;
  }

  // Futuro relativo explícito.
  if (/\bdepois de amanha\b/.test(text)) {
    return futureOrBlock(addDaysToDateKey(today, 2));
  }
  if (/\bamanha\b/.test(text)) {
    return futureOrBlock(addDaysToDateKey(today, 1));
  }
  const inDays = text.match(
    /\bdaqui a\s+(\d+)\s*(dia|dias|semana|semanas)\b/,
  );
  if (inDays) {
    const days = Number(inDays[1]) * (inDays[2].startsWith("semana") ? 7 : 1);
    return futureOrBlock(addDaysToDateKey(today, days));
  }
  if (/\bsemana que vem\b/.test(text)) {
    if (!isFreight) return null;
    return modelDate && modelDate > today
      ? modelDate
      : addDaysToDateKey(today, 7);
  }
  if (/\bmes que vem\b/.test(text)) {
    if (!isFreight) return null;
    return modelDate && modelDate > today ? modelDate : null;
  }
  const weekday = text.match(
    /\b(proxima|proximo)?\s*(segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:-feira)?\s*(passada|passado|que vem)?\b/,
  );
  if (weekday) {
    const target = WEEKDAY_INDEX[weekday[2]];
    const qualifier = weekday[1] ?? weekday[3];
    const pastQualifier = qualifier === "passada" || qualifier === "passado";
    const futureQualifier = qualifier === "proxima" ||
      qualifier === "proximo" || qualifier === "que vem";
    if (pastQualifier || (!futureQualifier && !isFreight)) {
      // "Na segunda passada" / "gastei na segunda": ocorrência
      // passada mais recente; qualificada, nunca hoje.
      let back = (weekdayOfDateKey(today) - target + 7) % 7;
      if (pastQualifier && back === 0) back = 7;
      return addDaysToDateKey(today, -back);
    }
    // Frete planejado ou "próxima segunda": ocorrência futura;
    // despesa futura qualificada bloqueia e pergunta.
    let delta = (target - weekdayOfDateKey(today) + 7) % 7;
    if (delta === 0) {
      if (!futureQualifier && modelDate === today) return today;
      delta = 7;
    }
    return futureOrBlock(addDaysToDateKey(today, delta));
  }

  // Passado vago ("semana passada", "faz 3 dias"): só aceita a data
  // do modelo se ela for passada de verdade; senão pergunta.
  if (
    /\b(semana passada|mes passado|ano passado)\b/.test(text) ||
    /\b(faz|ha)\s+\d+\s*(dia|dias)\b/.test(text)
  ) {
    return modelDate && modelDate < today ? modelDate : null;
  }

  // Agora/aqui/hoje, mais cedo, ou nenhum marcador: nasce hoje em
  // America/Sao_Paulo, sobrescrevendo qualquer chute do modelo.
  return today;
}

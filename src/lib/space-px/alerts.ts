/**
 * Helpers puros do Space PX — regras de expiração e encerramento de avisos.
 *
 * Sem lógica em componentes: estas funções são testáveis isoladamente e
 * são a única fonte dessas regras no front-end. Os números vivem em
 * `constants.ts` e são PROVISÓRIOS — A DEFINIR POR DANIEL (cap. 25).
 */
import {
  SPACE_PX_ALERT_CLOSE_JA_SAIU_COUNT,
  SPACE_PX_ALERT_EXPIRY_HOURS,
} from "./constants";
import type { SpacePxAlert, SpacePxAlertType } from "./types";

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

/**
 * Quando um aviso do tipo `type` criado em `createdAt` expira por falta
 * de confirmação (cap. 6: "se ninguém confirmar que o problema continua
 * por um tempo, o aviso morre sozinho").
 *
 * A base é o momento mais recente entre a criação e a última
 * confirmação ("Ainda tá lá"): o relógio mede o tempo SEM confirmação.
 * Sem isso, um aviso confirmado há pouco morreria pelo horário de
 * criação, mesmo com a galera confirmando que o problema continua.
 */
export function alertExpiresAt(
  type: SpacePxAlertType,
  createdAt: Date | string,
  lastConfirmedAt?: Date | string | null,
): Date {
  const created = toDate(createdAt);
  const base = lastConfirmedAt
    ? new Date(Math.max(created.getTime(), toDate(lastConfirmedAt).getTime()))
    : created;
  const hours = SPACE_PX_ALERT_EXPIRY_HOURS[type];
  return new Date(base.getTime() + hours * 60 * 60 * 1000);
}

/**
 * Verdadeiro quando o aviso já expirou por falta de confirmação.
 *
 * - `status === "expirado"` → expirado, mesmo sem olhar a data.
 * - `status === "encerrado"` → NÃO é expiração: foi fechado pela galera
 *   ("Já saiu") e continua legível nos salvos como encerrado (cap. 18).
 * - Sem `expires_at` gravado, a expiração é calculada do tipo + criação
 *   ou última confirmação (o que for mais recente).
 * - Com `expires_at` gravado, vale o valor gravado (o banco manda).
 */
export function isAlertExpired(
  alert: Pick<SpacePxAlert, "type" | "created_at" | "status"> & {
    expires_at?: string | null;
    last_confirmed_at?: string | null;
  },
  now: Date = new Date(),
): boolean {
  if (alert.status === "expirado") return true;
  if (alert.status === "encerrado") return false;
  const expiresAt = alert.expires_at
    ? toDate(alert.expires_at)
    : alertExpiresAt(alert.type, alert.created_at, alert.last_confirmed_at ?? undefined);
  return now.getTime() >= expiresAt.getTime();
}

/**
 * Verdadeiro quando o aviso deve ser encerrado pela galera (cap. 17,
 * fluxo B): marcações de "Já saiu" suficientes em relação às
 * confirmações recentes de "Ainda tá lá".
 *
 * Regra PROVISÓRIA — A DEFINIR POR DANIEL (cap. 25): precisa de pelo
 * menos `SPACE_PX_ALERT_CLOSE_JA_SAIU_COUNT` marcações de "Já saiu" E
 * que elas superem as de "Ainda tá lá". Assim, 3 "Já saiu" não encerram
 * um aviso que 10 pessoas acabaram de confirmar que continua lá.
 */
export function shouldCloseAlert(
  confirmacoesAindaLa: number,
  confirmacoesJaSaiu: number,
): boolean {
  return (
    confirmacoesJaSaiu >= SPACE_PX_ALERT_CLOSE_JA_SAIU_COUNT &&
    confirmacoesJaSaiu > confirmacoesAindaLa
  );
}

/**
 * Dados dos avisos em tempo real do Space PX — Fase 5 (issue #273).
 *
 * Tabelas da migration `20261210170000_space_px_foundation.sql`:
 * `space_px_alerts`, `space_px_alert_confirmations` e
 * `space_px_profiles` (nome de quem avisou). O encerramento por
 * 2 "Já saiu" é do banco (migration
 * `20261217220000_space_px_avisos_encerramento.sql`): quem confirma
 * não é o autor e o RLS não deixa não-autor atualizar o aviso.
 *
 * Expiração é regra pura em `alerts.ts` (polícia 2h, fila 1h,
 * buraco 12h, assalto 6h sem confirmação — decisão de Daniel):
 * aviso expirado não aparece na lista nem na faixa urgente, mesmo
 * que o status gravado ainda seja "ativo".
 */
import { logger } from "@/lib/logger";
import { supabase } from "@/integrations/supabase/client";
import { isAlertExpired } from "./alerts";
import type { SpacePxDb } from "./communities";
import type {
  SpacePxAlert,
  SpacePxAlertConfirmation,
  SpacePxAlertType,
  SpacePxAlertVerdict,
  SpacePxProfile,
} from "./types";

const defaultDb = supabase as unknown as SpacePxDb;

function fail(context: string, error: unknown): never {
  logger.error(context, error);
  throw new Error(context);
}

export const ALERT_TYPES: Array<{ type: SpacePxAlertType; label: string; urgent: boolean }> = [
  { type: "policia", label: "Polícia / blitz", urgent: true },
  { type: "fila", label: "Fila / trânsito parado", urgent: false },
  { type: "buraco", label: "Buraco na pista", urgent: false },
  { type: "assalto", label: "Assalto / perigo", urgent: true },
  { type: "outro", label: "Outro aviso", urgent: false },
];

export function alertTypeLabel(type: SpacePxAlertType): string {
  return ALERT_TYPES.find((item) => item.type === type)?.label ?? "Aviso";
}

/** Urgente = fica fixo no topo do Início até sair ou expirar (cap. 4). */
export function isUrgentAlertType(type: SpacePxAlertType): boolean {
  return ALERT_TYPES.some((item) => item.type === type && item.urgent);
}

export interface CreateAlertInput {
  type: SpacePxAlertType;
  route?: string;
  city?: string;
  locationLabel?: string;
}

export function validateAlertInput(input: CreateAlertInput): string | null {
  if (!ALERT_TYPES.some((item) => item.type === input.type)) {
    return "Escolhe o tipo do aviso.";
  }
  const route = input.route?.trim() ?? "";
  const city = input.city?.trim() ?? "";
  const label = input.locationLabel?.trim() ?? "";
  if (!route && !city && !label) {
    return "Diz onde é: rodovia, cidade ou um ponto de referência.";
  }
  if (route.length > 40 || city.length > 80 || label.length > 120) {
    return "O local ficou longo demais. Resume aí.";
  }
  return null;
}

export interface RoadAlert extends SpacePxAlert {
  authorName: string;
  stillThereCount: number;
  goneCount: number;
  myVerdict: SpacePxAlertVerdict | null;
}

const ALERT_COLUMNS =
  "id, author_id, type, route, city, latitude, longitude, location_label, status, created_at, expires_at, last_confirmed_at";

/**
 * Avisos vivos (ativos e não expirados), mais novo primeiro, já com
 * contagens de confirmação e o veredito do próprio usuário.
 */
export async function fetchActiveAlerts(
  userId: string,
  db: SpacePxDb = defaultDb,
  now: Date = new Date(),
  limit = 50,
): Promise<RoadAlert[]> {
  const cutoff = new Date(now.getTime() - 12 * 60 * 60 * 1000).toISOString();
  const { data: alerts, error } = await db
    .from<SpacePxAlert>("space_px_alerts")
    .select(ALERT_COLUMNS)
    .eq("status", "ativo")
    .or(`created_at.gte.${cutoff},last_confirmed_at.gte.${cutoff}`)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(Math.max(limit * 4, 200));
  if (error || !alerts) fail("Falha ao carregar os avisos do Space PX", error);

  const alive = alerts.filter((alert) => !isAlertExpired(alert, now)).slice(0, limit);
  if (alive.length === 0) return [];

  const alertIds = alive.map((alert) => alert.id);
  const authorIds = [...new Set(alive.map((alert) => alert.author_id))];
  const [profiles, confirmations] = await Promise.all([
    db
      .from<SpacePxProfile>("space_px_profiles")
      .select("user_id, display_name, nickname, truck, route, avatar_url, created_at, updated_at")
      .in("user_id", authorIds),
    db
      .from<SpacePxAlertConfirmation>("space_px_alert_confirmations")
      .select("id, alert_id, user_id, verdict, created_at")
      .in("alert_id", alertIds),
  ]);
  for (const part of [profiles, confirmations]) {
    if (part.error) logger.error("Falha parcial ao montar os avisos do Space PX", part.error);
  }

  const nameByAuthor = new Map<string, string>();
  for (const profile of profiles.data ?? []) {
    nameByAuthor.set(profile.user_id, profile.nickname || profile.display_name);
  }
  const stillThere = new Map<string, number>();
  const gone = new Map<string, number>();
  const mine = new Map<string, SpacePxAlertVerdict>();
  for (const confirmation of confirmations.data ?? []) {
    const counter = confirmation.verdict === "ainda_la" ? stillThere : gone;
    counter.set(confirmation.alert_id, (counter.get(confirmation.alert_id) ?? 0) + 1);
    if (confirmation.user_id === userId) mine.set(confirmation.alert_id, confirmation.verdict);
  }

  return alive.map((alert) => ({
    ...alert,
    authorName: nameByAuthor.get(alert.author_id) ?? "Caminhoneiro",
    stillThereCount: stillThere.get(alert.id) ?? 0,
    goneCount: gone.get(alert.id) ?? 0,
    myVerdict: mine.get(alert.id) ?? null,
  }));
}

/** Avisos urgentes vivos para a faixa fixa no topo do Início. */
export function urgentAlerts(alerts: RoadAlert[]): RoadAlert[] {
  return alerts.filter((alert) => isUrgentAlertType(alert.type));
}

/** Criar aviso. Idempotente pelo `alertId` do cliente, como o post. */
export async function createAlert(
  userId: string,
  input: CreateAlertInput,
  alertId: string,
  db: SpacePxDb = defaultDb,
): Promise<SpacePxAlert> {
  const invalid = validateAlertInput(input);
  if (invalid) fail(invalid, null);
  const { data, error } = await db
    .from<SpacePxAlert>("space_px_alerts")
    .insert({
      id: alertId,
      author_id: userId,
      type: input.type,
      route: input.route?.trim() || null,
      city: input.city?.trim() || null,
      location_label: input.locationLabel?.trim() || null,
    })
    .select(ALERT_COLUMNS)
    .single();
  if (!error && data) return data;
  if (error?.code === "23505") {
    const existing = await db
      .from<SpacePxAlert>("space_px_alerts")
      .select(ALERT_COLUMNS)
      .eq("id", alertId)
      .eq("author_id", userId)
      .single();
    if (!existing.error && existing.data) return existing.data;
    fail("Falha ao publicar o aviso no Space PX", existing.error ?? error);
  }
  fail("Falha ao publicar o aviso no Space PX", error);
}

/**
 * Confirmar "Ainda tá lá" ou "Já saiu". Um veredito por usuário por
 * aviso (unicidade no banco): tocar de novo no mesmo desfaz, tocar
 * no outro troca. Devolve o veredito final, ou `null` se desfez.
 * O encerramento com 2 "Já saiu" acontece no banco.
 */
export async function setAlertVerdict(
  userId: string,
  alertId: string,
  verdict: SpacePxAlertVerdict,
  current: SpacePxAlertVerdict | null,
  db: SpacePxDb = defaultDb,
): Promise<SpacePxAlertVerdict | null> {
  if (current === verdict) {
    const { error } = await db
      .from("space_px_alert_confirmations")
      .delete()
      .eq("alert_id", alertId)
      .eq("user_id", userId)
      .select("id");
    if (error) fail("Falha ao desfazer a confirmação do aviso", error);
    return null;
  }
  if (current === null) {
    const { error } = await db.from("space_px_alert_confirmations").insert({
      alert_id: alertId,
      user_id: userId,
      verdict,
    });
    if (!error) return verdict;
    if (error.code !== "23505") fail("Falha ao confirmar o aviso", error);
    // Outra aba já gravou: cai para a troca abaixo.
  }
  const { data, error } = await db
    .from("space_px_alert_confirmations")
    .update({ verdict })
    .eq("alert_id", alertId)
    .eq("user_id", userId)
    .select("id");
  if (error) fail("Falha ao confirmar o aviso", error);
  if ((data?.length ?? 0) > 0) return verdict;
  const inserted = await db.from("space_px_alert_confirmations").insert({
    alert_id: alertId,
    user_id: userId,
    verdict,
  });
  if (inserted.error) fail("Falha ao confirmar o aviso", inserted.error);
  return verdict;
}

/** Apagar o próprio aviso. */
export async function deleteOwnAlert(
  userId: string,
  alertId: string,
  db: SpacePxDb = defaultDb,
): Promise<boolean> {
  const { data, error } = await db
    .from("space_px_alerts")
    .delete()
    .eq("id", alertId)
    .eq("author_id", userId)
    .select("id");
  if (error) fail("Falha ao apagar o aviso do Space PX", error);
  return (data?.length ?? 0) > 0;
}

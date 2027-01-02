/**
 * Dados e regras das comunidades do Space PX — Fase 3 (issue #273).
 *
 * Tabelas da migration `20261210170000_space_px_foundation.sql`:
 * - `space_px_communities`: lista e detalhe (leitura para autenticados;
 *   criar/editar/excluir é do painel de Daniel / Bino, sem escrita aqui).
 * - `space_px_follows`: seguir/deixar de seguir com
 *   `target_type = 'comunidade'` e `target_id` = id da comunidade.
 * - `space_px_community_requests`: pedido de nova comunidade nasce
 *   `pendente` e aguarda aprovação; quem pede vê os próprios pedidos.
 *
 * A UI consome estas funções e nunca monta query nem expõe erro técnico:
 * falha de rede/banco vira exceção aqui (com o erro original só no
 * console) e mensagem simples em pt-BR na tela.
 */
import { logger } from "@/lib/logger";
import { supabase } from "@/integrations/supabase/client";
import type {
  SpacePxCommunity,
  SpacePxCommunityRequest,
  SpacePxCommunityRequestStatus,
} from "./types";

/**
 * As tabelas `space_px_*` ainda não estão nos tipos gerados do Supabase
 * (`src/integrations/supabase/types.ts`), porque a migration da Fase 1
 * ainda não foi aplicada em produção. Até os tipos serem regenerados, o
 * acesso passa por esta interface mínima e tipada pelos tipos de
 * `types.ts` — um único cast, neste arquivo, em vez de casts espalhados
 * pela UI. Quando os tipos gerados incluírem as tabelas, esta interface
 * sai e as chamadas usam o cliente tipado direto.
 */
interface DbError {
  message?: string;
  code?: string;
}

interface SelectBuilder<T> extends PromiseLike<{ data: T[] | null; error: DbError | null }> {
  eq(column: string, value: string): SelectBuilder<T>;
  in(column: string, values: string[]): SelectBuilder<T>;
  is(column: string, value: null): SelectBuilder<T>;
  gt(column: string, value: string): SelectBuilder<T>;
  or(filters: string): SelectBuilder<T>;
  order(column: string, options: { ascending: boolean }): SelectBuilder<T>;
  limit(count: number): SelectBuilder<T>;
  single(): Promise<{ data: T | null; error: DbError | null }>;
}

/** Contagem sem baixar linha nenhuma (`count: "exact", head: true`). */
interface CountBuilder
  extends PromiseLike<{ data: null; error: DbError | null; count: number | null }> {
  eq(column: string, value: string): CountBuilder;
}

interface InsertBuilder<T> extends PromiseLike<{ data: T | null; error: DbError | null }> {
  select(columns: string): {
    single(): Promise<{ data: T | null; error: DbError | null }>;
  };
}

interface DeleteBuilder
  extends PromiseLike<{ data: Array<{ id: string }> | null; error: DbError | null }> {
  eq(column: string, value: string): DeleteBuilder;
  /** Devolve as linhas realmente apagadas (confirma a exclusão). */
  select(columns: string): DeleteBuilder;
}

interface UpdateBuilder<T> extends PromiseLike<{ data: T[] | null; error: DbError | null }> {
  eq(column: string, value: string): UpdateBuilder<T>;
  select(columns: string): UpdateBuilder<T>;
}

interface TableBuilder<T> {
  select(columns: string): SelectBuilder<T>;
  update(values: Record<string, unknown>): UpdateBuilder<T>;
  select(
    columns: string,
    options: { count: "exact"; head: true },
  ): CountBuilder;
  insert(values: Record<string, unknown>): InsertBuilder<T>;
  delete(): DeleteBuilder;
}

export interface SpacePxDb {
  from<T>(table: string): TableBuilder<T>;
}

const defaultDb = supabase as unknown as SpacePxDb;

function fail(context: string, error: DbError | null): never {
  // O erro cru (SQL/RLS) fica só no console; a tela mostra texto simples.
  logger.error(context, error);
  throw new Error(context);
}

/** Comunidades ativas, na ordem de criação (as de lançamento primeiro). */
export async function fetchCommunities(
  db: SpacePxDb = defaultDb,
): Promise<SpacePxCommunity[]> {
  const { data, error } = await db
    .from<SpacePxCommunity>("space_px_communities")
    .select("id, slug, name, description, created_by, status, created_at")
    .eq("status", "ativa")
    .order("created_at", { ascending: true })
    // Desempate único: as comunidades de lançamento nascem na mesma
    // transação (mesmo created_at) e sem ele a ordem varia entre cargas.
    .order("id", { ascending: true });
  if (error || !data) fail("Falha ao carregar comunidades do Space PX", error);
  return data;
}

/**
 * Ids das comunidades que o próprio usuário segue (estado "seguindo").
 * Só os follows dele: baixar os de todo mundo para montar contagem e
 * estado expunha a lista de quem segue o quê e crescia sem limite com
 * a base. Paginado por cursor no `id` (único), não por deslocamento
 * (range/offset): ordenar só por `created_at` deixa empates sem posição
 * garantida entre páginas, e apagar um follow durante a carga desloca
 * as linhas seguintes, pulando uma. Com o cursor, cada página continua
 * exatamente depois da última linha lida — sem isso, o PostgREST corta
 * a resposta em 1000 linhas e o estado ficaria errado em silêncio.
 */
export async function fetchMyFollowedCommunityIds(
  userId: string,
  db: SpacePxDb = defaultDb,
): Promise<Set<string>> {
  const pageSize = 1000;
  const ids = new Set<string>();
  let cursor: string | null = null;
  for (;;) {
    let query = db
      .from<{ id: string; target_id: string }>("space_px_follows")
      .select("id, target_id")
      .eq("user_id", userId)
      .eq("target_type", "comunidade")
      .order("id", { ascending: true })
      .limit(pageSize);
    if (cursor !== null) query = query.gt("id", cursor);
    const { data, error } = await query;
    if (error || !data) {
      fail("Falha ao carregar comunidades seguidas do Space PX", error);
    }
    for (const row of data) ids.add(row.target_id);
    if (data.length < pageSize) return ids;
    cursor = data[data.length - 1].id;
  }
}

/**
 * Quantas pessoas seguem cada comunidade, por id da comunidade. Uma
 * contagem `head` por comunidade, todas em paralelo: o banco devolve
 * só o número, sem baixar follow nenhum (nem expor quem segue). Sem
 * migration nova — é o `count: "exact"` do PostgREST sobre o índice
 * `(target_type, target_id)` que a Fase 1 já criou.
 *
 * Degrada por comunidade: se a contagem de uma falha (erro do banco ou
 * rede), só ela volta `null` (indisponível) e as demais seguem — uma
 * contagem quebrada não pode derrubar a lista inteira nem bloquear
 * seguir/deixar de seguir. O erro cru fica só no console.
 */
export async function fetchCommunityFollowerCounts(
  communityIds: string[],
  db: SpacePxDb = defaultDb,
): Promise<Map<string, number | null>> {
  const entries = await Promise.all(
    communityIds.map(async (communityId) => {
      try {
        const { count, error } = await db
          .from("space_px_follows")
          .select("id", { count: "exact", head: true })
          .eq("target_type", "comunidade")
          .eq("target_id", communityId);
        if (error || count === null) {
          logger.error(
            "Falha ao contar seguidores de comunidade do Space PX",
            error,
          );
          return [communityId, null] as const;
        }
        return [communityId, count] as const;
      } catch (error) {
        logger.error(
          "Falha ao contar seguidores de comunidade do Space PX",
          error,
        );
        return [communityId, null] as const;
      }
    }),
  );
  return new Map(entries);
}

/**
 * Seguir uma comunidade. Devolve `true` se o follow foi criado agora e
 * `false` se já existia (toque duplo, outra aba): o banco recusa pela
 * unicidade (23505) e isso conta como sucesso — o estado desejado,
 * seguindo, já vale — mas a contagem de seguidores não pode subir de
 * novo por um follow que já estava contado.
 */
export async function followCommunity(
  userId: string,
  communityId: string,
  db: SpacePxDb = defaultDb,
): Promise<boolean> {
  const { error } = await db.from("space_px_follows").insert({
    user_id: userId,
    target_type: "comunidade",
    target_id: communityId,
  });
  if (!error) return true;
  if (error.code === "23505") return false;
  fail("Falha ao seguir comunidade do Space PX", error);
}

/**
 * Deixar de seguir uma comunidade (apaga só o follow do próprio
 * usuário). Devolve `true` se uma linha foi realmente apagada e
 * `false` se não havia follow para apagar (outra aba já deixou de
 * seguir): nesse caso o estado desejado já vale, mas a contagem de
 * seguidores não pode descontar de novo um follow que já saiu dela.
 * O `.select("id")` é o que confirma quantas linhas saíram.
 */
export async function unfollowCommunity(
  userId: string,
  communityId: string,
  db: SpacePxDb = defaultDb,
): Promise<boolean> {
  const { data, error } = await db
    .from("space_px_follows")
    .delete()
    .eq("user_id", userId)
    .eq("target_type", "comunidade")
    .eq("target_id", communityId)
    .select("id");
  if (error) fail("Falha ao deixar de seguir comunidade do Space PX", error);
  return (data?.length ?? 0) > 0;
}

/**
 * Pedidos de nova comunidade do próprio usuário, do mais novo ao mais
 * velho. Paginado por cursor (created_at, id) pelo mesmo motivo dos
 * follows: sem paginação, o PostgREST corta em 1000 linhas e os
 * pedidos mais antigos somem de "Meus pedidos" em silêncio.
 */
export async function fetchMyCommunityRequests(
  userId: string,
  db: SpacePxDb = defaultDb,
): Promise<SpacePxCommunityRequest[]> {
  const pageSize = 1000;
  const requests: SpacePxCommunityRequest[] = [];
  let cursor: { createdAt: string; id: string } | null = null;
  for (;;) {
    let query = db
      .from<SpacePxCommunityRequest>("space_px_community_requests")
      .select("id, requester_id, name, description, reason, status, created_at")
      .eq("requester_id", userId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(pageSize);
    if (cursor !== null) {
      query = query.or(
        `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`,
      );
    }
    const { data, error } = await query;
    if (error || !data) {
      fail("Falha ao carregar pedidos de comunidade do Space PX", error);
    }
    requests.push(...data);
    if (data.length < pageSize) return requests;
    const last = data[data.length - 1];
    cursor = { createdAt: last.created_at, id: last.id };
  }
}

export interface CommunityRequestInput {
  name: string;
  description: string;
  reason: string;
}

export const COMMUNITY_REQUEST_NAME_MAX = 60;
export const COMMUNITY_REQUEST_TEXT_MAX = 280;

/**
 * Validação do pedido em pt-BR simples. Só o nome é obrigatório: o
 * formulário é curto (cap. 16.4) e quem está na estrada não pode travar
 * num campo longo — descrição e motivo ajudam a aprovação, mas são
 * opcionais.
 */
export function validateCommunityRequest(input: CommunityRequestInput): string | null {
  const name = input.name.trim();
  if (!name) return "Dê um nome para a comunidade que você quer pedir.";
  if (name.length > COMMUNITY_REQUEST_NAME_MAX) {
    return `O nome pode ter até ${COMMUNITY_REQUEST_NAME_MAX} letras.`;
  }
  if (input.description.trim().length > COMMUNITY_REQUEST_TEXT_MAX) {
    return `A descrição pode ter até ${COMMUNITY_REQUEST_TEXT_MAX} letras.`;
  }
  if (input.reason.trim().length > COMMUNITY_REQUEST_TEXT_MAX) {
    return `O motivo pode ter até ${COMMUNITY_REQUEST_TEXT_MAX} letras.`;
  }
  return null;
}

/**
 * Id da tentativa de pedido, gerado no cliente para a idempotência.
 * `crypto.randomUUID` só existe em contexto seguro; sem ele, monta um
 * UUID v4 com `getRandomValues` (mesmo fallback de finishTripOperation),
 * para o formulário nunca travar em "Enviando..." por falta da API.
 */
export function createCommunityRequestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0"));
  return [
    hex.slice(0, 4).join(""),
    hex.slice(4, 6).join(""),
    hex.slice(6, 8).join(""),
    hex.slice(8, 10).join(""),
    hex.slice(10, 16).join(""),
  ].join("-");
}

/**
 * Enviar o pedido de nova comunidade. Nasce `pendente` (a RLS exige) e
 * não cria nada na hora: a aprovação é do Bino ou de Daniel (cap. 5).
 *
 * Idempotente pelo `requestId` gerado no cliente por tentativa de
 * formulário: se a resposta se perde (rede cai depois de o banco
 * gravar) e a pessoa tenta de novo com o mesmo id, o banco recusa o
 * segundo INSERT pela chave primária (23505) e devolvemos o pedido já
 * criado, em vez de duplicar. A busca do conflito filtra também pelo
 * `requester_id`: um id que por acaso seja de outra pessoa não é
 * devolvido (a RLS já barra, o filtro deixa isso explícito).
 */
export async function requestCommunity(
  userId: string,
  input: CommunityRequestInput,
  requestId: string,
  db: SpacePxDb = defaultDb,
): Promise<SpacePxCommunityRequest> {
  const { data, error } = await db
    .from<SpacePxCommunityRequest>("space_px_community_requests")
    .insert({
      id: requestId,
      requester_id: userId,
      name: input.name.trim(),
      description: input.description.trim(),
      reason: input.reason.trim(),
      status: "pendente",
    })
    .select("id, requester_id, name, description, reason, status, created_at")
    .single();
  if (!error && data) return data;
  if (error?.code === "23505") {
    const existing = await db
      .from<SpacePxCommunityRequest>("space_px_community_requests")
      .select("id, requester_id, name, description, reason, status, created_at")
      .eq("id", requestId)
      .eq("requester_id", userId)
      .single();
    if (!existing.error && existing.data) return existing.data;
    fail("Falha ao pedir comunidade do Space PX", existing.error ?? error);
  }
  fail("Falha ao pedir comunidade do Space PX", error);
}

/** Rótulo simples do andamento do pedido, para a lista "Meus pedidos". */
export function communityRequestStatusLabel(
  status: SpacePxCommunityRequestStatus,
): string {
  switch (status) {
    case "pendente":
      return "Aguardando análise";
    case "aprovada":
      return "Aprovada";
    case "recusada":
      return "Recusada";
    case "ajustada":
      return "Aprovada com ajuste";
  }
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Busca por nome ou descrição, sem se importar com acento nem caixa. */
export function filterCommunities(
  communities: SpacePxCommunity[],
  query: string,
): SpacePxCommunity[] {
  const term = normalizeText(query);
  if (!term) return communities;
  return communities.filter(
    (community) =>
      normalizeText(community.name).includes(term) ||
      normalizeText(community.description).includes(term),
  );
}

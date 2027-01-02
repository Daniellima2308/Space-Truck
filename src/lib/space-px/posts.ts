/**
 * Dados e regras do feed e dos posts do Space PX — Fase 4 (issue #273).
 *
 * Tabelas da migration `20261210170000_space_px_foundation.sql`:
 * `space_px_posts`, `space_px_comments`, `space_px_reactions`,
 * `space_px_saves` e `space_px_profiles` (nome de quem postou).
 * Nenhuma migration nova: a Fase 1 já criou tudo com RLS.
 *
 * Regras do desenho (cap. 4 e 7): feed do mais novo para o mais
 * velho; botão inteligente — post normal reage "Curtir", dica reage
 * "Útil"; sem voto negativo. Mídia (foto/vídeo/áudio) fica para quando
 * existir bucket de mídia no Supabase: nesta fase o post é texto.
 */
import { logger } from "@/lib/logger";
import { supabase } from "@/integrations/supabase/client";
import type { SpacePxDb } from "./communities";
import type {
  SpacePxComment,
  SpacePxPost,
  SpacePxPostKind,
  SpacePxProfile,
  SpacePxReactionKind,
} from "./types";

const defaultDb = supabase as unknown as SpacePxDb;

function fail(context: string, error: unknown): never {
  logger.error(context, error);
  throw new Error(context);
}

export const POST_BODY_MAX = 1000;
export const COMMENT_BODY_MAX = 500;
export const FEED_PAGE_SIZE = 30;

/** Botão inteligente (cap. 7): dica = "Útil", post normal = "Curtir". */
export function reactionKindForPost(kind: SpacePxPostKind): SpacePxReactionKind {
  return kind === "dica" ? "util" : "curtir";
}

export function reactionLabel(kind: SpacePxPostKind): string {
  return kind === "dica" ? "Útil" : "Curtir";
}

export function validatePostBody(body: string): string | null {
  const text = body.trim();
  if (!text) return "Escreve alguma coisa antes de postar.";
  if (text.length > POST_BODY_MAX) {
    return `O post pode ter até ${POST_BODY_MAX} letras.`;
  }
  return null;
}

export function validateCommentBody(body: string): string | null {
  const text = body.trim();
  if (!text) return "Escreve o comentário antes de enviar.";
  if (text.length > COMMENT_BODY_MAX) {
    return `O comentário pode ter até ${COMMENT_BODY_MAX} letras.`;
  }
  return null;
}

/** "agora", "há 5 min", "há 2 h", "há 3 dias" — simples, sem biblioteca. */
export function timeAgoLabel(iso: string, now: Date = new Date()): string {
  const seconds = Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 1000));
  if (seconds < 60) return "agora";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "há 1 dia" : `há ${days} dias`;
}

export interface FeedPost extends SpacePxPost {
  authorName: string;
  communityName: string;
  reactionCount: number;
  reactedByMe: boolean;
  commentCount: number;
  savedByMe: boolean;
}

/**
 * Feed cronológico (mais novo primeiro). Com `communityIds`, filtra só
 * essas comunidades (as seguidas); sem ele, mostra tudo. Posts apagados
 * (soft-delete) nunca entram, nem os do próprio autor.
 */
export async function fetchFeedPosts(
  userId: string,
  communityIds: string[] | null,
  communityNames: Map<string, string>,
  db: SpacePxDb = defaultDb,
  limit: number = FEED_PAGE_SIZE,
): Promise<FeedPost[]> {
  if (communityIds !== null && communityIds.length === 0) return [];
  let query = db
    .from<SpacePxPost>("space_px_posts")
    .select("id, community_id, author_id, kind, body, media_type, media_url, created_at, updated_at, deleted_at")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);
  if (communityIds !== null) query = query.in("community_id", communityIds);
  const { data: posts, error } = await query;
  if (error || !posts) fail("Falha ao carregar o feed do Space PX", error);
  if (posts.length === 0) return [];

  const postIds = posts.map((post) => post.id);
  const authorIds = [...new Set(posts.map((post) => post.author_id))];

  const [profiles, reactions, comments, saves] = await Promise.all([
    db
      .from<SpacePxProfile>("space_px_profiles")
      .select("user_id, display_name, nickname, truck, route, avatar_url, created_at, updated_at")
      .in("user_id", authorIds),
    db
      .from<{ post_id: string; user_id: string }>("space_px_reactions")
      .select("post_id, user_id")
      .in("post_id", postIds),
    db
      .from<{ post_id: string }>("space_px_comments")
      .select("post_id")
      .in("post_id", postIds)
      .is("deleted_at", null),
    db
      .from<{ post_id: string | null }>("space_px_saves")
      .select("post_id")
      .eq("user_id", userId)
      .in("post_id", postIds),
  ]);
  // Nome/contagem são enfeite do cartão: se uma dessas leituras falha, o
  // feed continua com nome genérico e contagem zero em vez de sumir.
  for (const part of [profiles, reactions, comments, saves]) {
    if (part.error) logger.error("Falha parcial ao montar o feed do Space PX", part.error);
  }

  const nameByAuthor = new Map<string, string>();
  for (const profile of profiles.data ?? []) {
    nameByAuthor.set(profile.user_id, profile.nickname || profile.display_name);
  }
  const reactionCount = new Map<string, number>();
  const reactedByMe = new Set<string>();
  for (const reaction of reactions.data ?? []) {
    reactionCount.set(reaction.post_id, (reactionCount.get(reaction.post_id) ?? 0) + 1);
    if (reaction.user_id === userId) reactedByMe.add(reaction.post_id);
  }
  const commentCount = new Map<string, number>();
  for (const comment of comments.data ?? []) {
    commentCount.set(comment.post_id, (commentCount.get(comment.post_id) ?? 0) + 1);
  }
  const savedByMe = new Set(
    (saves.data ?? []).map((save) => save.post_id).filter((id): id is string => Boolean(id)),
  );

  return posts.map((post) => ({
    ...post,
    authorName: nameByAuthor.get(post.author_id) ?? "Caminhoneiro",
    communityName: communityNames.get(post.community_id) ?? "Space PX",
    reactionCount: reactionCount.get(post.id) ?? 0,
    reactedByMe: reactedByMe.has(post.id),
    commentCount: commentCount.get(post.id) ?? 0,
    savedByMe: savedByMe.has(post.id),
  }));
}

export interface CreatePostInput {
  communityId: string;
  kind: SpacePxPostKind;
  body: string;
}

/**
 * Criar post de texto. Idempotente pelo `postId` do cliente (mesmo
 * padrão do pedido de comunidade): resposta perdida + nova tentativa
 * com o mesmo id devolve o post já criado, sem duplicar no feed.
 */
export async function createPost(
  userId: string,
  input: CreatePostInput,
  postId: string,
  db: SpacePxDb = defaultDb,
): Promise<SpacePxPost> {
  const columns =
    "id, community_id, author_id, kind, body, media_type, media_url, created_at, updated_at, deleted_at";
  const { data, error } = await db
    .from<SpacePxPost>("space_px_posts")
    .insert({
      id: postId,
      community_id: input.communityId,
      author_id: userId,
      kind: input.kind,
      body: input.body.trim(),
      media_type: "none",
    })
    .select(columns)
    .single();
  if (!error && data) return data;
  if (error?.code === "23505") {
    const existing = await db
      .from<SpacePxPost>("space_px_posts")
      .select(columns)
      .eq("id", postId)
      .eq("author_id", userId)
      .single();
    if (!existing.error && existing.data) return existing.data;
    fail("Falha ao postar no Space PX", existing.error ?? error);
  }
  fail("Falha ao postar no Space PX", error);
}

/** Apagar o próprio post (soft-delete: some do feed e dos salvos). */
export async function deleteOwnPost(
  userId: string,
  postId: string,
  db: SpacePxDb = defaultDb,
): Promise<boolean> {
  const { data, error } = await db
    .from<SpacePxPost>("space_px_posts")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", postId)
    .eq("author_id", userId)
    .select("id");
  if (error) fail("Falha ao apagar post do Space PX", error);
  return (data?.length ?? 0) > 0;
}

/**
 * Reagir ou desfazer a reação (botão inteligente). Devolve o estado
 * final: `true` reagido, `false` sem reação. Toque duplo/outra aba:
 * unicidade (post_id, user_id) conta como já reagido.
 */
export async function toggleReaction(
  userId: string,
  post: Pick<SpacePxPost, "id" | "kind">,
  currentlyReacted: boolean,
  db: SpacePxDb = defaultDb,
): Promise<boolean> {
  if (currentlyReacted) {
    const { error } = await db
      .from("space_px_reactions")
      .delete()
      .eq("post_id", post.id)
      .eq("user_id", userId)
      .select("post_id");
    if (error) fail("Falha ao desfazer reação do Space PX", error);
    return false;
  }
  const { error } = await db.from("space_px_reactions").insert({
    post_id: post.id,
    user_id: userId,
    kind: reactionKindForPost(post.kind),
  });
  if (!error || error.code === "23505") return true;
  fail("Falha ao reagir no Space PX", error);
}

/** Salvar ou tirar dos salvos (atalho vivo para o post original). */
export async function toggleSave(
  userId: string,
  postId: string,
  currentlySaved: boolean,
  db: SpacePxDb = defaultDb,
): Promise<boolean> {
  if (currentlySaved) {
    const { error } = await db
      .from("space_px_saves")
      .delete()
      .eq("user_id", userId)
      .eq("post_id", postId)
      .select("post_id");
    if (error) fail("Falha ao tirar dos salvos do Space PX", error);
    return false;
  }
  const { error } = await db.from("space_px_saves").insert({
    user_id: userId,
    post_id: postId,
  });
  if (!error || error.code === "23505") return true;
  fail("Falha ao salvar post do Space PX", error);
}

export interface FeedComment extends SpacePxComment {
  authorName: string;
}

/** Comentários do post, do mais antigo para o mais novo (cap. 16.6). */
export async function fetchComments(
  postId: string,
  db: SpacePxDb = defaultDb,
): Promise<FeedComment[]> {
  const { data: comments, error } = await db
    .from<SpacePxComment>("space_px_comments")
    .select("id, post_id, author_id, body, audio_url, created_at, deleted_at")
    .eq("post_id", postId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(200);
  if (error || !comments) fail("Falha ao carregar comentários do Space PX", error);
  if (comments.length === 0) return [];

  const authorIds = [...new Set(comments.map((comment) => comment.author_id))];
  const profiles = await db
    .from<SpacePxProfile>("space_px_profiles")
    .select("user_id, display_name, nickname, truck, route, avatar_url, created_at, updated_at")
    .in("user_id", authorIds);
  if (profiles.error) {
    logger.error("Falha ao carregar nomes dos comentários do Space PX", profiles.error);
  }
  const nameByAuthor = new Map<string, string>();
  for (const profile of profiles.data ?? []) {
    nameByAuthor.set(profile.user_id, profile.nickname || profile.display_name);
  }
  return [...comments].reverse().map((comment) => ({
    ...comment,
    authorName: nameByAuthor.get(comment.author_id) ?? "Caminhoneiro",
  }));
}

export async function addComment(
  userId: string,
  postId: string,
  body: string,
  commentId: string,
  db: SpacePxDb = defaultDb,
): Promise<SpacePxComment> {
  const columns = "id, post_id, author_id, body, audio_url, created_at, deleted_at";
  const { data, error } = await db
    .from<SpacePxComment>("space_px_comments")
    .insert({ id: commentId, post_id: postId, author_id: userId, body: body.trim() })
    .select(columns)
    .single();
  if (!error && data) return data;
  if (error?.code === "23505") {
    const existing = await db
      .from<SpacePxComment>("space_px_comments")
      .select(columns)
      .eq("id", commentId)
      .eq("author_id", userId)
      .single();
    if (!existing.error && existing.data) return existing.data;
    fail("Falha ao comentar no Space PX", existing.error ?? error);
  }
  fail("Falha ao comentar no Space PX", error);
}

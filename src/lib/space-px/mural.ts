/**
 * Mural legado do trecho fora do componente (burndown qualidade,
 * opção B). Cada função preserva a consulta original do
 * FeedDoTrecho, incluindo a ordem entre curtida e contador.
 */
import { supabase } from "@/integrations/supabase/client";

export interface MuralPost {
  id: string;
  user_id: string;
  display_name: string;
  image_url: string;
  caption: string;
  likes: number;
  created_at: string;
}

export function removeMuralLike(postId: string, userId: string) {
  return supabase
    .from("mural_likes")
    .delete()
    .eq("post_id", postId)
    .eq("user_id", userId);
}

export function addMuralLike(postId: string, userId: string) {
  return supabase
    .from("mural_likes")
    .insert({ post_id: postId, user_id: userId });
}

export function setMuralPostLikes(postId: string, likes: number) {
  return supabase.from("mural_posts").update({ likes }).eq("id", postId);
}

/**
 * Sobe a foto no bucket do PX e cria o post do mural. Erro de upload
 * ou de gravação é lançado para a tela tratar.
 */
export async function createMuralPost(input: {
  userId: string;
  displayName: string;
  caption: string;
  file: File;
}): Promise<MuralPost | null> {
  const fileName = `mural/${input.userId}/${Date.now()}-${input.file.name}`;
  const { error: upErr } = await supabase.storage
    .from("px-media")
    .upload(fileName, input.file);
  if (upErr) throw upErr;
  const { data: urlData } = supabase.storage
    .from("px-media")
    .getPublicUrl(fileName);
  const { data: post, error } = await supabase
    .from("mural_posts")
    .insert({
      user_id: input.userId,
      display_name: input.displayName,
      image_url: urlData.publicUrl,
      caption: input.caption,
    })
    .select()
    .single();
  if (error) throw error;
  return post as MuralPost | null;
}

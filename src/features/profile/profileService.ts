/**
 * Leituras e gravações do perfil fora das telas (burndown qualidade,
 * opção B). Cada função preserva a consulta original que vivia na
 * página ou no componente, incluindo colunas, filtros e retorno.
 */
import { supabase } from "@/integrations/supabase/client";

export function getProfileSummary(userId: string) {
  return supabase
    .from("profiles")
    .select("display_name, avatar_url, phone")
    .eq("user_id", userId)
    .single();
}

export interface ProfileSettings {
  display_name: string | null;
  avatar_url: string | null;
  role: string | null;
}

export function getProfileSettings(userId: string) {
  // A coluna role ainda não está nos tipos gerados do Supabase.
  return supabase
    .from("profiles")
    .select("display_name, avatar_url, role")
    .eq("user_id", userId)
    .single() as unknown as Promise<{
    data: ProfileSettings | null;
    error: unknown;
  }>;
}

/**
 * Consulta separada de propósito: antes da migration da coluna, a
 * falha aqui não derruba o restante das Configurações.
 */
export function getStationMappingEnabled(userId: string) {
  return supabase
    .from("profiles")
    .select("station_mapping_enabled")
    .eq("user_id", userId)
    .single();
}

/**
 * Ligar é só o opt-in no perfil. Desligar revoga o compartilhamento
 * no servidor: interrompe os próximos registros e tira os anteriores
 * da base de postos.
 */
export function enableStationMapping(userId: string) {
  return supabase
    .from("profiles")
    .update({ station_mapping_enabled: true })
    .eq("user_id", userId);
}

export function disableStationMapping() {
  return supabase.rpc("bino_revoke_station_sharing");
}

export function deleteStationLocations() {
  return supabase.rpc("bino_delete_station_locations");
}

export function getPersonalExpensesEnabled(userId: string) {
  return supabase
    .from("profiles")
    .select("personal_expenses_enabled")
    .eq("user_id", userId)
    .single();
}

export function setPersonalExpensesEnabled(userId: string, enabled: boolean) {
  return supabase
    .from("profiles")
    .update({ personal_expenses_enabled: enabled })
    .eq("user_id", userId);
}

export function getHasSeenTutorial(userId: string) {
  return supabase
    .from("profiles")
    .select("has_seen_tutorial")
    .eq("user_id", userId)
    .single();
}

export function markTutorialSeen(userId: string) {
  return supabase
    .from("profiles")
    .update({ has_seen_tutorial: true })
    .eq("user_id", userId);
}

export function updateDisplayName(userId: string, displayName: string) {
  return supabase
    .from("profiles")
    .update({ display_name: displayName })
    .eq("user_id", userId);
}

export function updatePhone(userId: string, phone: string | null) {
  return supabase
    .from("profiles")
    .update({ phone })
    .eq("user_id", userId);
}

/**
 * Sobe a foto no bucket de avatares e grava a URL pública no perfil.
 * Devolve a URL com quebra de cache, como a tela fazia. Erro de
 * upload ou de gravação é lançado para a tela tratar.
 */
export async function uploadAvatar(userId: string, file: File): Promise<string> {
  const ext = file.name.split(".").pop() || "jpg";
  const filePath = `${userId}/avatar.${ext}`;
  const { error: uploadError } = await supabase.storage
    .from("avatars")
    .upload(filePath, file, { upsert: true });
  if (uploadError) throw uploadError;
  const { data: urlData } = supabase.storage
    .from("avatars")
    .getPublicUrl(filePath);
  const avatarUrl = `${urlData.publicUrl}?t=${Date.now()}`;
  const { error: updateError } = await supabase
    .from("profiles")
    .update({ avatar_url: avatarUrl })
    .eq("user_id", userId);
  if (updateError) throw updateError;
  return avatarUrl;
}

/**
 * Tipos do Space PX — espelham as tabelas criadas na migration
 * `20261210170000_space_px_foundation.sql` (Fase 1, issue #273).
 *
 * Convenção: timestamps chegam do Supabase como string ISO. IDs de
 * usuário são UUIDs de `auth.users`. Nada aqui faz chamada de rede.
 */

export type SpacePxAlertType = "policia" | "fila" | "buraco" | "assalto" | "outro";
export type SpacePxAlertStatus = "ativo" | "encerrado" | "expirado";
export type SpacePxAlertVerdict = "ainda_la" | "ja_saiu";

export type SpacePxPostKind = "post" | "dica";
export type SpacePxMediaType = "none" | "foto" | "video" | "audio";

export type SpacePxReactionKind = "curtir" | "util";

export type SpacePxFollowTargetType = "rota" | "comunidade" | "pessoa";

export type SpacePxAdKind = "veiculo" | "produto";
export type SpacePxAdStatus = "ativo" | "vendido" | "removido";

export type SpacePxFreightOfferStatus = "ativo" | "encerrado" | "removido";

export type SpacePxCommunityStatus = "ativa" | "arquivada";

export type SpacePxConversationStatus = "pedido" | "aceita" | "recusada";

export type SpacePxReportTargetType =
  | "post"
  | "comentario"
  | "anuncio"
  | "aviso"
  | "usuario"
  | "comunidade"
  | "conversa";
export type SpacePxReportStatus = "recebido" | "em_analise" | "resolvido";

export type SpacePxCommunityRequestStatus = "pendente" | "aprovada" | "recusada" | "ajustada";

export interface SpacePxProfile {
  user_id: string;
  display_name: string;
  nickname: string | null;
  truck: string | null;
  route: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface SpacePxCommunity {
  id: string;
  slug: string;
  name: string;
  description: string;
  created_by: string | null;
  status: SpacePxCommunityStatus;
  created_at: string;
}

export interface SpacePxPost {
  id: string;
  community_id: string;
  author_id: string;
  kind: SpacePxPostKind;
  body: string;
  media_type: SpacePxMediaType;
  media_url: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface SpacePxComment {
  id: string;
  post_id: string;
  author_id: string;
  body: string;
  audio_url: string | null;
  created_at: string;
  deleted_at: string | null;
}

export interface SpacePxReaction {
  id: string;
  post_id: string;
  user_id: string;
  kind: SpacePxReactionKind;
  created_at: string;
}

export interface SpacePxAlert {
  id: string;
  author_id: string;
  type: SpacePxAlertType;
  route: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  location_label: string | null;
  status: SpacePxAlertStatus;
  created_at: string;
  /** Pode ser nulo: quando ausente, a expiração é calculada em `alerts.ts`. */
  expires_at: string | null;
  last_confirmed_at: string | null;
}

export interface SpacePxAlertConfirmation {
  id: string;
  alert_id: string;
  user_id: string;
  verdict: SpacePxAlertVerdict;
  created_at: string;
}

export interface SpacePxSave {
  id: string;
  user_id: string;
  /** Exatamente um dos dois está preenchido (atalho vivo para o original). */
  post_id: string | null;
  alert_id: string | null;
  created_at: string;
}

export interface SpacePxFollow {
  id: string;
  user_id: string;
  target_type: SpacePxFollowTargetType;
  /** Slug da rota, id da comunidade ou id do usuário, conforme o tipo. */
  target_id: string;
  created_at: string;
}

export interface SpacePxAd {
  id: string;
  author_id: string;
  kind: SpacePxAdKind;
  title: string;
  description: string;
  price: number;
  city: string | null;
  photos: string[];
  status: SpacePxAdStatus;
  created_at: string;
  /** Mês de criação no formato "YYYY-MM", usado no limite grátis mensal. */
  month_key: string;
}

export interface SpacePxFreightOffer {
  id: string;
  author_id: string;
  origin: string;
  destination: string;
  description: string;
  status: SpacePxFreightOfferStatus;
  created_at: string;
}

export interface SpacePxConversation {
  id: string;
  requester_id: string;
  other_id: string;
  status: SpacePxConversationStatus;
  created_at: string;
}

export interface SpacePxConversationMessage {
  id: string;
  conversation_id: string;
  author_id: string;
  body: string | null;
  audio_url: string | null;
  created_at: string;
}

export interface SpacePxReport {
  id: string;
  reporter_id: string;
  target_type: SpacePxReportTargetType;
  target_id: string;
  reason: string;
  status: SpacePxReportStatus;
  created_at: string;
}

export interface SpacePxCommunityRequest {
  id: string;
  requester_id: string;
  name: string;
  description: string;
  reason: string;
  status: SpacePxCommunityRequestStatus;
  created_at: string;
}

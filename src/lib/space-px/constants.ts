/**
 * Constantes do Space PX.
 *
 * Valores decididos por Daniel em 2026-12-11 (cap. 25 do desenho
 * completo): anúncios grátis do plano Base, expiração dos avisos sem
 * confirmação e encerramento por "Já saiu". O único valor ainda
 * provisório é a expiração do aviso "outro", que não entrou na decisão.
 */
import type { SpacePxAlertType } from "./types";

/** Anúncios grátis por mês no plano Base (Space Base), por usuário. */
export const SPACE_PX_FREE_ADS_PER_MONTH = 2;

/**
 * Tempo sem confirmação até o aviso expirar sozinho, em horas, por tipo
 * de aviso. Polícia 2h, fila 1h, buraco 12h e assalto 6h são decisão de
 * Daniel; "outro" (2h) segue provisório, fora da decisão de 2026-12-11.
 */
export const SPACE_PX_ALERT_EXPIRY_HOURS: Record<SpacePxAlertType, number> = {
  policia: 2,
  fila: 1,
  buraco: 12,
  assalto: 6,
  outro: 2,
};

/**
 * Quantas marcações de "Já saiu" encerram um aviso: 2, decisão de
 * Daniel. Ver `shouldCloseAlert` em `alerts.ts`.
 */
export const SPACE_PX_ALERT_CLOSE_JA_SAIU_COUNT = 2;

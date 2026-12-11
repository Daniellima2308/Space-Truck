/**
 * Constantes do Space PX — Fase 1.
 *
 * A DEFINIR POR DANIEL (cap. 25): todos os valores abaixo são PROVISÓRIOS.
 * Eles existem para o código compilar e os testes rodarem, mas Daniel ainda
 * não decidiu os números finais — nenhum deles pode ser tratado como
 * decisão de produto. Quando Daniel definir, basta trocar o valor aqui.
 */
import type { SpacePxAlertType } from "./types";

/** A DEFINIR POR DANIEL (cap. 25): anúncios grátis por mês, por usuário. */
export const SPACE_PX_FREE_ADS_PER_MONTH = 5;

/**
 * A DEFINIR POR DANIEL (cap. 25): tempo sem confirmação até o aviso
 * expirar sozinho, em horas, por tipo de aviso.
 */
export const SPACE_PX_ALERT_EXPIRY_HOURS: Record<SpacePxAlertType, number> = {
  policia: 2,
  fila: 1,
  buraco: 24,
  assalto: 4,
  outro: 2,
};

/**
 * A DEFINIR POR DANIEL (cap. 25): quantas marcações de "Já saiu" encerram
 * um aviso. A regra provisória em `alerts.ts` também exige que os "Já saiu"
 * superem os "Ainda tá lá" recentes — ver `shouldCloseAlert`.
 */
export const SPACE_PX_ALERT_CLOSE_JA_SAIU_COUNT = 3;

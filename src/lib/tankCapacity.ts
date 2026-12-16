/**
 * Estimativa da capacidade do tanque a partir do histórico de abastecimentos.
 *
 * Nunca é fato: o maior enchimento de tanque cheio já lançado é o piso
 * (cabe pelo menos aquilo). Com vários fechamentos, a estimativa converge
 * para um tamanho comum de tanque de caminhão. A confiança cresce com o
 * número de fechamentos e com a proximidade entre eles.
 */

export type TankCapacityConfidence = "baixa" | "media" | "alta";

export interface TankCapacityEstimate {
  /** Maior enchimento de tanque cheio já visto: cabe pelo menos isso. */
  floorLiters: number;
  /** Tamanho comum de tanque mais provável, em litros. */
  estimatedLiters: number;
  /** Faixa honesta enquanto não crava. */
  rangeLiters: [number, number];
  confidence: TankCapacityConfidence;
  /** Quantos fechamentos de tanque cheio entraram na conta. */
  closingsUsed: number;
  /** Quantos fechamentos ainda faltam pra cravar (0 quando cravado). */
  closingsMissing: number;
}

const COMMON_TANK_SIZES = [
  100, 120, 150, 180, 200, 210, 250, 275, 300, 320, 350, 375, 400, 450, 500,
  600, 700, 800, 900, 1000,
];

/** Folga mínima entre o piso e o tamanho comum: ninguém enche 100% sempre. */
const HEADROOM = 1.02;
const CLOSINGS_TO_LOCK = 5;

function percentile(sorted: number[], p: number): number {
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[index];
}

export function estimateTankCapacity(
  fuelings: { liters: number; fullTank: boolean }[],
): TankCapacityEstimate | null {
  const closings = fuelings
    .filter((f) => f.fullTank && Number.isFinite(f.liters) && f.liters > 0)
    .map((f) => f.liters)
    .sort((a, b) => a - b);
  if (closings.length === 0) return null;

  const floorLiters = Math.round(closings[closings.length - 1]);
  const highPercentile = percentile(closings, 90);
  // Os fechamentos contam a história: se quase todos param perto do piso,
  // o tanque é o próximo tamanho comum acima dele.
  const tight = highPercentile >= floorLiters * 0.9;
  const candidate =
    COMMON_TANK_SIZES.find((size) => size >= floorLiters * HEADROOM) ??
    Math.ceil((floorLiters * HEADROOM) / 50) * 50;

  let confidence: TankCapacityConfidence = "baixa";
  if (closings.length >= CLOSINGS_TO_LOCK && tight) confidence = "alta";
  else if (closings.length >= 3) confidence = "media";

  const rangeLiters: [number, number] =
    confidence === "alta"
      ? [candidate, candidate]
      : [floorLiters, Math.max(candidate, Math.round(floorLiters * 1.25))];

  return {
    floorLiters,
    estimatedLiters: candidate,
    rangeLiters,
    confidence,
    closingsUsed: closings.length,
    closingsMissing:
      confidence === "alta"
        ? 0
        : Math.max(CLOSINGS_TO_LOCK - closings.length, tight ? 0 : 1),
  };
}

/**
 * Sanidade no lançamento: litros muito acima do que o tanque comporta
 * pedem confirmação (dedo a mais no número). Não trava pra sempre:
 * quem tem dois tanques confirma e segue.
 */
export function litersAboveTankEstimate(
  liters: number,
  estimate: TankCapacityEstimate | null,
): boolean {
  if (!estimate || !Number.isFinite(liters) || liters <= 0) return false;
  const ceiling =
    estimate.confidence === "baixa"
      ? estimate.floorLiters * 1.4
      : estimate.estimatedLiters * 1.05;
  return liters > ceiling;
}

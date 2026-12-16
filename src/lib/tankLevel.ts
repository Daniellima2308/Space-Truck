import {
  estimateTankCapacity,
  type TankCapacityEstimate,
} from "@/lib/tankCapacity";

/**
 * Nível estimado do tanque, autonomia e litros pra encher — agora ou
 * daqui a X km. Sem obrigação de atualizar km: sem km novo, a conta usa
 * o último km lançado (com a data dele). Informando o km atual, a conta
 * anda até ele. GPS fora, por decisão de Daniel.
 */

export interface TankFueling {
  liters: number;
  kmCurrent: number;
  fullTank: boolean;
  date?: string;
}

export interface TruckAverage {
  kmPerLiter: number;
  /** Faixa honesta entre o pior e o melhor trecho fechado. */
  rangeKmPerLiter: [number, number];
  segmentsUsed: number;
}

/** Média tanque a tanque: distância ÷ litros do trecho inteiro. */
export function estimateTruckAverage(
  fuelings: TankFueling[],
): TruckAverage | null {
  const sorted = [...fuelings]
    .filter((f) => f.kmCurrent > 0 && f.liters > 0)
    .sort((a, b) => a.kmCurrent - b.kmCurrent);
  const segments: { distance: number; liters: number }[] = [];
  let lastFullKm: number | null = null;
  let segmentLiters = 0;
  for (const fueling of sorted) {
    if (lastFullKm != null) segmentLiters += fueling.liters;
    if (fueling.fullTank) {
      if (lastFullKm != null && fueling.kmCurrent > lastFullKm && segmentLiters > 0) {
        segments.push({
          distance: fueling.kmCurrent - lastFullKm,
          liters: segmentLiters,
        });
      }
      lastFullKm = fueling.kmCurrent;
      segmentLiters = 0;
    }
  }
  if (segments.length === 0) return null;
  const totalDistance = segments.reduce((s, x) => s + x.distance, 0);
  const totalLiters = segments.reduce((s, x) => s + x.liters, 0);
  const averages = segments.map((x) => x.distance / x.liters);
  return {
    kmPerLiter: totalDistance / totalLiters,
    rangeKmPerLiter: [Math.min(...averages), Math.max(...averages)],
    segmentsUsed: segments.length,
  };
}

export interface TankLevelEstimate {
  capacity: TankCapacityEstimate;
  average: TruckAverage;
  /** Km em que a conta está ancorada. */
  referenceKm: number;
  /** true quando o km veio do usuário agora; false = último lançado. */
  referenceIsInformed: boolean;
  /** Data do último abastecimento lançado, quando a âncora é ele. */
  lastFuelingDate?: string;
  remainingLiters: number;
  remainingRangeLiters: [number, number];
  autonomyKm: number;
  /** Faixa honesta da autonomia pela variação da média. */
  autonomyRangeKm: [number, number];
  /**
   * Piso conservador pra serra/carga pesada: os litros que restam
   * rodando com consumo 18% pior que a média histórica. Não repete
   * o limite baixo da faixa (que só reflete a variação normal do
   * histórico): serra carregada derruba a média de verdade.
   */
  heavyAutonomyKm: number;
  litersToFillNow: number;
  litersToFillRange: [number, number];
  /** Preenchido quando o usuário diz que abastece daqui a X km. */
  future?: {
    extraKm: number;
    remainingLiters: number;
    litersToFill: number;
    litersToFillRange: [number, number];
    /** true quando o tanque não chega lá pela média. */
    runsDry: boolean;
  };
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** Redutor de serra/carga pesada sobre a média: consumo 18% pior. */
export const HEAVY_TERRAIN_FACTOR = 0.82;

export function estimateTankLevel(
  fuelings: TankFueling[],
  options: { currentKm?: number; extraKm?: number } = {},
): TankLevelEstimate | null {
  const capacity = estimateTankCapacity(fuelings);
  const average = estimateTruckAverage(fuelings);
  if (!capacity || !average) return null;

  const sorted = [...fuelings]
    .filter((f) => f.kmCurrent > 0 && f.liters > 0)
    .sort((a, b) => a.kmCurrent - b.kmCurrent);
  const lastFull = [...sorted].reverse().find((f) => f.fullTank);
  if (!lastFull) return null;
  const lastFueling = sorted[sorted.length - 1];

  const informedKm =
    options.currentKm != null &&
    Number.isFinite(options.currentKm) &&
    options.currentKm >= lastFull.kmCurrent
      ? options.currentKm
      : null;
  const referenceKm = informedKm ?? lastFueling.kmCurrent;
  const addedAfterFull = sorted
    .filter((f) => f.kmCurrent > lastFull.kmCurrent && f.kmCurrent <= referenceKm)
    .reduce((sum, f) => sum + f.liters, 0);
  const capacityLiters = capacity.estimatedLiters;

  const remainingAt = (km: number, kmPerLiter: number) =>
    clamp(
      capacityLiters -
        Math.max(km - lastFull.kmCurrent, 0) / kmPerLiter +
        addedAfterFull,
      0,
      capacityLiters,
    );

  const remaining = remainingAt(referenceKm, average.kmPerLiter);
  // Média pior gasta mais: sobra menos. A faixa inverte de propósito.
  const remainingLow = remainingAt(referenceKm, average.rangeKmPerLiter[0]);
  const remainingHigh = remainingAt(referenceKm, average.rangeKmPerLiter[1]);

  const result: TankLevelEstimate = {
    capacity,
    average,
    referenceKm,
    referenceIsInformed: informedKm != null,
    lastFuelingDate: informedKm == null ? lastFueling.date : undefined,
    remainingLiters: Math.round(remaining),
    remainingRangeLiters: [Math.round(remainingLow), Math.round(remainingHigh)],
    autonomyKm: Math.round(remaining * average.kmPerLiter),
    autonomyRangeKm: [
      Math.round(remainingLow * average.rangeKmPerLiter[0]),
      Math.round(remainingHigh * average.rangeKmPerLiter[1]),
    ],
    heavyAutonomyKm: Math.round(
      remaining * average.kmPerLiter * HEAVY_TERRAIN_FACTOR,
    ),
    litersToFillNow: Math.round(capacityLiters - remaining),
    litersToFillRange: [
      Math.round(capacityLiters - remainingHigh),
      Math.round(capacityLiters - remainingLow),
    ],
  };

  if (
    options.extraKm != null &&
    Number.isFinite(options.extraKm) &&
    options.extraKm > 0
  ) {
    const futureKm = referenceKm + options.extraKm;
    const futureRemaining = remainingAt(futureKm, average.kmPerLiter);
    const futureLow = remainingAt(futureKm, average.rangeKmPerLiter[0]);
    const futureHigh = remainingAt(futureKm, average.rangeKmPerLiter[1]);
    result.future = {
      extraKm: Math.round(options.extraKm),
      remainingLiters: Math.round(futureRemaining),
      litersToFill: Math.round(capacityLiters - futureRemaining),
      litersToFillRange: [
        Math.round(capacityLiters - futureHigh),
        Math.round(capacityLiters - futureLow),
      ],
      runsDry: futureRemaining <= 0,
    };
  }
  return result;
}

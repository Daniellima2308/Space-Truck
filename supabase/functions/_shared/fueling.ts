type Trip={id:string;fuelings:Array<{kmCurrent:number}>;freights:Array<{kmInitial:number;status:string}>};

export interface FuelingPersistenceRecord {
  id: string;
  tripId: string;
  stationName: string;
  totalValue: number;
  liters: number;
  kmCurrent: number;
  fullTank: boolean;
  date: string;
  receiptUrl?: string | null;
  originalTotalValue?: number | null;
}

export interface FuelingRateioExpense {
  tripId: string;
  value: number;
  date: string;
  description: string;
  sourceFuelingId: string;
}

export interface FuelingComputedState {
  id: string;
  effectiveTripValue: number;
  originalTotalValue: number | null;
  allocatedValue: number | null;
  average: number;
  pricePerLiter: number;
  /** Litros do trecho fechado (parciais + fechamento); 0 fora do fechamento. */
  segmentLiters: number;
  rateioExpenses: FuelingRateioExpense[];
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export function sortFuelingsByTimeline<T extends { id?: string; kmCurrent: number; date?: string }>(fuelings: T[]): T[] {
  return [...fuelings].sort((a, b) => {
    if (a.kmCurrent !== b.kmCurrent) return a.kmCurrent - b.kmCurrent;
    const dateCompare = (a.date || "").localeCompare(b.date || "");
    if (dateCompare !== 0) return dateCompare;
    return (a.id || "").localeCompare(b.id || "");
  });
}

export function getFuelingOriginalTotalValue(fueling: {
  totalValue: number;
  originalTotalValue?: number | null;
}) {
  return round2(fueling.originalTotalValue ?? fueling.totalValue);
}

export function calculateFuelingPricePerLiter(totalValue: number, liters: number) {
  if (!Number.isFinite(totalValue) || !Number.isFinite(liters) || liters <= 0) {
    return 0;
  }

  return round2(totalValue / liters);
}

function getTripStartKmFromTrip(trip: Pick<Trip, "fuelings" | "freights">) {
  const checkpoints = [
    ...trip.fuelings.map((fueling) => fueling.kmCurrent),
    ...trip.freights
      .filter((freight) => freight.status === "in_progress" || freight.status === "completed")
      .map((freight) => freight.kmInitial),
  ].filter((km): km is number => Number.isFinite(km) && km >= 0);

  if (checkpoints.length === 0) return null;
  return Math.min(...checkpoints);
}

export function buildTripStartKmMap(trips: Trip[]) {
  const entries = trips
    .map((trip) => ({ tripId: trip.id, startKm: getTripStartKmFromTrip(trip) }))
    .filter((entry): entry is { tripId: string; startKm: number } => entry.startKm != null);

  return new Map(entries.map((entry) => [entry.tripId, entry.startKm]));
}

/**
 * Litros de cada trecho fechado: do último tanque cheio (exclusive)
 * até o fechamento (inclusive), somando os parciais do meio. É esse
 * total que a média divide — ignorar o parcial inflava o km/l.
 */
export function computeSegmentLitersById(
  fuelings: Array<Pick<FuelingPersistenceRecord, "id" | "liters" | "kmCurrent" | "fullTank" | "date">>,
): Map<string, number> {
  const result = new Map<string, number>();
  let segmentLiters = 0;
  let hasBase = false;
  for (const fueling of sortFuelingsByTimeline(fuelings)) {
    if (hasBase) segmentLiters = round2(segmentLiters + Math.max(fueling.liters, 0));
    if (fueling.fullTank) {
      result.set(fueling.id, hasBase ? segmentLiters : 0);
      segmentLiters = 0;
      hasBase = true;
    }
  }
  return result;
}

/**
 * Parcial só foi contado na média quando existe um ciclo válido:
 * tanque cheio antes dele (base) e fechamento depois com média
 * gravada. Parcial antes do primeiro cheio (Marco Zero) não entrou
 * em média nenhuma, mesmo com um cheio posterior.
 */
export function isPartialCountedInClosedCycle(
  partial: Pick<FuelingPersistenceRecord, "id" | "kmCurrent" | "date">,
  vehicleFuelings: Array<
    Pick<FuelingPersistenceRecord, "id" | "kmCurrent" | "date" | "fullTank"> & {
      average?: number;
    }
  >,
): boolean {
  const ordered = sortFuelingsByTimeline(vehicleFuelings);
  const index = ordered.findIndex((fueling) => fueling.id === partial.id);
  if (index < 0) return false;
  const hasBase = ordered
    .slice(0, index)
    .some((fueling) => fueling.fullTank);
  if (!hasBase) return false;
  return ordered
    .slice(index + 1)
    .some((fueling) => fueling.fullTank && (fueling.average ?? 0) > 0);
}

interface SegmentAllocation {
  /** Parte do custo do trecho que fica na viagem do fechamento (pode ser 0). */
  closingShare: number;
  rateioExpenses: FuelingRateioExpense[];
}

/**
 * Rateia o custo acumulado do trecho (parciais + fechamento) pelo km
 * rodado em cada viagem entre o tanque cheio anterior e o fechamento.
 * Viagem do fechamento sem intervalo próprio (ex.: sem frete, início =
 * km do fechamento) fica com 0 e o custo vai pras anteriores uma vez
 * só — nunca os dois.
 */
function allocateSegmentAcrossTrips(params: {
  closing: FuelingPersistenceRecord;
  segmentValue: number;
  previousFullTank: FuelingPersistenceRecord;
  segmentTripIds: string[];
  tripStartKmMap: Map<string, number>;
}): SegmentAllocation | null {
  const { closing, previousFullTank } = params;
  const distanceTotal = closing.kmCurrent - previousFullTank.kmCurrent;
  if (params.segmentValue <= 0 || distanceTotal <= 0) return null;

  const currentTripStartKm =
    params.tripStartKmMap.get(closing.tripId) ?? closing.kmCurrent;
  const crossesTrips =
    previousFullTank.tripId !== closing.tripId ||
    params.segmentTripIds.some((tripId) => tripId !== closing.tripId);
  if (!crossesTrips) return null;
  if (previousFullTank.kmCurrent >= currentTripStartKm && previousFullTank.tripId !== closing.tripId) {
    // Viagem atual já tinha começado antes do marco: início não é
    // confiável pra fatiar; não rateia em vez de chutar.
    return null;
  }

  const checkpointEntries = Array.from(params.tripStartKmMap.entries())
    .map(([tripId, startKm]) => ({ tripId, startKm }))
    .filter((entry) => entry.startKm <= closing.kmCurrent);
  if (!checkpointEntries.some((entry) => entry.tripId === closing.tripId)) {
    checkpointEntries.push({ tripId: closing.tripId, startKm: currentTripStartKm });
  }
  if (!checkpointEntries.some((entry) => entry.tripId === previousFullTank.tripId)) {
    checkpointEntries.push({
      tripId: previousFullTank.tripId,
      startKm: previousFullTank.kmCurrent,
    });
  }

  const checkpoints = checkpointEntries
    .sort((a, b) => a.startKm - b.startKm || a.tripId.localeCompare(b.tripId))
    .filter((entry, index, list) => index === list.findIndex((c) => c.tripId === entry.tripId));

  const kmByTrip = new Map<string, number>();
  for (let index = 0; index < checkpoints.length; index += 1) {
    const checkpoint = checkpoints[index];
    const nextStartKm = checkpoints[index + 1]?.startKm ?? closing.kmCurrent;
    const intervalStart = Math.max(previousFullTank.kmCurrent, checkpoint.startKm);
    const intervalEnd = Math.min(closing.kmCurrent, nextStartKm);
    if (intervalEnd <= intervalStart) continue;
    kmByTrip.set(
      checkpoint.tripId,
      round2((kmByTrip.get(checkpoint.tripId) || 0) + (intervalEnd - intervalStart)),
    );
  }

  const totalKm = Array.from(kmByTrip.values()).reduce((sum, v) => sum + v, 0);
  if (totalKm <= 0) return null;

  const allocations = Array.from(kmByTrip.entries())
    .filter(([, km]) => km > 0)
    .map(([tripId, km]) => ({
      tripId,
      km,
      value: round2((km / totalKm) * params.segmentValue),
    }));
  const allocatedSum = allocations.reduce((sum, item) => sum + item.value, 0);
  const roundingDelta = round2(params.segmentValue - allocatedSum);
  if (roundingDelta !== 0 && allocations.length > 0) {
    const target =
      allocations.find((item) => item.tripId === closing.tripId) ??
      allocations.reduce((a, b) => (b.value > a.value ? b : a), allocations[0]);
    target.value = round2(target.value + roundingDelta);
  }

  const closingShare = round2(
    allocations.find((item) => item.tripId === closing.tripId)?.value ?? 0,
  );
  const rateioExpenses = allocations
    .filter((item) => item.tripId !== closing.tripId && item.value > 0)
    .map((item) => ({
      tripId: item.tripId,
      value: item.value,
      date: closing.date,
      description: "Parte do combustível deste trecho foi usada nesta viagem.",
      sourceFuelingId: closing.id,
    }));

  if (rateioExpenses.length === 0) return null;
  return { closingShare, rateioExpenses };
}

export function buildFuelingFinancialPlan(params: {
  fuelings: FuelingPersistenceRecord[];
  tripStartKmMap: Map<string, number>;
}): FuelingComputedState[] {
  const orderedFuelings = sortFuelingsByTimeline(params.fuelings).map((fueling) => ({
    ...fueling,
    totalValue: getFuelingOriginalTotalValue(fueling),
  }));

  const computed: FuelingComputedState[] = [];
  let previousFullTank: FuelingPersistenceRecord | null = null;
  // Trecho aberto: abastecimentos depois do último tanque cheio.
  let segment: Array<{ record: FuelingPersistenceRecord; index: number }> = [];

  orderedFuelings.forEach((fueling, index) => {
    const totalInvoiceValue = getFuelingOriginalTotalValue(fueling);
    const pricePerLiter = calculateFuelingPricePerLiter(totalInvoiceValue, fueling.liters);

    const entry: FuelingComputedState = {
      id: fueling.id,
      effectiveTripValue: totalInvoiceValue,
      allocatedValue: null,
      originalTotalValue: null,
      average: 0,
      pricePerLiter,
      segmentLiters: 0,
      rateioExpenses: [],
    };
    computed.push(entry);

    if (!previousFullTank) {
      if (fueling.fullTank) previousFullTank = fueling;
      return;
    }

    segment.push({ record: fueling, index });
    if (!fueling.fullTank) return;

    // Fechamento: média e custo usam o trecho inteiro (parciais +
    // fechamento), não só a nota do fechamento.
    const segmentLiters = round2(
      segment.reduce((sum, item) => sum + Math.max(item.record.liters, 0), 0),
    );
    const segmentValue = round2(
      segment.reduce(
        (sum, item) => sum + getFuelingOriginalTotalValue(item.record),
        0,
      ),
    );
    const distance = fueling.kmCurrent - previousFullTank.kmCurrent;
    entry.segmentLiters = segmentLiters;
    entry.average =
      segmentLiters > 0 && distance > 0
        ? round2(distance / segmentLiters)
        : 0;

    const allocation = allocateSegmentAcrossTrips({
      closing: fueling,
      segmentValue,
      previousFullTank,
      segmentTripIds: segment.map((item) => item.record.tripId),
      tripStartKmMap: params.tripStartKmMap,
    });
    if (allocation) {
      // O custo do trecho entra uma vez: parte na viagem do
      // fechamento (pode ser 0), resto como rateio nas anteriores.
      // Parciais do trecho zeram aqui (original preservado) pra não
      // duplicar com o rateio.
      for (const item of segment) {
        const target = computed[item.index];
        target.allocatedValue = 0;
        target.originalTotalValue = getFuelingOriginalTotalValue(item.record);
        target.effectiveTripValue = 0;
      }
      entry.effectiveTripValue = allocation.closingShare;
      entry.allocatedValue = allocation.closingShare;
      entry.originalTotalValue = totalInvoiceValue;
      entry.rateioExpenses = allocation.rateioExpenses;
    }

    previousFullTank = fueling;
    segment = [];
  });

  return computed;
}

export function getWeightedTripAverageConsumption(
  fuelings: Array<
    Pick<FuelingPersistenceRecord, "liters" | "fullTank"> & {
      average: number;
      segmentLiters?: number;
    }
  >,
) {
  const validFuelings = fuelings
    .filter((fueling) => fueling.fullTank && fueling.average > 0)
    .map((fueling) => ({
      average: fueling.average,
      // Peso é o litro do trecho inteiro, não só o do fechamento.
      liters:
        fueling.segmentLiters && fueling.segmentLiters > 0
          ? fueling.segmentLiters
          : fueling.liters,
    }))
    .filter((fueling) => fueling.liters > 0);
  if (validFuelings.length === 0) return 0;

  const totalLiters = validFuelings.reduce((sum, fueling) => sum + fueling.liters, 0);
  if (totalLiters <= 0) return 0;

  const totalKm = validFuelings.reduce(
    (sum, fueling) => sum + fueling.average * fueling.liters,
    0,
  );
  return round2(totalKm / totalLiters);
}

// Ferramentas determinísticas do Bino: simulação de frete e edição
// de lote. Funções puras, sem rede e sem gravação — quem chama decide
// o que fazer com o resultado. Número de dinheiro nunca sai do modelo:
// sai daqui, com a premissa de cada entrada nomeada.

export type SimulationAverageSource = "real" | "informada" | "assumida";
export type SimulationCommissionSource =
  | "real"
  | "informada"
  | "zero_assumido";
export type SimulationTollSource = "informado" | "zero_assumido";

/** Campos que o modelo extrai da fala; ausência continua null. */
export interface BinoStructuredSimulation {
  freightValue: number | null;
  distanceKm: number | null;
  tollValue: number | null;
  dieselPrice: number | null;
  averageKmPerLiter: number | null;
  commissionPercent: number | null;
  /** Campo presente, mas impossível; nunca substituído por padrão. */
  invalidFields?: string[];
}

export interface SimulateFreightInput {
  freightValue: number;
  distanceKm: number;
  dieselPrice: number;
  tollValue?: number | null;
  tollSource?: SimulationTollSource;
  averageKmPerLiter: number;
  averageSource?: SimulationAverageSource;
  commissionPercent?: number | null;
  commissionSource?: SimulationCommissionSource;
}

export interface FreightSimulation {
  freightValue: number;
  distanceKm: number;
  dieselPrice: number;
  tollValue: number;
  tollSource: SimulationTollSource;
  averageKmPerLiter: number;
  averageSource: SimulationAverageSource;
  commissionPercent: number;
  commissionSource: SimulationCommissionSource;
  dieselLiters: number;
  dieselCost: number;
  commissionValue: number;
  totalCosts: number;
  netValue: number;
  grossPerKm: number;
  costPerKm: number;
  netPerKm: number;
  marginPercent: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function isPositive(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) &&
    value > 0 && value <= max;
}

function isNonNegative(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) &&
    value >= 0 && value <= max;
}

/**
 * Conta fechada da simulação. Devolve null com entrada impossível em
 * vez de chutar: faltando premissa, quem chama pergunta. Os custos
 * exibidos são os arredondados, e o líquido fecha com eles.
 */
export function simulateFreight(
  input: SimulateFreightInput,
): FreightSimulation | null {
  if (
    !isPositive(input.freightValue, 1_000_000) ||
    !isPositive(input.distanceKm, 100_000) ||
    !isPositive(input.dieselPrice, 100) ||
    !isPositive(input.averageKmPerLiter, 20)
  ) {
    return null;
  }
  const tollValue = input.tollValue ?? 0;
  const commissionPercent = input.commissionPercent ?? 0;
  if (
    !isNonNegative(tollValue, 1_000_000) ||
    !isNonNegative(commissionPercent, 100)
  ) {
    return null;
  }

  const freightValue = round2(input.freightValue);
  const distanceKm = round2(input.distanceKm);
  const dieselPrice = round3(input.dieselPrice);
  const averageKmPerLiter = round3(input.averageKmPerLiter);
  if (
    freightValue <= 0 || distanceKm <= 0 || dieselPrice <= 0 ||
    averageKmPerLiter <= 0
  ) {
    return null;
  }

  const dieselLiters = round2(distanceKm / averageKmPerLiter);
  const dieselCost = round2(
    (distanceKm / averageKmPerLiter) * dieselPrice,
  );
  const commissionValue = round2(
    freightValue * (round2(commissionPercent) / 100),
  );
  const toll = round2(tollValue);
  const totalCosts = round2(dieselCost + toll + commissionValue);
  const netValue = round2(freightValue - totalCosts);

  return {
    freightValue,
    distanceKm,
    dieselPrice,
    tollValue: toll,
    tollSource: input.tollSource ??
      (input.tollValue === null || input.tollValue === undefined
        ? "zero_assumido"
        : "informado"),
    averageKmPerLiter,
    averageSource: input.averageSource ?? "informada",
    commissionPercent: round2(commissionPercent),
    commissionSource: input.commissionSource ??
      (input.commissionPercent === null ||
          input.commissionPercent === undefined
        ? "zero_assumido"
        : "informada"),
    dieselLiters,
    dieselCost,
    commissionValue,
    totalCosts,
    netValue,
    grossPerKm: round2(freightValue / distanceKm),
    costPerKm: round2(totalCosts / distanceKm),
    netPerKm: round2(netValue / distanceKm),
    marginPercent: round2((netValue / freightValue) * 100),
  };
}

function formatBRL(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value).replace(/\u00a0/g, " ");
}

function formatNumber(
  value: number,
  fractionDigits = 2,
  maxFractionDigits = fractionDigits,
): string {
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: maxFractionDigits,
  });
}

function formatDieselPrice(value: number): string {
  return `R$ ${formatNumber(value, 2, 3)}`;
}

function averageSourceLabel(source: SimulationAverageSource): string {
  switch (source) {
    case "real":
      return "sua média real calculada";
    case "assumida":
      return "média assumida nesta simulação";
    default:
      return "média informada por você";
  }
}

function commissionSourceLabel(source: SimulationCommissionSource): string {
  switch (source) {
    case "real":
      return "sua comissão padrão cadastrada";
    case "zero_assumido":
      return "comissão assumida como zero, porque você não informou";
    default:
      return "comissão informada por você";
  }
}

/**
 * Resposta honesta da simulação: cada premissa diz de onde veio —
 * média real, informada ou assumida; comissão real, informada ou
 * zero assumido; pedágio informado ou zero assumido.
 */
export function formatSimulationReply(
  simulation: FreightSimulation,
): string {
  const tollLabel = simulation.tollSource === "informado"
    ? "pedágio informado por você"
    : "pedágio assumido como zero, porque você não informou";
  const netLine = simulation.netValue >= 0
    ? `Sobram ${formatBRL(simulation.netValue)}, ou ${
      formatBRL(simulation.netPerKm)
    } por km, com margem de ${
      formatNumber(simulation.marginPercent)
    }% sobre o frete.`
    : `Faltam ${
      formatBRL(Math.abs(simulation.netValue))
    } para fechar a conta, ou ${
      formatBRL(Math.abs(simulation.netPerKm))
    } por km, com margem de ${
      formatNumber(simulation.marginPercent)
    }% sobre o frete.`;
  return [
    `Simulação do frete de ${formatBRL(simulation.freightValue)} em ${
      formatNumber(simulation.distanceKm, 0)
    } km:`,
    `- Diesel: ${formatNumber(simulation.dieselLiters)} litros a ${
      formatDieselPrice(simulation.dieselPrice)
    } por litro = ${formatBRL(simulation.dieselCost)}. Média usada: ${
      formatNumber(simulation.averageKmPerLiter, 2, 3)
    } km/L (${averageSourceLabel(simulation.averageSource)}).`,
    `- Pedágio: ${formatBRL(simulation.tollValue)} (${tollLabel}).`,
    `- Comissão: ${formatNumber(simulation.commissionPercent)}% = ${
      formatBRL(simulation.commissionValue)
    } (${commissionSourceLabel(simulation.commissionSource)}).`,
    `- Custo total estimado: ${formatBRL(simulation.totalCosts)}, ou ${
      formatBRL(simulation.costPerKm)
    } por km. O frete paga ${formatBRL(simulation.grossPerKm)} por km.`,
    netLine,
    "É só uma simulação: nada foi lançado.",
  ].join("\n");
}

export type SimulationMissingField =
  | "freightValue"
  | "distanceKm"
  | "dieselPrice"
  | "averageKmPerLiter";

export type ResolveSimulationResult =
  | { ok: true; simulation: FreightSimulation; reply: string }
  | { ok: false; missing: SimulationMissingField[]; question: string };

const MISSING_LABELS: Record<SimulationMissingField, string> = {
  freightValue: "o valor do frete",
  distanceKm: "a distância em km",
  dieselPrice: "o preço do diesel por litro",
  averageKmPerLiter: "a média do caminhão em km/L",
};

function joinLabels(labels: string[]): string {
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} e ${labels[labels.length - 1]}`;
}

/**
 * Fecha a simulação com o que o motorista informou e, só onde ele
 * não informou, com a média e a comissão reais do contexto vivo.
 * Pedágio e comissão ausentes viram zero assumido e declarado na
 * resposta; frete, distância, preço do diesel e média sem fonte
 * real viram pergunta — nunca chute.
 */
export function resolveFreightSimulation(
  simulation: BinoStructuredSimulation | null | undefined,
  defaults: {
    averageKmPerLiter?: number | null;
    commissionPercent?: number | null;
  } = {},
): ResolveSimulationResult {
  const informed = simulation ?? {
    freightValue: null,
    distanceKm: null,
    tollValue: null,
    dieselPrice: null,
    averageKmPerLiter: null,
    commissionPercent: null,
  };

  if (informed.invalidFields?.length) {
    const labels: Record<string, string> = {
      freightValue: "o valor do frete",
      distanceKm: "a distância em km",
      tollValue: "o valor do pedágio",
      dieselPrice: "o preço do diesel por litro",
      averageKmPerLiter: "a média do caminhão em km/L",
      commissionPercent: "o percentual de comissão",
    };
    const invalid = informed.invalidFields.map((field) =>
      labels[field] ?? "um número da simulação"
    );
    return {
      ok: false,
      missing: [],
      question: `Não consegui usar ${joinLabels(invalid)} do jeito que veio. Confere esse número e me fala de novo, porque eu não vou trocar por outro valor.`,
    };
  }
  const averageKmPerLiter = informed.averageKmPerLiter ??
    defaults.averageKmPerLiter ?? null;
  const missing: SimulationMissingField[] = [];
  if (!isPositive(informed.freightValue, 1_000_000)) {
    missing.push("freightValue");
  }
  if (!isPositive(informed.distanceKm, 100_000)) missing.push("distanceKm");
  if (!isPositive(informed.dieselPrice, 100)) missing.push("dieselPrice");
  if (!isPositive(averageKmPerLiter, 20)) {
    missing.push("averageKmPerLiter");
  }
  if (missing.length > 0) {
    return {
      ok: false,
      missing,
      question: `Pra simular sem chutar, me fala ${
        joinLabels(missing.map((field) => MISSING_LABELS[field]))
      }.`,
    };
  }

  if (
    informed.commissionPercent === null &&
    defaults.commissionPercent !== null &&
    defaults.commissionPercent !== undefined &&
    !isNonNegative(defaults.commissionPercent, 100)
  ) {
    return {
      ok: false,
      missing: [],
      question:
        "A comissão padrão cadastrada está fora do limite que eu consigo usar. Confere esse percentual e me fala quanto devo usar nesta simulação.",
    };
  }
  const commissionPercent = informed.commissionPercent ??
    defaults.commissionPercent ?? null;
  const result = simulateFreight({
    freightValue: informed.freightValue as number,
    distanceKm: informed.distanceKm as number,
    dieselPrice: informed.dieselPrice as number,
    tollValue: informed.tollValue,
    tollSource: informed.tollValue === null ? "zero_assumido" : "informado",
    averageKmPerLiter: averageKmPerLiter as number,
    averageSource: informed.averageKmPerLiter !== null ? "informada" : "real",
    commissionPercent,
    commissionSource: informed.commissionPercent !== null
      ? "informada"
      : defaults.commissionPercent !== null &&
          defaults.commissionPercent !== undefined
      ? "real"
      : "zero_assumido",
  });
  if (!result) {
    // Entrada fora do limite lançável: pergunta de novo sem inventar.
    return {
      ok: false,
      missing: [],
      question:
        "Algum número dessa simulação veio fora do que eu consigo calcular. Confere o valor do frete, a distância e o preço do diesel e me fala de novo.",
    };
  }
  return { ok: true, simulation: result, reply: formatSimulationReply(result) };
}

// ---------------------------------------------------------------------------
// Lote de lançamentos (cartão com 2 a 5 itens da mesma viagem)
// ---------------------------------------------------------------------------

export interface BatchProposalItem {
  idempotencyKey: string;
  tripId: string;
  tripLabel: string;
  value: number;
}

export interface BatchProposal<TItem extends BatchProposalItem> {
  idempotencyKey: string;
  tripId: string;
  tripLabel: string;
  version: number;
  items: TItem[];
}

export const BINO_BATCH_MAX_ITEMS = 5;

/**
 * Corrige o valor de um item do lote: os demais itens ficam
 * exatamente como estavam, o item corrigido é uma cópia e a versão
 * sobe. Índice fora do lote ou valor impossível devolve null.
 */
export function editBatchItem<TItem extends BatchProposalItem>(
  batch: BatchProposal<TItem>,
  index: number,
  value: number,
): BatchProposal<TItem> | null {
  if (
    !Number.isInteger(index) || index < 0 || index >= batch.items.length ||
    !isPositive(value, 1_000_000) || round2(value) <= 0 ||
    !Number.isSafeInteger(batch.version) || batch.version < 1
  ) {
    return null;
  }
  return {
    ...batch,
    version: batch.version + 1,
    items: batch.items.map((item, itemIndex) =>
      itemIndex === index ? { ...item, value: round2(value) } : item
    ),
  };
}

export interface BatchCorrection {
  /** Índice zero-based do item no lote. */
  index: number;
  /** Número do item como o motorista fala (1 = primeiro). */
  itemNumber: number;
  value: number;
}

const ORDINAL_WORDS: Record<string, number> = {
  primeiro: 1,
  primeira: 1,
  segundo: 2,
  segunda: 2,
  terceiro: 3,
  terceira: 3,
  quarto: 4,
  quarta: 4,
  quinto: 5,
  quinta: 5,
};

function parseCorrectionValue(raw: string): number | null {
  const token = raw.trim();
  let value: number;
  if (token.includes(",")) {
    value = Number(token.replace(/\./g, "").replace(",", "."));
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(token)) {
    value = Number(token.replace(/\./g, ""));
  } else {
    value = Number(token);
  }
  if (!Number.isFinite(value) || value <= 0 || value > 1_000_000) {
    return null;
  }
  const rounded = round2(value);
  return rounded > 0 ? rounded : null;
}

function normalizeCorrectionText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Correção simples de item do lote na conversa: "corrige o item 2
 * para 50", "item 2 é 50 reais", "o segundo item ficou 50,50".
 * Fora desse formato devolve null e a conversa segue normal.
 */
export function parseBatchCorrection(text: string): BatchCorrection | null {
  const normalized = normalizeCorrectionText(text).replace(/\s+/g, " ").trim();
  const valuePattern =
    "(?:r\\$\\s*)?(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)\\s*(?:reais|real)?";
  const itemPattern =
    "(?:item\\s*(\\d{1,2})|(primeiro|primeira|segundo|segunda|terceiro|terceira|quarto|quarta|quinto|quinta)\\s+item)";
  const patterns = [
    new RegExp(
      `\\b(?:corrige|corrigir|ajusta|ajustar|muda|mudar|troca|trocar|altera|alterar)\\s+(?:o\\s+|a\\s+)?${itemPattern}\\s+(?:para|pra|por|para\\s+o\\s+valor\\s+de)\\s+${valuePattern}(?!(?:\\d|[.,]\\d))`,
    ),
    new RegExp(
      `\\b(?:o\\s+|a\\s+)?${itemPattern}\\s+(?:e|eh|era|ficou|vale|foi)\\s+${valuePattern}(?!(?:\\d|[.,]\\d))`,
    ),
  ];
  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (!match) continue;
    const itemNumber = match[1] ? Number(match[1]) : ORDINAL_WORDS[match[2]];
    const value = parseCorrectionValue(match[3]);
    if (!itemNumber || itemNumber < 1 || value === null) return null;
    return { index: itemNumber - 1, itemNumber, value };
  }
  return null;
}

// Contexto vivo do Bino: snapshot compacto, calculado por código e
// compartilhado entre aplicativo e WhatsApp. O modelo recebe somente
// números já fechados aqui; nunca calcula saldo, comissão ou média.

import { sanitizeText } from "./rules.ts";
import {
  BINO_TIME_ZONE,
  formatDateKeyBR,
  formatSaoPauloDayMonth,
  saoPauloDateKey,
  todaySaoPaulo,
} from "./dates.ts";
import type { BinoHistoryMessage } from "./persona.ts";
import type { BinoPendingAction } from "./conversation.ts";

export interface LiveProfileRow {
  display_name?: string | null;
}

export interface LiveVehicleRow {
  id?: string;
  brand?: string | null;
  model?: string | null;
  year?: number | string | null;
  current_km?: number | string | null;
  operation_profile?: string | null;
  driver_bond?: string | null;
  default_commission_percent?: number | string | null;
  // Placa nunca é lida nem entra no snapshot.
}

export interface LiveTripRow {
  id: string;
  vehicle_id?: string | null;
  status?: string;
  estimated_distance?: number | string | null;
  created_at?: string | null;
}

export interface LiveFreightRow {
  status?: string | null;
  km_initial?: number | string | null;
  km_final?: number | string | null;
  origin?: string | null;
  destination?: string | null;
  gross_value?: number | string | null;
  commission_value?: number | string | null;
  date?: string | null;
  created_at?: string | null;
}

export interface LiveExpenseRow {
  category?: string | null;
  description?: string | null;
  value?: number | string | null;
  date?: string | null;
  created_at?: string | null;
}

export interface LiveFuelingRow {
  id?: string | null;
  station?: string | null;
  total_value?: number | string | null;
  allocated_value?: number | string | null;
  liters?: number | string | null;
  average?: number | string | null;
  full_tank?: boolean | null;
  km_current?: number | string | null;
  date?: string | null;
  created_at?: string | null;
}

export interface LiveMaintenanceRow {
  service_name?: string | null;
  last_change_km?: number | string | null;
  interval_km?: number | string | null;
}

export interface LiveContextInput {
  profile?: LiveProfileRow | null;
  vehicle?: LiveVehicleRow | null;
  multipleVehicles?: boolean;
  trip?: LiveTripRow | null;
  freights?: LiveFreightRow[];
  expenses?: LiveExpenseRow[];
  fuelings?: LiveFuelingRow[];
  maintenance?: LiveMaintenanceRow[];
  vehicleFuelings?: LiveFuelingRow[];
  personalExpensesTotal?: number;
  pendingAction?: BinoPendingAction | null;
  history?: BinoHistoryMessage[];
}

export interface LiveLaunch {
  kind: "frete" | "despesa" | "abastecimento";
  label: string;
  value: number;
  date: string | null;
}

export interface LiveContextSnapshot {
  displayName: string | null;
  operation: {
    profile: string | null;
    label: string;
    driverBond: string | null;
    commissionPercent: number | null;
  };
  vehicle: {
    label: string;
    currentKm: number | null;
    averageKmPerLiter: number | null;
  } | null;
  multipleVehicles: boolean;
  trip: {
    label: string;
    freightsCount: number;
    plannedFreightsCount: number;
    freightsTotal: number;
    commissionsTotal: number;
    expensesCount: number;
    expensesTotal: number;
    expensesByCategory: Array<{ category: string; total: number }>;
    fuelingsCount: number;
    fuelingsTotal: number;
    litersTotal: number;
    balance: number;
    averageKmPerLiter: number | null;
    distanceKm: number | null;
    distanceSource: "rodada" | "estimada" | null;
    costPerKm: number | null;
    personalExpensesTotal: number;
  } | null;
  lastLaunches: LiveLaunch[];
  maintenance: Array<{
    serviceName: string;
    nextKm: number | null;
    remainingKm: number | null;
    intervalKm: number | null;
  }>;
  pendingAction: {
    actionType: string;
    channel: string;
    expiresAt: string;
  } | null;
  history: BinoHistoryMessage[];
}

function num(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clean(value: string | null | undefined, max = 120): string | null {
  if (!value) return null;
  const text = sanitizeText(value).text.replace(/\s+/g, " ").trim().slice(0, max);
  return text || null;
}

function operationLabel(profile: string | null): string {
  switch (profile) {
    case "commissioned_driver":
      return "motorista comissionado";
    case "owner_with_driver":
      return "dono com motorista";
    case "custom":
      return "perfil de operação personalizado";
    case "driver_owner":
      return "autônomo dono do caminhão";
    default:
      return "perfil de operação não informado";
  }
}

function tripLabel(trip: LiveTripRow, freights: LiveFreightRow[]): string {
  const operational = freights.filter((freight) => freight.status !== "planned");
  const last = operational[operational.length - 1];
  const origin = clean(last?.origin, 60);
  const destination = clean(last?.destination, 60);
  if (origin && destination) return `${origin} → ${destination}`;
  const created = formatSaoPauloDayMonth(trip.created_at);
  if (created) return `Viagem aberta desde ${created}`;
  return "Viagem aberta";
}

function weightedAverage(fuelings: LiveFuelingRow[]): number | null {
  const ordered = [...fuelings].sort((a, b) => {
    const km = num(a.km_current) - num(b.km_current);
    if (km !== 0) return km;
    const date = (a.date ?? "").localeCompare(b.date ?? "");
    if (date !== 0) return date;
    return (a.id ?? "").localeCompare(b.id ?? "");
  });
  // Mesma regra do aplicativo: parcial antes do primeiro tanque cheio
  // é marco zero e não entra em média nenhuma.
  let hasBase = false;
  let segmentLiters = 0;
  let weighted = 0;
  let weight = 0;
  for (const fueling of ordered) {
    if (hasBase) segmentLiters += num(fueling.liters);
    if (fueling.full_tank === true) {
      // Primeiro tanque cheio do recorte com média gravada válida já
      // fechou um ciclo do veículo: pesa pelos próprios litros.
      const segment = hasBase ? segmentLiters : num(fueling.liters);
      if (num(fueling.average) > 0 && segment > 0) {
        weighted += num(fueling.average) * segment;
        weight += segment;
      }
      segmentLiters = 0;
      hasBase = true;
    }
  }
  return weight > 0 ? round2(weighted / weight) : null;
}

export function buildLiveContextSnapshot(
  input: LiveContextInput,
): LiveContextSnapshot {
  const freights = input.freights ?? [];
  const expenses = input.expenses ?? [];
  const fuelings = input.fuelings ?? [];
  const operational = freights.filter((freight) => freight.status !== "planned");
  const planned = freights.filter((freight) => freight.status === "planned");

  const freightsTotal = round2(
    operational.reduce((sum, freight) => sum + num(freight.gross_value), 0),
  );
  const commissionsTotal = round2(
    operational.reduce((sum, freight) => sum + num(freight.commission_value), 0),
  );
  const expensesTotal = round2(
    expenses.reduce((sum, expense) => sum + num(expense.value), 0),
  );
  const fuelingsTotal = round2(
    fuelings.reduce(
      (sum, fueling) => sum + num(fueling.allocated_value ?? fueling.total_value),
      0,
    ),
  );
  const byCategory = new Map<string, number>();
  for (const expense of expenses) {
    const category = clean(expense.category, 40) ?? "outros";
    byCategory.set(category, round2((byCategory.get(category) ?? 0) + num(expense.value)));
  }

  const launches: Array<LiveLaunch & { sortKey: string }> = [
    ...operational.map((freight) => ({
      kind: "frete" as const,
      label: clean(
        [freight.origin, freight.destination].filter(Boolean).join(" → "),
        100,
      ) ?? "Frete",
      value: round2(num(freight.gross_value)),
      date: saoPauloDateKey(freight.date ?? freight.created_at),
      sortKey: freight.created_at ?? freight.date ?? "",
    })),
    ...expenses.map((expense) => ({
      kind: "despesa" as const,
      label: clean(expense.description, 100) ?? clean(expense.category, 40) ?? "Despesa",
      value: round2(num(expense.value)),
      date: saoPauloDateKey(expense.date ?? expense.created_at),
      sortKey: expense.created_at ?? expense.date ?? "",
    })),
    ...fuelings.map((fueling) => ({
      kind: "abastecimento" as const,
      label: clean(fueling.station, 100) ?? "Abastecimento",
      value: round2(num(fueling.allocated_value ?? fueling.total_value)),
      date: saoPauloDateKey(fueling.date ?? fueling.created_at),
      sortKey: fueling.created_at ?? fueling.date ?? "",
    })),
  ];

  const vehicle = input.vehicle
    ? {
      label: clean(
        [input.vehicle.brand, input.vehicle.model, input.vehicle.year]
          .filter((part) => part !== null && part !== undefined && part !== "")
          .join(" "),
        80,
      ) ?? "Caminhão cadastrado",
      currentKm: num(input.vehicle.current_km) > 0
        ? Math.round(num(input.vehicle.current_km))
        : null,
      averageKmPerLiter: weightedAverage(
        input.vehicleFuelings ?? fuelings,
      ),
    }
    : null;

  const checkpoints = [
    ...operational.map((freight) => num(freight.km_initial)),
    ...operational.map((freight) => num(freight.km_final)),
    ...fuelings.map((fueling) => num(fueling.km_current)),
  ].filter((km) => km > 0);
  const vehicleKm = num(input.vehicle?.current_km);
  if (vehicleKm > 0 && checkpoints.length > 0 && vehicleKm > Math.min(...checkpoints)) {
    checkpoints.push(vehicleKm);
  }
  let distanceKm: number | null = null;
  let distanceSource: "rodada" | "estimada" | null = null;
  if (checkpoints.length >= 2) {
    const rodada = Math.max(...checkpoints) - Math.min(...checkpoints);
    if (rodada > 0) {
      distanceKm = round2(rodada);
      distanceSource = "rodada";
    }
  }
  if (distanceKm === null && num(input.trip?.estimated_distance) > 0) {
    distanceKm = round2(num(input.trip?.estimated_distance));
    distanceSource = "estimada";
  }
  const maintenance = (input.maintenance ?? []).slice(0, 8).flatMap((service) => {
    const serviceName = clean(service.service_name, 80);
    if (!serviceName) return [];
    const nextKmRaw = num(service.last_change_km) + num(service.interval_km);
    const nextKm = nextKmRaw > 0 ? Math.round(nextKmRaw) : null;
    return [{
      serviceName,
      nextKm,
      remainingKm: nextKm !== null && vehicleKm > 0
        ? Math.round(nextKm - vehicleKm)
        : null,
      intervalKm: num(service.interval_km) > 0
        ? Math.round(num(service.interval_km))
        : null,
    }];
  });
  const commission = input.vehicle?.default_commission_percent;
  return {
    displayName: input.profile?.display_name?.includes("@")
      ? null
      : clean(input.profile?.display_name, 60),
    operation: {
      profile: clean(input.vehicle?.operation_profile, 40),
      label: operationLabel(clean(input.vehicle?.operation_profile, 40)),
      driverBond: clean(input.vehicle?.driver_bond, 40),
      commissionPercent: commission === null || commission === undefined
        ? null
        : round2(num(commission)),
    },
    vehicle,
    multipleVehicles: input.multipleVehicles === true,
    trip: input.trip
      ? {
        label: tripLabel(input.trip, freights),
        freightsCount: operational.length,
        plannedFreightsCount: planned.length,
        freightsTotal,
        commissionsTotal,
        expensesCount: expenses.length,
        expensesTotal,
        expensesByCategory: [...byCategory.entries()]
          .map(([category, total]) => ({ category, total }))
          .sort((a, b) => b.total - a.total),
        fuelingsCount: fuelings.length,
        fuelingsTotal,
        litersTotal: round2(
          fuelings.reduce((sum, fueling) => sum + num(fueling.liters), 0),
        ),
        balance: round2(
          freightsTotal - commissionsTotal - expensesTotal - fuelingsTotal,
        ),
        averageKmPerLiter: weightedAverage(input.vehicleFuelings ?? fuelings),
        distanceKm,
        distanceSource,
        costPerKm: distanceKm && expensesTotal + fuelingsTotal > 0
          ? round2((expensesTotal + fuelingsTotal) / distanceKm)
          : null,
        personalExpensesTotal: round2(input.personalExpensesTotal ?? 0),
      }
      : null,
    lastLaunches: launches
      .sort((a, b) => b.sortKey.localeCompare(a.sortKey))
      .slice(0, 5)
      .map(({ sortKey: _sortKey, ...launch }) => launch),
    maintenance,
    pendingAction: input.pendingAction
      ? {
        actionType: clean(input.pendingAction.action_type, 80) ?? "proposta",
        channel: input.pendingAction.channel,
        expiresAt: input.pendingAction.expires_at,
      }
      : null,
    history: (input.history ?? []).slice(-12).map((message) => ({
      role: message.role,
      text: sanitizeText(message.text).text.slice(0, 1000),
    })).filter((message) => message.text.trim().length > 0),
  };
}

function brl(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export function formatLiveContext(
  snapshot: LiveContextSnapshot,
  now: Date = new Date(),
): string {
  const today = todaySaoPaulo(now);
  const weekday = new Intl.DateTimeFormat("pt-BR", {
    timeZone: BINO_TIME_ZONE,
    weekday: "long",
  }).format(now);
  const lines = [
    "Dados reais do usuário — contexto vivo calculado pelo sistema. Use somente estes números e não recalcule por conta própria.",
    // Sem saber que dia é hoje o modelo inventava a data do
    // lançamento (prova do Passo 3). Hoje vai explícito, com dia
    // da semana, e a trava determinística confere no código.
    `- Hoje é ${weekday}, ${formatDateKeyBR(today)} (${today}), no fuso America/Sao_Paulo. Lançamento sem data dita, ou com agora, aqui ou hoje, é de hoje; ontem e anteontem voltam o dia certo a partir de hoje. Nunca invente outra data.`,
  ];
  if (snapshot.displayName) lines.push(`- Nome de exibição: ${snapshot.displayName}.`);
  lines.push(
    `- Operação: ${snapshot.operation.label}` +
      (snapshot.operation.commissionPercent !== null
        ? `, comissão padrão de ${snapshot.operation.commissionPercent.toLocaleString("pt-BR")}%.`
        : "."),
  );
  if (snapshot.vehicle) {
    lines.push(
      `- Veículo ativo: ${snapshot.vehicle.label}` +
        (snapshot.vehicle.currentKm
          ? `, quilômetro atual registrado de ${snapshot.vehicle.currentKm.toLocaleString("pt-BR")}. Esse número é histórico e nunca deve ser usado como quilômetro de um abastecimento novo.`
          : "."),
    );
  } else if (snapshot.multipleVehicles) {
    lines.push("- Há mais de um veículo e nenhum foi escolhido para este contexto.");
  }
  if (!snapshot.trip && snapshot.vehicle?.averageKmPerLiter !== null &&
    snapshot.vehicle?.averageKmPerLiter !== undefined) {
    lines.push(
      `- Média válida do veículo: ${snapshot.vehicle.averageKmPerLiter.toLocaleString("pt-BR")} km/L.`,
    );
  }
  if (!snapshot.trip) {
    lines.push("- Nenhuma viagem aberta neste contexto.");
  } else {
    const trip = snapshot.trip;
    lines.push(`- Viagem aberta: ${trip.label}.`);
    lines.push(
      `- Fretes operacionais: ${trip.freightsCount}, total ${brl(trip.freightsTotal)}; comissões ${brl(trip.commissionsTotal)}; fretes planejados: ${trip.plannedFreightsCount}.`,
    );
    lines.push(
      `- Despesas: ${trip.expensesCount}, total ${brl(trip.expensesTotal)}` +
        (trip.expensesByCategory.length
          ? ` (${trip.expensesByCategory.map((item) => `${item.category} ${brl(item.total)}`).join(", ")}).`
          : "."),
    );
    lines.push(
      `- Abastecimentos: ${trip.fuelingsCount}, total ${brl(trip.fuelingsTotal)}, litros ${trip.litersTotal.toLocaleString("pt-BR")}.`,
    );
    lines.push(`- Saldo calculado da viagem: ${brl(trip.balance)}.`);
    lines.push(
      trip.averageKmPerLiter !== null
        ? `- Média válida calculada: ${trip.averageKmPerLiter.toLocaleString("pt-BR")} km/L.`
        : "- Média de consumo: ainda não há fechamento válido para calcular.",
    );
    if (trip.costPerKm !== null && trip.distanceKm !== null) {
      lines.push(
        `- Custo por km calculado: ${brl(trip.costPerKm)} por km, sobre ${trip.distanceKm.toLocaleString("pt-BR")} km ${trip.distanceSource === "rodada" ? "rodados lançados" : "estimados de rota"}.`,
      );
    }
    if (trip.personalExpensesTotal > 0) {
      lines.push(
        `- Gastos pessoais fora do saldo da viagem: ${brl(trip.personalExpensesTotal)}.`,
      );
    }
  }
  for (const service of snapshot.maintenance) {
    if (service.remainingKm !== null && service.nextKm !== null) {
      lines.push(
        service.remainingKm >= 0
          ? `- Manutenção ${service.serviceName}: faltam ${service.remainingKm.toLocaleString("pt-BR")} km, próxima aos ${service.nextKm.toLocaleString("pt-BR")} km.`
          : `- Manutenção ${service.serviceName}: vencida há ${Math.abs(service.remainingKm).toLocaleString("pt-BR")} km, era aos ${service.nextKm.toLocaleString("pt-BR")} km.`,
      );
    } else if (service.intervalKm !== null) {
      lines.push(
        `- Manutenção ${service.serviceName}: a cada ${service.intervalKm.toLocaleString("pt-BR")} km.`,
      );
    }
  }
  if (snapshot.lastLaunches.length) {
    lines.push(
      `- Últimos lançamentos já contabilizados: ${snapshot.lastLaunches.map((launch) => `${launch.kind} ${launch.label} ${brl(launch.value)}${launch.date ? ` em ${launch.date}` : ""}`).join("; ")}.`,
    );
  }
  if (snapshot.pendingAction) {
    lines.push(
      `- Existe uma proposta pendente de ${snapshot.pendingAction.actionType}, criada no canal ${snapshot.pendingAction.channel}, válida até ${snapshot.pendingAction.expiresAt}.`,
    );
  }
  lines.push(
    "Se faltar um dado neste contexto, diga que não tem esse dado. Nunca invente número, quilômetro, litro ou tipo de tanque.",
  );
  return sanitizeText(lines.join("\n")).text;
}

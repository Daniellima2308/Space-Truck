// Orquestrador estruturado único do Bino (aplicativo + WhatsApp).
//
// Uma chamada ao modelo por turno de conversa. O modelo apenas conversa
// e propõe uma intenção estruturada; quem valida, calcula, confirma e
// grava é o código determinístico do canal. Nenhuma intenção carrega
// user_id, viagem ou veículo: identidade e referências reais são
// resolvidas pelo servidor com a identidade já validada.

import { formatLiveContext, type LiveContextSnapshot } from "./context.ts";
import type { BinoHistoryMessage } from "./persona.ts";
import { removeTrailingClosingPhrase } from "./persona.ts";
import { sanitizeText } from "./rules.ts";
import { enforceBinoCopy } from "./copy.ts";
import type {
  AiTurnAllowance,
  BinoChannel,
  BinoMediaKind,
  RecordAiUsageInput,
} from "./conversation.ts";
import { buildTechnicalPrompt, type BinoKbDoc } from "./kb.ts";
import {
  decideWebSearch,
  sanitizeWebQuery,
  type WebSearchSource,
} from "./webSearch.ts";
import {
  BINO_BATCH_MAX_ITEMS,
  type BinoStructuredSimulation,
} from "./tools.ts";

export type { BinoStructuredSimulation } from "./tools.ts";

export const BINO_INTENT_KINDS = [
  "conversa",
  "montar_lancamento",
  "corrigir_ou_desfazer",
  "gerir_viagem",
  "consultar_viagem_e_financeiro",
  "simular_frete",
  "atendimento_humano",
  "pergunta",
] as const;

export type BinoIntentKind = (typeof BINO_INTENT_KINDS)[number];

export interface BinoStructuredLaunch {
  kind: "despesa" | "abastecimento" | "frete" | null;
  /** Campo presente, mas impossível de lançar; nunca vira ausência. */
  invalidFields?: string[];
  value: number | null;
  category: string | null;
  description: string | null;
  station: string | null;
  // Ausência continua ausência: nunca preencher com histórico, nunca
  // assumir parcial e nunca bloquear só para interrogar o motorista.
  liters: number | null;
  fullTank: boolean | null;
  kmCurrent: number | null;
  origin: string | null;
  destination: string | null;
  date: string | null;
}

export interface BinoStructuredIntent {
  kind: BinoIntentKind;
  /** Compatibilidade: primeiro item de launches, ou o item único. */
  launch: BinoStructuredLaunch | null;
  /** Lançamentos pedidos de uma vez: no máximo os 5 primeiros válidos. */
  launches: BinoStructuredLaunch[];
  /** Premissas da simulação; campo não informado fica null. */
  simulation: BinoStructuredSimulation | null;
  question: string | null;
}

export interface BinoModelUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export interface BinoModelResult {
  ok: boolean;
  text?: string;
  provider?: string;
  model?: string;
  status?: number;
  reason?: string;
  reasonCode?: string;
  attempts?: string[];
  usage?: BinoModelUsage;
  groundingSources?: WebSearchSource[];
}

export interface OrchestratorTurnInput {
  channel: BinoChannel;
  mediaKind: BinoMediaKind;
  /** Mídia da chamada ao modelo para custo; áudio já transcrito é texto. */
  usageMediaKind?: BinoMediaKind;
  message: string;
  context: LiveContextSnapshot;
  /** Instante do turno: injeta hoje de São Paulo no contexto. */
  now?: Date;
  history?: BinoHistoryMessage[];
  eventKey: string;
}

export interface OrchestratorDeps {
  consumeTurn: (mediaKind: BinoMediaKind) => Promise<AiTurnAllowance>;
  recordUsage: (input: RecordAiUsageInput) => Promise<void>;
  callModel: (
    prompt: string,
    history: BinoHistoryMessage[],
  ) => Promise<BinoModelResult>;
}

export type OrchestratorTurnResult =
  | {
    ok: true;
    reply: string;
    intent: BinoStructuredIntent;
    provider?: string;
    model?: string;
    attempts?: string[];
    allowance: AiTurnAllowance;
  }
  | {
    ok: false;
    reason: string;
    reasonCode: string;
    status: number;
    allowance?: AiTurnAllowance;
    provider?: string;
    model?: string;
    attempts?: string[];
  };

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = sanitizeText(value).text.replace(/\s+/g, " ").trim().slice(0, max);
  return text || null;
}

function cleanNumber(
  value: unknown,
  minExclusive: number,
  max: number,
): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value <= minExclusive || value > max) return null;
  const rounded = Math.round(value * 100) / 100;
  return rounded > minExclusive ? rounded : null;
}

function isRealCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day;
}

function cleanLaunch(value: unknown): BinoStructuredLaunch | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const kind = record.kind === "despesa" ||
      record.kind === "abastecimento" || record.kind === "frete"
    ? record.kind
    : null;
  const invalidFields: string[] = [];
  const numberField = (
    field: string,
    minExclusive: number,
    max: number,
  ): number | null => {
    const raw = record[field];
    if (raw === null || raw === undefined) return null;
    const cleaned = cleanNumber(raw, minExclusive, max);
    if (cleaned === null) invalidFields.push(field);
    return cleaned;
  };
  const date = typeof record.date === "string" && isRealCalendarDate(record.date)
    ? record.date
    : null;
  if (record.date !== null && record.date !== undefined && date === null) {
    invalidFields.push("date");
  }
  if (
    record.fullTank !== null && record.fullTank !== undefined &&
    typeof record.fullTank !== "boolean"
  ) {
    invalidFields.push("fullTank");
  }
  const launch: BinoStructuredLaunch = {
    kind,
    value: numberField("value", 0, 1_000_000),
    category: cleanText(record.category, 40),
    description: cleanText(record.description, 120),
    station: cleanText(record.station, 80),
    liters: numberField("liters", 0, 10_000),
    fullTank: typeof record.fullTank === "boolean" ? record.fullTank : null,
    kmCurrent: numberField("kmCurrent", 0, 9_999_999),
    origin: cleanText(record.origin, 80),
    destination: cleanText(record.destination, 80),
    date,
  };
  // O modelo às vezes omite kind mesmo com o restante inequívoco
  // (prova real da PR 4A: alimentação e pedágio com categoria, sem
  // tipo). Normalizar só com sinal fechado: categoria de despesa,
  // posto/litros de abastecimento ou origem+destino de frete.
  // Sem sinal fechado, kind continua null e o código pergunta.
  if (!launch.kind) {
    const expenseCategories = [
      "manutencao",
      "pedagio",
      "estacionamento",
      "alimentacao",
      "hospedagem",
      "multa",
      "outros",
    ];
    if (launch.category && expenseCategories.includes(launch.category)) {
      launch.kind = "despesa";
    } else if (launch.station || launch.liters !== null) {
      launch.kind = "abastecimento";
    } else if (launch.origin && launch.destination) {
      launch.kind = "frete";
    } else if (launch.description) {
      const description = launch.description
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      const categoryByDescription: Array<[RegExp, string]> = [
        [/\b(almoco|janta|jantar|cafe|comida|alimentacao|marmita|lanche)\b/, "alimentacao"],
        [/\b(pedagio)\b/, "pedagio"],
        [/\b(hotel|hospedagem|pernoite|pousada)\b/, "hospedagem"],
        [/\b(estacionamento)\b/, "estacionamento"],
        [/\b(multa)\b/, "multa"],
        [/\b(manutencao|oficina|borracharia|pneu|freio|oleo|peca)\b/, "manutencao"],
      ];
      // Negação ou mais de uma categoria na descrição é ambíguo:
      // não inferir (o código pergunta). "Óleo diesel" é
      // abastecimento, nunca manutenção por "óleo". A ambiguidade
      // bloqueia também o fallback de abastecimento: "não foi
      // diesel, foi pedágio" nunca vira abastecimento pelo "diesel"
      // negado, e "diesel e pedágio" não escolhe um lado sozinho.
      const matches = categoryByDescription.filter(([pattern]) =>
        pattern.test(description.replace(/oleo diesel/g, "diesel"))
      );
      const hasNegation = /\b(nao|nunca|sem)\b/.test(description);
      const hasFuelingWord = /\b(diesel|abastecimento|abasteci)\b/
        .test(description);
      const matched = !hasNegation && !hasFuelingWord && matches.length === 1
        ? matches[0]
        : undefined;
      if (matched) {
        launch.kind = "despesa";
        launch.category ??= matched[1];
      } else if (!hasNegation && matches.length === 0 && hasFuelingWord) {
        launch.kind = "abastecimento";
      }
    }
  }
  if (invalidFields.length) launch.invalidFields = invalidFields;
  return launch;
}

function cleanNumberPrecision(
  value: unknown,
  minExclusive: number,
  max: number,
  digits: number,
): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value <= minExclusive || value > max) return null;
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return rounded > minExclusive ? rounded : null;
}

function cleanNumberInRange(
  value: unknown,
  min: number,
  max: number,
): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < min || value > max) return null;
  const rounded = Math.round(value * 100) / 100;
  return rounded >= min && rounded <= max ? rounded : null;
}

function cleanLaunches(value: unknown): BinoStructuredLaunch[] {
  if (!Array.isArray(value)) return [];
  const launches: BinoStructuredLaunch[] = [];
  for (const item of value.slice(0, 20)) {
    const launch = cleanLaunch(item);
    // Item estruturado incompleto continua presente para o código
    // perguntar o que falta. Descartar um item transformaria o
    // lote pedido em outro lançamento, menor e errado. Excesso
    // acima de cinco também fica visível para a validação recusar.
    if (launch) launches.push(launch);
  }
  return launches;
}

function cleanSimulation(value: unknown): BinoStructuredSimulation | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const invalidFields: string[] = [];
  const field = <T extends number | null>(
    name: string,
    cleaned: T,
  ): T => {
    if (
      record[name] !== null && record[name] !== undefined && cleaned === null
    ) {
      invalidFields.push(name);
    }
    return cleaned;
  };
  const simulation: BinoStructuredSimulation = {
    freightValue: field(
      "freightValue",
      cleanNumber(record.freightValue, 0, 1_000_000),
    ),
    distanceKm: field(
      "distanceKm",
      cleanNumber(record.distanceKm, 0, 100_000),
    ),
    // Zero informado é informação ("sem pedágio", "sem comissão"):
    // preserva o zero; ausência continua null e valor impossível
    // continua marcado como inválido, sem virar premissa padrão.
    tollValue: field(
      "tollValue",
      cleanNumberInRange(record.tollValue, 0, 1_000_000),
    ),
    dieselPrice: field(
      "dieselPrice",
      cleanNumberPrecision(record.dieselPrice, 0, 100, 3),
    ),
    averageKmPerLiter: field(
      "averageKmPerLiter",
      cleanNumberPrecision(record.averageKmPerLiter, 0, 20, 3),
    ),
    commissionPercent: field(
      "commissionPercent",
      cleanNumberInRange(record.commissionPercent, 0, 100),
    ),
  };
  if (invalidFields.length) simulation.invalidFields = invalidFields;
  return simulation;
}

export function parseStructuredIntent(
  rawText: string,
): { reply: string; intent: BinoStructuredIntent } {
  const fallbackReply = sanitizeText(
    removeTrailingClosingPhrase(rawText),
  ).text.trim();
  const start = rawText.indexOf("{");
  const end = rawText.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return {
      reply: enforceBinoCopy(fallbackReply),
      intent: {
        kind: "conversa",
        launch: null,
        launches: [],
        simulation: null,
        question: null,
      },
    };
  }
  try {
    const parsed = JSON.parse(rawText.slice(start, end + 1)) as Record<
      string,
      unknown
    >;
    const reply = cleanText(parsed.reply, 4000) ?? "";
    const intentRecord = parsed.intent && typeof parsed.intent === "object" &&
        !Array.isArray(parsed.intent)
      ? parsed.intent as Record<string, unknown>
      : {};
    const kind = (BINO_INTENT_KINDS as readonly string[]).includes(
        String(intentRecord.kind),
      )
      ? intentRecord.kind as BinoIntentKind
      : "conversa";
    // Lançamento só existe na intenção de montar e simulação só na
    // de simular: campo solto em outra intenção não vira cartão nem
    // conta por acidente.
    let launches = kind === "montar_lancamento"
      ? cleanLaunches(intentRecord.launches)
      : [];
    let launch = kind === "montar_lancamento"
      ? cleanLaunch(intentRecord.launch)
      : null;
    if (launches.length > 0) {
      launch = launches[0];
    } else if (launch) {
      launches = [launch];
    }
    const simulation = kind === "simular_frete"
      ? cleanSimulation(intentRecord.simulation)
      : null;
    const question = cleanText(intentRecord.question, 300);
    const cleanedReply = enforceBinoCopy(
      sanitizeText(removeTrailingClosingPhrase(reply)).text.trim(),
      { hasCard: kind === "montar_lancamento" && launches.length > 0 },
    );
    return {
      // JSON válido sem reply é resposta inválida, nunca o JSON cru.
      // Lançamento válido não vira erro só porque a fala prometia cartão:
      // o cartão real é montado e filtrado depois da validação.
      reply: cleanedReply || (launch
        ? "Confira os dados antes de confirmar."
        : question ? enforceBinoCopy(question) : ""),
      intent: { kind, launch, launches, simulation, question },
    };
  } catch {
    return {
      reply: enforceBinoCopy(fallbackReply),
      intent: {
        kind: "conversa",
        launch: null,
        launches: [],
        simulation: null,
        question: null,
      },
    };
  }
}

export function buildOrchestratorPrompt(input: OrchestratorTurnInput): string {
  const channelRule = input.channel === "whatsapp"
    ? "Canal WhatsApp: conversa leve de amigo caminhoneiro, frases curtas e termos de estrada compreensíveis, sem siglas fechadas de rádio salvo se o motorista usar primeiro. Não narre processo interno nem repita dados que o cartão já mostra. Botões de confirmação são mostrados pelo sistema quando houver escrita."
    : "Canal aplicativo: o cartão de confirmação é mostrado pelo sistema quando houver escrita.";
  return [
    formatLiveContext(input.context, input.now ?? new Date()),
    channelRule,
    "Responda somente com JSON válido neste formato:",
    '{"reply":"resposta curta em português do Brasil, somente com você","intent":{"kind":"conversa|montar_lancamento|corrigir_ou_desfazer|gerir_viagem|consultar_viagem_e_financeiro|simular_frete|atendimento_humano|pergunta","launch":null,"launches":[],"simulation":null,"question":null}}',
    "Quando a intenção for montar_lancamento, preencha launches com todos os lançamentos pedidos de uma vez, de 1 a 5 itens, na ordem falada, e repita o primeiro item em launch. Cada item deve ter kind, value, category, description, station, liters, fullTank, kmCurrent, origin, destination e date. Campo não informado fica null. Categoria de despesa só pode ser manutencao, pedagio, estacionamento, alimentacao, hospedagem, multa ou outros; despesa sem motivo claro fica com category null, nunca invente outros nem descarte o item, porque o sistema pergunta o motivo preservando os valores dos demais itens. Se a pergunta anterior listou itens e o motorista respondeu o que faltava, reemita todos os itens na mesma ordem e com os mesmos valores, só completando o que ele respondeu, preservando exatamente kind, category, description, station, liters, fullTank, kmCurrent, origin, destination e date já informados — km e tanque informados nunca caem na reemissão. Em station, preserve o nome completo do posto como o motorista informou, inclusive a palavra Posto e nomes compostos; sem a palavra posto, use o nome informado, como Graal ou Rede Sim. Nunca use quilômetro histórico, nunca assuma tanque parcial ou cheio e nunca bloqueie a proposta só porque quilômetro, litros ou tipo de tanque faltam; apenas indique de forma curta que ele pode complementar antes de confirmar se quiser.",
    "Quando a intenção for simular_frete, preencha simulation com freightValue, distanceKm, tollValue, dieselPrice, averageKmPerLiter e commissionPercent somente com o que o motorista informou nesta conversa; campo não informado fica null, e zero só quando ele disser que não tem pedágio ou comissão. Não calcule o resultado na resposta e não copie média nem comissão do contexto vivo para simulation: quem calcula é o código, usando a média e a comissão reais quando o motorista não informar. Simulação não lança nada.",
    "Consulta de categorias, últimos lançamentos, saldo ou média é consultar_viagem_e_financeiro: responda somente com o contexto vivo, sem prometer cartão, botão ou resumo visual, porque consulta não monta proposta nenhuma.",
    "Nunca prometa cartão, resumo visual ou botão de confirmação na resposta: quem mostra isso é o sistema somente quando a proposta for validada. Nunca diga que salvou, lançou ou gravou algo. Escrita só acontece depois da confirmação do motorista e da validação do código.",
    "Nunca invente número. Para saldo, comissão, média ou total, use somente o contexto vivo calculado pelo sistema.",
    `Mensagem do motorista: ${sanitizeText(input.message).text}`,
  ].join("\n\n");
}

// Estimativa somente para telemetria. Preço do Gemini 3.1 Flash-Lite
// conferido na arquitetura aprovada: entrada de texto/imagem, entrada
// de áudio e saída têm tarifas diferentes por milhão de tokens.
export function estimateAiCostMicroUsd(input: {
  provider?: string | null;
  model?: string | null;
  mediaKind: BinoMediaKind;
  inputTokens?: number;
  outputTokens?: number;
}): number {
  if (input.provider !== "gemini") return 0;
  const inputRate = input.mediaKind === "audio" ? 0.50 : 0.25;
  const outputRate = 1.50;
  const dollars = ((input.inputTokens ?? 0) * inputRate +
    (input.outputTokens ?? 0) * outputRate) / 1_000_000;
  return Math.max(0, Math.round(dollars * 1_000_000));
}

export async function runOrchestratorTurn(
  input: OrchestratorTurnInput,
  deps: OrchestratorDeps,
): Promise<OrchestratorTurnResult> {
  const allowance = await deps.consumeTurn(input.mediaKind);
  if (!allowance.allowed) {
    return {
      ok: false,
      reason: "Você já falou bastante comigo hoje. Amanhã a gente continua.",
      reasonCode: "limite_diario",
      status: 429,
      allowance,
    };
  }

  const history = (input.history ?? input.context.history).slice(-12);
  const model = await deps.callModel(
    buildOrchestratorPrompt(input),
    history,
  );

  // Telemetria é best effort para não derrubar a resposta, mas o evento
  // tem chave idempotente: repetição não duplica custo nem contador.
  try {
    await deps.recordUsage({
      eventKey: input.eventKey,
      channel: input.channel,
      mediaKind: input.usageMediaKind ?? input.mediaKind,
      provider: model.provider ?? null,
      model: model.model ?? null,
      inputTokens: model.usage?.inputTokens ?? 0,
      outputTokens: model.usage?.outputTokens ?? 0,
      estimatedCostMicroUsd: estimateAiCostMicroUsd({
        provider: model.provider,
        model: model.model,
        mediaKind: input.usageMediaKind ?? input.mediaKind,
        inputTokens: model.usage?.inputTokens,
        outputTokens: model.usage?.outputTokens,
      }),
      route: "financeira",
      kbSlugs: [],
    });
  } catch {
    // O turno já foi consumido de forma persistente; falha de telemetria
    // não transforma resposta boa em erro para o motorista.
  }

  if (!model.ok || !model.text?.trim()) {
    return {
      ok: false,
      reason: model.reason ?? "Dei uma travada aqui. Tenta de novo daqui a pouco.",
      reasonCode: model.reasonCode ?? "ia_indisponivel",
      status: model.status ?? 503,
      allowance,
      provider: model.provider,
      model: model.model,
      attempts: model.attempts,
    };
  }

  const parsed = parseStructuredIntent(model.text);
  if (!parsed.reply) {
    return {
      ok: false,
      reason: "Dei uma travada aqui. Tenta de novo daqui a pouco.",
      reasonCode: "ia_indisponivel",
      status: 503,
      allowance,
      provider: model.provider,
      model: model.model,
      attempts: model.attempts,
    };
  }

  return {
    ok: true,
    reply: parsed.reply,
    intent: parsed.intent,
    provider: model.provider,
    model: model.model,
    attempts: model.attempts,
    allowance,
  };
}

export interface TechnicalWebSearchDeps {
  /** Kill-switch já resolvido por quem chama (ambiente ou override). */
  enabled: boolean;
  reserve: () => Promise<{ allowed: boolean }>;
  commit: () => Promise<void>;
  release: () => Promise<void>;
  callWebModel: (prompt: string) => Promise<BinoModelResult>;
}

export interface TechnicalTurnInput {
  channel: BinoChannel;
  mediaKind: BinoMediaKind;
  usageMediaKind?: BinoMediaKind;
  message: string;
  docs: BinoKbDoc[];
  /** Cobertura forte da biblioteca; sem isso, busca pode entrar. */
  kbSufficient?: boolean;
  eventKey: string;
  webSearch?: TechnicalWebSearchDeps;
}

export type TechnicalTurnResult =
  | {
    ok: true;
    reply: string;
    kbSlugs: string[];
    webSearchStatus?: "sucesso" | "fallback" | "limite" | null;
    webSources?: WebSearchSource[];
    provider?: string;
    model?: string;
    attempts?: string[];
    allowance: AiTurnAllowance;
  }
  | {
    ok: false;
    reason: string;
    reasonCode: string;
    status: number;
    allowance?: AiTurnAllowance;
    provider?: string;
    model?: string;
    attempts?: string[];
  };

/**
 * Turno técnico do Motor 1: mesmo teto diário de 40 turnos e mesma
 * telemetria do turno financeiro, com rota e slugs das fichas. Sem
 * contexto vivo, sem histórico e sem intenção estruturada: a
 * resposta é só texto, nada monta cartão nem grava lançamento.
 */
export async function runTechnicalTurn(
  input: TechnicalTurnInput,
  deps: OrchestratorDeps,
): Promise<TechnicalTurnResult> {
  const allowance = await deps.consumeTurn(input.mediaKind);
  if (!allowance.allowed) {
    return {
      ok: false,
      reason: "Você já falou bastante comigo hoje. Amanhã a gente continua.",
      reasonCode: "limite_diario",
      status: 429,
      allowance,
    };
  }
  const kbSlugs = input.docs.map((doc) => doc.slug).slice(0, 3);

  // Busca web (PR 4.2): só nesta rota, com kill-switch, reserva
  // atômica do subteto e consulta sanitizada. Falha, limite ou
  // grounding vazio caem na biblioteca com aviso, sem debitar e sem
  // inventar dado atual. Ficha forte sem atualidade nem tenta.
  const web = input.webSearch;
  const decision = decideWebSearch({
    message: input.message,
    kbSufficient: input.kbSufficient ?? input.docs.length > 0,
    enabled: web?.enabled ?? false,
  });
  let model: BinoModelResult | null = null;
  let webSearchStatus: "sucesso" | "fallback" | "limite" | null = null;
  let webSources: WebSearchSource[] = [];
  // Uso da chamada de busca que caiu em fallback: os tokens foram
  // consumidos de verdade e entram na telemetria somados aos da
  // chamada seguinte, sem desaparecer do custo.
  let discardedWebUsage: BinoModelResult["usage"];
  if (web && decision.shouldSearch) {
    let reserved = false;
    try {
      reserved = (await web.reserve()).allowed;
    } catch {
      reserved = false;
    }
    if (!reserved) {
      webSearchStatus = "limite";
    } else {
      const prompt = buildTechnicalPrompt({
        message: sanitizeWebQuery(input.message),
        docs: input.docs,
        webSearch: true,
      });
      let webModel: BinoModelResult;
      try {
        webModel = await web.callWebModel(prompt);
      } catch {
        webModel = { ok: false, provider: "gemini" };
      }
      if (
        webModel.ok && webModel.text?.trim() &&
        (webModel.groundingSources?.length ?? 0) > 0
      ) {
        model = webModel;
        webSources = (webModel.groundingSources ?? []).slice(0, 3);
        webSearchStatus = "sucesso";
        try {
          await web.commit();
        } catch {
          // A reserva já segurou a vaga; falha ao confirmar não
          // derruba a resposta nem libera busca extra.
        }
      } else {
        webSearchStatus = "fallback";
        discardedWebUsage = webModel.usage;
        try {
          await web.release();
        } catch {
          // Estorno é best effort; a vaga volta no dia seguinte.
        }
      }
    }
  }
  if (!model) {
    model = await deps.callModel(
      buildTechnicalPrompt({
        message: input.message,
        docs: input.docs,
        webSearchUnavailable: webSearchStatus !== null,
      }),
      [],
    );
  }
  try {
    await deps.recordUsage({
      eventKey: input.eventKey,
      channel: input.channel,
      mediaKind: input.usageMediaKind ?? input.mediaKind,
      provider: model.provider ?? null,
      model: model.model ?? null,
      inputTokens: (model.usage?.inputTokens ?? 0) +
        (discardedWebUsage?.inputTokens ?? 0),
      outputTokens: (model.usage?.outputTokens ?? 0) +
        (discardedWebUsage?.outputTokens ?? 0),
      estimatedCostMicroUsd: estimateAiCostMicroUsd({
        provider: model.provider,
        model: model.model,
        mediaKind: input.usageMediaKind ?? input.mediaKind,
        inputTokens: model.usage?.inputTokens,
        outputTokens: model.usage?.outputTokens,
      }) + estimateAiCostMicroUsd({
        provider: "gemini",
        mediaKind: input.usageMediaKind ?? input.mediaKind,
        inputTokens: discardedWebUsage?.inputTokens,
        outputTokens: discardedWebUsage?.outputTokens,
      }),
      route: "tecnica",
      kbSlugs,
      webSearch: webSearchStatus === "sucesso",
      webSearchStatus,
      webSources: webSources.map((source) => source.domain),
    });
  } catch {
    // Telemetria é best effort, igual ao turno financeiro.
  }
  if (!model.ok || !model.text?.trim()) {
    return {
      ok: false,
      reason: model.reason ??
        "Dei uma travada aqui. Tenta de novo daqui a pouco.",
      reasonCode: model.reasonCode ?? "ia_indisponivel",
      status: model.status ?? 503,
      allowance,
      provider: model.provider,
      model: model.model,
      attempts: model.attempts,
    };
  }
  let reply = enforceBinoCopy(
    sanitizeText(removeTrailingClosingPhrase(model.text)).text.trim(),
  );
  if (!reply) {
    return {
      ok: false,
      reason: "Dei uma travada aqui. Tenta de novo daqui a pouco.",
      reasonCode: "ia_indisponivel",
      status: 503,
      allowance,
      provider: model.provider,
      model: model.model,
      attempts: model.attempts,
    };
  }
  if (webSearchStatus === "fallback" || webSearchStatus === "limite") {
    // Aviso determinístico dentro do último bloco: a busca ao vivo
    // não respondeu ou o subteto acabou, e a resposta é só biblioteca.
    if (!/ao vivo/i.test(reply)) {
      reply +=
        " Não consegui consultar a fonte ao vivo agora, então respondi só com a biblioteca técnica.";
    }
  }
  if (webSearchStatus === "sucesso" && webSources.length > 0) {
    // Fontes só do groundingMetadata, título e domínio, no máximo 3.
    const fontes = webSources
      .map((source) => `${source.title} (${source.domain})`)
      .join("; ");
    reply += "\n\nFontes: " + fontes + ".";
  }
  return {
    ok: true,
    reply,
    kbSlugs,
    webSearchStatus,
    webSources,
    provider: model.provider,
    model: model.model,
    attempts: model.attempts,
    allowance,
  };
}

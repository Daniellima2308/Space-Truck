import { describe, expect, it, vi } from "vitest";

import {
  buildLiveContextSnapshot,
  formatLiveContext,
} from "../../supabase/functions/_shared/bino/context";
import {
  buildOrchestratorPrompt,
  estimateAiCostMicroUsd,
  parseStructuredIntent,
  runOrchestratorTurn,
} from "../../supabase/functions/_shared/bino/orchestrator";

const context = buildLiveContextSnapshot({
  profile: { display_name: "Daniel" },
  vehicle: {
    brand: "Mercedes-Benz",
    model: "Atego 2425",
    year: 2020,
    current_km: 480000,
    operation_profile: "commissioned_driver",
    driver_bond: "agregado",
    default_commission_percent: 17,
  },
  trip: { id: "trip-1", vehicle_id: "vehicle-1", status: "open" },
  freights: [
    {
      status: "completed",
      origin: "Osório",
      destination: "Catalão",
      gross_value: 10000,
      km_initial: 478500,
      commission_value: 1700,
      created_at: "2026-12-20T10:00:00Z",
    },
    {
      status: "planned",
      origin: "Catalão",
      destination: "Osório",
      gross_value: 9000,
      commission_value: 1530,
      created_at: "2026-12-21T10:00:00Z",
    },
  ],
  expenses: [
    {
      category: "pedagio",
      description: "Pedágio BR-101",
      value: 300,
      date: "2026-12-20",
      created_at: "2026-12-20T12:00:00Z",
    },
    {
      category: "alimentacao",
      description: "Almoço",
      value: 80,
      date: "2026-12-21",
      created_at: "2026-12-21T12:00:00Z",
    },
  ],
  fuelings: [
    {
      station: "Posto Graal",
      total_value: 1200,
      allocated_value: 1000,
      liters: 200,
      average: 3.2,
      full_tank: true,
      km_current: 479000,
      date: "2026-12-21",
      created_at: "2026-12-21T13:00:00Z",
    },
  ],
  maintenance: [
    { service_name: "Troca de óleo", last_change_km: 475000, interval_km: 10000 },
  ],
  personalExpensesTotal: 50,
  pendingAction: {
    id: "action-1",
    user_id: "user-1",
    conversation_id: "conversation-1",
    channel: "whatsapp",
    action_type: "montar_lancamento",
    payload: {},
    status: "pending",
    idempotency_key: "chave-1",
    attachment_id: null,
    expires_at: "2026-12-22T20:30:00.000Z",
    created_at: "2026-12-22T20:00:00.000Z",
  },
  history: [{ role: "user", text: "Meu CPF é 123.456.789-09" }],
});

describe("contexto vivo do Bino", () => {
  it("calcula totais por código e ignora frete planejado no saldo", () => {
    expect(context.operation).toMatchObject({
      label: "motorista comissionado",
      commissionPercent: 17,
    });
    expect(context.trip).toMatchObject({
      freightsTotal: 10000,
      commissionsTotal: 1700,
      expensesTotal: 380,
      fuelingsTotal: 1000,
      balance: 6920,
      averageKmPerLiter: 3.2,
      plannedFreightsCount: 1,
    });
    expect(context.trip?.expensesByCategory).toEqual([
      { category: "pedagio", total: 300 },
      { category: "alimentacao", total: 80 },
    ]);
    expect(context.lastLaunches).toHaveLength(4);
    expect(context.history[0].text).not.toContain("123.456.789-09");
  });

  it("média ponderada ignora parcial antes da base e usa o fechamento", () => {
    const snapshot = buildLiveContextSnapshot({
      trip: { id: "trip-1", status: "open" },
      fuelings: [
        { id: "a", liters: 50, average: 9, full_tank: false, km_current: 1000 },
        { id: "b", liters: 100, average: 0, full_tank: true, km_current: 1100 },
        { id: "c", liters: 50, average: 0, full_tank: false, km_current: 1250 },
        { id: "d", liters: 150, average: 3.2, full_tank: true, km_current: 1740 },
      ],
    });
    expect(snapshot.trip?.averageKmPerLiter).toBe(3.2);
  });

  it("formata contexto sem placa e sem transformar km histórico em lançamento", () => {
    const formatted = formatLiveContext(context);
    expect(formatted).toContain("Daniel");
    expect(formatted).toContain("comissão padrão de 17%");
    expect(formatted).toContain("nunca deve ser usado como quilômetro de um abastecimento novo");
    expect(formatted).not.toContain("placa");
    expect(context.trip?.costPerKm).toBe(0.92);
    expect(formatted).toContain("Custo por km calculado");
    expect(formatted).toContain("Manutenção Troca de óleo: faltam 5.000 km");
  });
});

describe("orquestrador estruturado do Bino", () => {
  it("mantém km, litros e tanque ausentes como null", () => {
    const parsed = parseStructuredIntent(JSON.stringify({
      reply: "Montei a proposta para você conferir.",
      intent: {
        kind: "montar_lancamento",
        launch: {
          kind: "abastecimento",
          value: 650,
          station: "Posto Graal",
          liters: null,
          fullTank: null,
          kmCurrent: null,
          user_id: "outro-usuario",
          tripId: "viagem-inventada",
        },
        question: null,
      },
    }));
    expect(parsed.intent.launch).toMatchObject({
      kind: "abastecimento",
      value: 650,
      liters: null,
      fullTank: null,
      kmCurrent: null,
    });
    expect(parsed.intent.launch).not.toHaveProperty("user_id");
    expect(parsed.intent.launch).not.toHaveProperty("tripId");
    expect(parsed.reply).toBe("Montei a proposta para você conferir.");
  });

  it("prompt proíbe injeção, interrogatório e promessa de gravação", () => {
    const prompt = buildOrchestratorPrompt({
      channel: "whatsapp",
      mediaKind: "audio",
      message: "Abasteci 650 reais",
      context,
      eventKey: "evento-1",
    });
    expect(prompt).toContain("Campo não informado fica null");
    expect(prompt).toContain("nunca bloqueie a proposta");
    expect(prompt).toContain("Nunca diga que salvou");
    expect(prompt).toContain("somente com você");
  });

  it("prompt injeta hoje de São Paulo com dia da semana", () => {
    const prompt = buildOrchestratorPrompt({
      channel: "app",
      mediaKind: "text",
      message: "Acabei de abastecer agora aqui",
      context,
      eventKey: "evento-data-1",
      // 2026-12-26 15h em São Paulo (sábado).
      now: new Date("2026-12-26T18:00:00Z"),
    });
    expect(prompt).toContain("Hoje é sábado, 26/12/2026 (2026-12-26)");
    expect(prompt).toContain("America/Sao_Paulo");
    expect(prompt).toContain("Nunca invente outra data");
  });

  it("consome teto persistente, chama uma vez e registra custo", async () => {
    const consumeTurn = vi.fn(async () => ({
      allowed: true,
      aiTurns: 1,
      audioTurns: 0,
      imageTurns: 0,
      usageDate: "2026-12-22",
    }));
    const recordUsage = vi.fn(async () => undefined);
    const callModel = vi.fn(async () => ({
      ok: true,
      text: JSON.stringify({
        reply: "Seu saldo calculado está no contexto.",
        intent: { kind: "consultar_viagem_e_financeiro", launch: null, question: null },
      }),
      provider: "gemini",
      model: "gemini-3.1-flash-lite",
      usage: { inputTokens: 4000, outputTokens: 200 },
    }));

    const result = await runOrchestratorTurn(
      {
        channel: "app",
        mediaKind: "text",
        message: "Como está meu saldo?",
        context,
        eventKey: "evento-saldo-1",
      },
      { consumeTurn, recordUsage, callModel },
    );

    expect(result.ok).toBe(true);
    expect(consumeTurn).toHaveBeenCalledTimes(1);
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(recordUsage).toHaveBeenCalledWith(expect.objectContaining({
      eventKey: "evento-saldo-1",
      channel: "app",
      inputTokens: 4000,
      outputTokens: 200,
      estimatedCostMicroUsd: 1300,
    }));
  });

  it("não chama modelo quando o teto diário acabou", async () => {
    const callModel = vi.fn(async () => ({ ok: true, text: "não deveria" }));
    const result = await runOrchestratorTurn(
      {
        channel: "whatsapp",
        mediaKind: "audio",
        message: "Oi",
        context,
        eventKey: "evento-limite-1",
      },
      {
        consumeTurn: async () => ({
          allowed: false,
          aiTurns: 40,
          audioTurns: 8,
          imageTurns: 0,
          usageDate: "2026-12-22",
        }),
        recordUsage: async () => undefined,
        callModel,
      },
    );
    expect(result).toMatchObject({ ok: false, reasonCode: "limite_diario", status: 429 });
    expect(callModel).not.toHaveBeenCalled();
  });

  it("estima custo de áudio com tarifa própria", () => {
    expect(estimateAiCostMicroUsd({
      provider: "gemini",
      mediaKind: "audio",
      inputTokens: 10000,
      outputTokens: 1000,
    })).toBe(6500);
    expect(estimateAiCostMicroUsd({
      provider: "openrouter",
      mediaKind: "text",
      inputTokens: 10000,
      outputTokens: 1000,
    })).toBe(0);
  });
});

import { readFileSync, readdirSync } from "node:fs";
import {
  addDaysToDateKey,
  saoPauloDateKey,
  saoPauloDayStartIso,
  todaySaoPaulo,
} from "../../supabase/functions/_shared/bino/dates";
import { extractStationName, stationPlacePhrase } from "../../supabase/functions/_shared/bino/station";
import { enforceBinoCopy } from "../../supabase/functions/_shared/bino/copy";
import { parseWhatsAppProposal, proposalSummary, supportReply } from "../../supabase/functions/_shared/whatsapp";

describe("correções do núcleo do Bino", () => {
  it("centraliza datas em America/Sao_Paulo após 21h e na virada de mês", () => {
    expect(todaySaoPaulo(new Date("2026-12-24T02:30:00Z"))).toBe("2026-12-23");
    expect(todaySaoPaulo(new Date("2027-01-01T02:30:00Z"))).toBe("2026-12-31");
    expect(saoPauloDateKey("2026-12-31")).toBe("2026-12-31");
    expect(addDaysToDateKey("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysToDateKey("2026-03-01", -1)).toBe("2026-02-28");
    expect(saoPauloDayStartIso("2026-12-23")).toBe("2026-12-23T03:00:00.000Z");
    expect(saoPauloDateKey(saoPauloDayStartIso("2019-02-17"))).toBe("2019-02-17");
    const snapshot = buildLiveContextSnapshot({
      trip: { id: "trip-noite", status: "open", created_at: "2026-12-24T02:30:00Z" },
      expenses: [{ category: "alimentacao", value: 45, created_at: "2027-01-01T02:30:00Z" }],
    });
    expect(snapshot.trip?.label).toBe("Viagem aberta desde 23/12");
    expect(snapshot.lastLaunches[0].date).toBe("2026-12-31");
  });

  it("preserva nome completo do posto com e sem a palavra posto", () => {
    expect(extractStationName("abasteci 300 reais no Posto X")).toBe("Posto X");
    expect(extractStationName("abasteci 300 reais no Posto Ipiranga da 116")).toBe("Posto Ipiranga da 116");
    expect(extractStationName("abasteci 300 reais no Graal")).toBe("Graal");
    expect(extractStationName("abasteci 300 reais na Rede Sim")).toBe("Rede Sim");
    expect(extractStationName("abasteci 300 reais no graal")).toBe("graal");
    expect(extractStationName("abasteci 300 reais no graal da 116")).toBe("graal da 116");
    expect(extractStationName("abasteci no Graal com cartão por R$ 480")).toBe("Graal");
    expect(extractStationName("abasteci no Graal e tanque cheio por R$ 200")).toBe("Graal");
    expect(extractStationName("abasteci no caminho para casa por R$ 200")).toBeUndefined();
    expect(stationPlacePhrase("Posto Ipiranga da 116")).toBe("no Posto Ipiranga da 116");
    expect(stationPlacePhrase("Graal")).toBe("no posto Graal");
    const whatsapp = parseWhatsAppProposal("abasteci 300 reais na Rede Sim", "trip", "2026-12-23");
    expect(whatsapp?.station).toBe("Rede Sim");
    expect(proposalSummary(whatsapp!)).toContain("na viagem aberta");
    expect(proposalSummary(whatsapp!)).toContain("no posto Rede Sim");
  });

  it("trava persona e promessa de cartão inexistente", () => {
    expect(enforceBinoCopy("Montei pra ti. Confere o cartão aí embaixo. Foi gasto com o quê?"))
      .toBe("Foi gasto com o quê?");
    expect(enforceBinoCopy("Sua viagem está aberta. Confere o cartão aí embaixo.", { hasCard: true }))
      .toContain("Confere o cartão");
    expect(enforceBinoCopy("Tua viagem e teu áudio para ti")).toBe("Sua viagem e seu áudio para você");
    expect(supportReply("oi")).not.toMatch(/\b(tu|teu|tua|contigo)\b|pra ti/i);
  });

  it("textos determinísticos do aplicativo e do WhatsApp não vazam persona", () => {
    const files = [
      "supabase/functions/bino/index.ts",
      "supabase/functions/_shared/bino/core.ts",
      "supabase/functions/_shared/whatsapp.ts",
      "supabase/functions/whatsapp-webhook/index.ts",
      "src/lib/binoChat.ts",
      "src/components/BinoChat.tsx",
      // Cartões/ações extraídos do BinoChat continuam na varredura:
      // mover o texto de arquivo não pode esconder vazamento.
      ...readdirSync("src/components/bino-chat")
        .filter((name) => /\.(ts|tsx)$/.test(name))
        .map((name) => `src/components/bino-chat/${name}`),
    ];
    const forbidden = /\b(tu|teu|tua|teus|tuas|contigo)\b|\b(?:pra|para) ti\b/i;
    for (const file of files) {
      const lines = readFileSync(file, "utf8").split("\n");
      const leaks = lines.filter((line) =>
        forbidden.test(line) && /["'`]/.test(line) && !line.trimStart().startsWith("//")
      );
      expect(leaks, file).toEqual([]);
    }
  });
});

describe("orquestrador: lote e simulação", () => {
  const launch = (value: number, category: string | null = "pedagio") => ({
    kind: "despesa",
    value,
    category,
    description: null,
    station: null,
    liters: null,
    fullTank: null,
    kmCurrent: null,
    origin: null,
    destination: null,
    date: null,
  });

  it("preserva item incompleto e excesso para o código recusar sem descartar", () => {
    const parsed = parseStructuredIntent(JSON.stringify({
      reply: "Montei os lançamentos para você conferir.",
      intent: {
        kind: "montar_lancamento",
        launch: null,
        launches: [
          { kind: "pix", value: 10 },
          launch(10),
          launch(20, null),
          launch(30),
          launch(40),
          launch(50),
          launch(60),
          launch(70),
        ],
        simulation: null,
        question: null,
      },
    }));
    expect(parsed.intent.launches.map((item) => item.value)).toEqual([
      10, 10, 20, 30, 40, 50, 60, 70,
    ]);
    expect(parsed.intent.launches[0].kind).toBeNull();
    // Despesa sem categoria continua no lote para o código perguntar.
    expect(parsed.intent.launches[2].category).toBeNull();
    expect(parsed.intent.launch).toEqual(parsed.intent.launches[0]);
  });

  it("kind omitido normaliza por categoria, posto e descrição fechada", () => {
    const parsed = parseStructuredIntent(JSON.stringify({
      reply: "Montei os lançamentos para você conferir.",
      intent: {
        kind: "montar_lancamento",
        launch: null,
        launches: [
          { ...launch(45, "alimentacao"), kind: null },
          { ...launch(30, "pedagio"), kind: null },
          { ...launch(300, null), kind: null, station: "Posto Ipiranga da 116" },
          { ...launch(60, null), kind: null, description: "almoço" },
          { ...launch(10, null), kind: null, description: "coisa" },
          { ...launch(500, null), kind: null, liters: 80 },
          {
            ...launch(4000, null),
            kind: null,
            origin: "Osório",
            destination: "São Paulo",
          },
          { ...launch(60, null), kind: null, description: "não foi almoço, foi pedágio" },
          { ...launch(300, null), kind: null, description: "óleo diesel" },
          // Negação bloqueia também o fallback de abastecimento:
          // "não foi diesel" nunca vira abastecimento pelo diesel negado.
          { ...launch(45, null), kind: null, description: "não foi diesel, foi pedágio" },
          { ...launch(345, null), kind: null, description: "diesel e pedágio" },
        ],
        simulation: null,
        question: null,
      },
    }));
    expect(parsed.intent.launches.map((item) => item.kind)).toEqual([
      "despesa",
      "despesa",
      "abastecimento",
      "despesa",
      null,
      "abastecimento",
      "frete",
      null,
      "abastecimento",
      null,
      null,
    ]);
    expect(parsed.intent.launches[3].category).toBe("alimentacao");
    expect(parsed.intent.launches[9].category).toBeNull();
  });

  it("launch único antigo vira launches de um item", () => {
    const parsed = parseStructuredIntent(JSON.stringify({
      reply: "Montei a proposta para você conferir.",
      intent: {
        kind: "montar_lancamento",
        launch: launch(85, "alimentacao"),
        question: null,
      },
    }));
    expect(parsed.intent.launches).toHaveLength(1);
    expect(parsed.intent.launches[0].value).toBe(85);
    expect(parsed.intent.simulation).toBeNull();
  });

  it("simulação limpa premissas, preserva zero informado e ausência", () => {
    const parsed = parseStructuredIntent(JSON.stringify({
      reply: "Vou simular para você.",
      intent: {
        kind: "simular_frete",
        launch: launch(85),
        launches: [launch(85)],
        simulation: {
          freightValue: 10000,
          distanceKm: 1000,
          tollValue: 0,
          dieselPrice: 6.19,
          averageKmPerLiter: null,
          commissionPercent: 0,
          user_id: "outro-usuario",
        },
        question: null,
      },
    }));
    expect(parsed.intent.simulation).toEqual({
      freightValue: 10000,
      distanceKm: 1000,
      tollValue: 0,
      dieselPrice: 6.19,
      averageKmPerLiter: null,
      commissionPercent: 0,
    });
    // Simulação não carrega lançamento: nenhum cartão nasce dela.
    expect(parsed.intent.launch).toBeNull();
    expect(parsed.intent.launches).toEqual([]);
  });

  it("valor numérico inválido não vira campo ausente", () => {
    const parsed = parseStructuredIntent(JSON.stringify({
      reply: "Montei o lançamento.",
      intent: {
        kind: "montar_lancamento",
        launch: { ...launch(85), value: -85 },
        launches: [{ ...launch(85), value: -85, liters: "muito" }],
        simulation: null,
        question: null,
      },
    }));
    expect(parsed.intent.launches[0].invalidFields).toEqual([
      "value",
      "liters",
    ]);
  });

  it("consulta não promete cartão e prompt manda montar lote e simular", () => {
    const parsed = parseStructuredIntent(JSON.stringify({
      reply: "Suas categorias são pedágio e alimentação. Confere o cartão aí embaixo.",
      intent: {
        kind: "consultar_viagem_e_financeiro",
        launch: launch(85),
        launches: [launch(85)],
        simulation: null,
        question: null,
      },
    }));
    expect(parsed.reply).toContain("Suas categorias");
    expect(parsed.reply).not.toContain("cartão");
    expect(parsed.intent.launches).toEqual([]);

    const prompt = buildOrchestratorPrompt({
      channel: "app",
      mediaKind: "text",
      message: "lança 50 de pedágio e 80 de almoço",
      context,
      eventKey: "evento-lote-1",
    });
    expect(prompt).toContain('"launches":[]');
    expect(prompt).toContain('"simulation":null');
    expect(prompt).toContain("de 1 a 5 itens");
    expect(prompt).toContain("nunca invente outros nem descarte o item");
    expect(prompt).toContain("simular_frete");
    expect(prompt).toContain("Não calcule o resultado na resposta");
    expect(prompt).toContain("consulta não monta proposta nenhuma");
  });
});

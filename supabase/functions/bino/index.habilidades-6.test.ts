// Testes do Bino — habilidades (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  launchFlow,
  proposalFromStructuredIntent,
  structuredExpenseCategoryQuestion,
  structuredLaunchQuestion,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("intenção estruturada: despesa sem categoria não vira outros", () => {
  const proposal = proposalFromStructuredIntent(
    {
      kind: "montar_lancamento",
      launch: {
        kind: "despesa",
        value: 85,
        category: null,
        description: null,
        station: null,
        liters: null,
        fullTank: null,
        kmCurrent: null,
        origin: null,
        destination: null,
        date: null,
      },
      launches: [],
      simulation: null,
      question: null,
    },
    {
      tripId: "11111111-1111-4111-8111-111111111111",
      tripLabel: "Viagem aberta",
      today: "2026-12-23",
    },
  );
  assertEquals(proposal, null);
});

Deno.test("data determinística: modelo chutando ontem ou amanhã com agora aqui força hoje", () => {
  const base = {
    kind: "montar_lancamento" as const,
    launches: [],
    simulation: null,
    question: null,
  };
  const launch = {
    kind: "abastecimento" as const,
    value: 300,
    category: null,
    description: null,
    station: "Posto Graal",
    liters: 50,
    fullTank: null,
    kmCurrent: null,
    origin: null,
    destination: null,
  };
  const context = {
    tripId: "11111111-1111-4111-8111-111111111111",
    tripLabel: "Viagem aberta",
    today: "2026-12-26",
    messageText: "Acabei de abastecer agora aqui, 300 reais, 50 litros",
  };
  for (const invented of ["2026-12-25", "2026-12-27"]) {
    const proposal = proposalFromStructuredIntent(
      { ...base, launch: { ...launch, date: invented } },
      context,
    );
    assertEquals(proposal?.date, "2026-12-26");
  }
});

Deno.test("data determinística: sem data na fala nasce hoje, ontem e anteontem voltam o dia certo", () => {
  const intentFor = (date: string | null) => ({
    kind: "montar_lancamento" as const,
    launch: {
      kind: "despesa" as const,
      value: 45,
      category: "alimentacao",
      description: null,
      station: null,
      liters: null,
      fullTank: null,
      kmCurrent: null,
      origin: null,
      destination: null,
      date,
    },
    launches: [],
    simulation: null,
    question: null,
  });
  const contextFor = (messageText: string) => ({
    tripId: "11111111-1111-4111-8111-111111111111",
    tripLabel: "Viagem aberta",
    today: "2026-12-26",
    messageText,
  });
  // Sem data explícita, data do modelo é chute: nasce hoje.
  assertEquals(
    proposalFromStructuredIntent(
      intentFor("2026-12-20"),
      contextFor("gastei 45 reais de almoço"),
    )?.date,
    "2026-12-26",
  );
  assertEquals(
    proposalFromStructuredIntent(
      intentFor("2026-12-26"),
      contextFor("gastei 45 reais de almoço ontem"),
    )?.date,
    "2026-12-25",
  );
  assertEquals(
    proposalFromStructuredIntent(
      intentFor(null),
      contextFor("gastei 45 reais de almoço anteontem"),
    )?.date,
    "2026-12-24",
  );
});

Deno.test("data determinística: futura em despesa e abastecimento não entra, frete planejado preserva", () => {
  const contextFor = (messageText: string) => ({
    tripId: "11111111-1111-4111-8111-111111111111",
    tripLabel: "Viagem aberta",
    today: "2026-12-26",
    messageText,
  });
  const expense = {
    kind: "montar_lancamento" as const,
    launch: {
      kind: "despesa" as const,
      value: 45,
      category: "alimentacao",
      description: null,
      station: null,
      liters: null,
      fullTank: null,
      kmCurrent: null,
      origin: null,
      destination: null,
      date: "2026-12-27",
    },
    launches: [],
    simulation: null,
    question: null,
  };
  // Futura só do modelo, sem fala futura: força hoje, nunca amanhã.
  assertEquals(
    proposalFromStructuredIntent(expense, contextFor("gastei 45 de almoço"))
      ?.date,
    "2026-12-26",
  );
  // Futura dita pelo motorista em despesa realizada: bloqueia e
  // pergunta a data, sem aceitar em silêncio.
  const futureExpense = structuredClone(expense);
  const blocked = proposalFromStructuredIntent(
    futureExpense,
    contextFor("lança 45 de almoço amanhã"),
  );
  assertEquals(blocked, null);
  assert(
    (futureExpense.launch as { invalidFields?: string[] }).invalidFields
      ?.includes("date"),
  );
  assert(structuredLaunchQuestion(futureExpense)?.includes("a data"));

  const freight = {
    kind: "montar_lancamento" as const,
    launch: {
      kind: "frete" as const,
      value: 3000,
      category: null,
      description: null,
      station: null,
      liters: null,
      fullTank: null,
      kmCurrent: null,
      origin: "Osório",
      destination: "São Paulo",
      date: "2026-12-28",
    },
    launches: [],
    simulation: null,
    question: null,
  };
  // 2026-12-26 é sábado; segunda-feira é 2026-12-28.
  assertEquals(
    proposalFromStructuredIntent(
      freight,
      contextFor("frete de 3000 de Osório pra São Paulo pra segunda-feira"),
    )?.date,
    "2026-12-28",
  );
});

Deno.test("data determinística: comprovante prevalece sobre fala e modelo", () => {
  const proposal = proposalFromStructuredIntent(
    {
      kind: "montar_lancamento",
      launch: {
        kind: "abastecimento",
        value: 300,
        category: null,
        description: null,
        station: "Posto Graal",
        liters: 50,
        fullTank: null,
        kmCurrent: null,
        origin: null,
        destination: null,
        date: "2026-12-26",
      },
      launches: [],
      simulation: null,
      question: null,
    },
    {
      tripId: "11111111-1111-4111-8111-111111111111",
      tripLabel: "Viagem aberta",
      today: "2026-12-26",
      messageText: "lança essa nota de abastecimento de 300 reais",
      receiptIssuedAt: "2026-12-24T14:30:00-03:00",
    },
  );
  assertEquals(proposal?.date, "2026-12-24");
});

Deno.test("intenção estruturada: categoria ausente preserva valor por extenso", () => {
  const intent = {
    kind: "montar_lancamento" as const,
    launch: {
      kind: "despesa" as const,
      value: 85,
      category: null,
      description: null,
      station: null,
      liters: null,
      fullTank: null,
      kmCurrent: null,
      origin: null,
      destination: null,
      date: null,
    },
    launches: [],
    simulation: null,
    question: null,
  };
  const question = structuredExpenseCategoryQuestion(intent);
  assertEquals(
    question,
    "Anotado o valor de R$ 85,00. Foi gasto com o quê? Pedágio, comida, hotel, manutenção...?",
  );
  const flow = launchFlow("alimentação", [
    { role: "user", text: "gastei oitenta e cinco reais" },
    { role: "bino", text: `Entendi.\n\n${question}` },
  ]);
  assertEquals(flow.kind, "complete");
  if (flow.kind === "complete") {
    assertEquals(flow.draft.kind, "despesa");
    assertEquals(flow.draft.value, 85);
    assertEquals(flow.draft.category, "alimentacao");
  }
  assertEquals(
    structuredExpenseCategoryQuestion({
      ...intent,
      launch: { ...intent.launch, value: null },
    }),
    null,
  );
});

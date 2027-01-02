// Testes do Bino — motor1 roteador (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  FALLBACK_KEYS,
  binoChatRequest,
  geminiOk,
  jsonOk,
  semDadosHandlers,
  setFallbackEnv,
  setSupabaseEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  chat50,
  motor1WebScenario,
  pendingAction50,
} from "./index.test-helpers-receipt-motor.ts";
import {
  CLOSE_KEY,
  CLOSE_PLANNED,
  CLOSE_TRIP,
  CLOSE_USER,
  CLOSE_VEHICLE,
  canonicalHandlers,
  setServiceEnv,
} from "./index.test-helpers-skill-voice-batch.ts";
import {
  handleRequest,
  preservedFromProposals,
  resetRateLimits,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("motor1: resposta de lote e abrir viagem vetam a rota técnica", async () => {
  for (
    const scenario of [
      {
        text: "pneu",
        history: [
          { role: "user", text: "lança 300 e 200" },
          {
            role: "bino",
            text:
              "Anotei os lançamentos: item 1: lançamento R$ 300,00; item 2: lançamento R$ 200,00. O item 2 foi gasto com o quê? Pedágio, comida, hotel, manutenção...? Não montei o lote incompleto.",
          },
        ],
      },
      {
        text: "O truck foi abastecido com gasolina por engano, o que faço?",
        history: [],
        technical: true,
      },
      { text: "lança 300 de conserto do freio", history: [] },
      { text: "anota 300 pro mecânico do truck", history: [] },
      {
        text: "Serra",
        history: [
          { role: "user", text: "lança um frete de 5000 e 200 de pedágio" },
          {
            role: "bino",
            text:
              "Anotei os lançamentos: item 1: frete R$ 5.000,00; item 2: despesa R$ 200,00. Pra montar o lote inteiro sem descartar item nenhum, me fala a origem do item 1.",
          },
        ],
      },
      { text: "inicia uma viagem com o truck", history: [] },
      { text: "começa uma viagem na serra", history: [] },
    ]
  ) {
    resetRateLimits();
    const restoreEnv = setFallbackEnv(FALLBACK_KEYS);
    const restoreSupabase = setSupabaseEnv();
    const restoreService = setServiceEnv();
    const { calls, restore } = stubFetch({
      ...canonicalHandlers(CLOSE_USER, {
        "bino_kb_docs": () => jsonOk([]),
        ...semDadosHandlers(),
        "profiles?": () => jsonOk([]),
        "rpc/bino_record_usage": () =>
          jsonOk("00000000-0000-4000-8000-000000000003"),
        "generativelanguage.googleapis.com": () =>
          geminiOk(
            '{"reply":"Estou aqui com você nessa.","intent":{"kind":"conversa","launch":null,"launches":[],"simulation":null,"question":null}}',
          ),
      }),
    });
    try {
      const response = await handleRequest(binoChatRequest(CLOSE_USER, {
        role: "chat",
        text: scenario.text,
        history: scenario.history,
      }));
      assertEquals(response.status, 200, scenario.text);
      assertEquals(
        calls.filter((call) => call.url.includes("bino_kb_docs")).length,
        "technical" in scenario && scenario.technical ? 1 : 0,
        scenario.text,
      );
      const usage = calls.find((call) =>
        call.url.includes("rpc/bino_record_usage")
      );
      // Abrir viagem pode fechar determinístico sem evento de uso;
      // quando há telemetria, a rota é financeira.
      if (usage) {
        assertEquals(
          usage.body.p_route,
          "technical" in scenario && scenario.technical
            ? "tecnica"
            : "financeira",
          scenario.text,
        );
      }
    } finally {
      restore();
      restoreService();
      restoreSupabase();
      restoreEnv();
    }
  }
});

Deno.test("motor1 web: dado vivo com kill-switch ligado busca, cita fonte do metadata e debita no sucesso", async () => {
  const { response, body, calls } = await motor1WebScenario({
    text: "estava em -29.9004, -50.2221, qual o valor atual da multa do tacografo?",
    enabled: true,
  });
  assertEquals(response.status, 200);
  assert(String(body.reply).includes("Fontes: ANTT oficial (gov.br)"));
  const webCall = calls.find((call) =>
    new URL(call.url).hostname === "generativelanguage.googleapis.com" &&
    (call.body as { tools?: unknown }).tools
  );
  assert(webCall, "chamada com google_search");
  const promptText = JSON.stringify(webCall.body);
  assert(promptText.includes("google_search"));
  // Consulta sanitizada: coordenada não sai, contexto financeiro também não.
  assert(!promptText.includes("-29.9004"));
  assert(!promptText.includes("viagem aberta"));
  assert(calls.some((call) => call.url.includes("rpc/bino_reserve_web_search")));
  assert(calls.some((call) => call.url.includes("rpc/bino_commit_web_search")));
  assert(!calls.some((call) => call.url.includes("rpc/bino_release_web_search")));
  const usage = calls.find((call) => call.url.includes("rpc/bino_record_usage"));
  assertEquals(usage?.body.p_web_search, true);
  assertEquals(usage?.body.p_web_search_status, "sucesso");
  assertEquals(usage?.body.p_web_sources, ["gov.br"]);
});

Deno.test("motor1 web: kill-switch desligado por padrão nunca busca", async () => {
  const { response, calls } = await motor1WebScenario({
    text: "qual o valor atual da multa do tacografo?",
    enabled: false,
  });
  assertEquals(response.status, 200);
  assert(!calls.some((call) => call.url.includes("bino_reserve_web_search")));
  assert(
    !calls.some((call) =>
      JSON.stringify(call.body).includes("google_search")
    ),
  );
  const usage = calls.find((call) => call.url.includes("rpc/bino_record_usage"));
  assertEquals(usage?.body.p_web_search, false);
  assertEquals(usage?.body.p_web_search_status, null);
});

Deno.test("motor1 web: ficha forte sem dado vivo fica só na biblioteca mesmo ligada", async () => {
  const { response, calls } = await motor1WebScenario({
    text: "O que significa a luz do arla acesa no painel?",
    enabled: true,
  });
  assertEquals(response.status, 200);
  assert(!calls.some((call) => call.url.includes("bino_reserve_web_search")));
});

Deno.test("motor1 web: 403 do grounding cai na biblioteca com aviso, sem debitar e sem 5xx", async () => {
  const { response, body, calls } = await motor1WebScenario({
    text: "qual o valor atual da multa do tacografo?",
    enabled: true,
    webStatus: 403,
  });
  assertEquals(response.status, 200);
  assert(String(body.reply).includes("ao vivo"));
  assert(calls.some((call) => call.url.includes("rpc/bino_release_web_search")));
  assert(!calls.some((call) => call.url.includes("rpc/bino_commit_web_search")));
  const usage = calls.find((call) => call.url.includes("rpc/bino_record_usage"));
  assertEquals(usage?.body.p_web_search, false);
  assertEquals(usage?.body.p_web_search_status, "fallback");
});

Deno.test("motor1 web: subteto cheio responde pela biblioteca com aviso, sem chamar a busca", async () => {
  const { response, body, calls } = await motor1WebScenario({
    text: "qual o valor atual da multa do tacografo?",
    enabled: true,
    reserveAllowed: false,
  });
  assertEquals(response.status, 200);
  assert(String(body.reply).includes("ao vivo"));
  assert(
    !calls.some((call) =>
      JSON.stringify(call.body).includes("google_search")
    ),
  );
  const usage = calls.find((call) => call.url.includes("rpc/bino_record_usage"));
  assertEquals(usage?.body.p_web_search_status, "limite");
});

Deno.test("motor1 web: proposta pendente veta técnica e busca mesmo ligada", async () => {
  const { response, calls } = await motor1WebScenario({
    text: "qual o valor atual da multa do tacografo?",
    enabled: true,
    pending: true,
  });
  assertEquals(response.status, 200);
  assertEquals(
    calls.filter((call) => call.url.includes("bino_kb_docs")).length,
    0,
  );
  assert(!calls.some((call) => call.url.includes("bino_reserve_web_search")));
  assert(
    !calls.some((call) =>
      JSON.stringify(call.body).includes("google_search")
    ),
  );
});

Deno.test("motor1 web: fallback sem fontes preserva tokens da chamada de busca", async () => {
  const { response, calls } = await motor1WebScenario({
    text: "qual o valor atual da multa do tacografo?",
    enabled: true,
    webNoSources: true,
  });
  assertEquals(response.status, 200);
  const usage = calls.find((call) => call.url.includes("rpc/bino_record_usage"));
  assertEquals(usage?.body.p_web_search_status, "fallback");
  assertEquals(usage?.body.p_input_tokens, 100);
  assertEquals(usage?.body.p_output_tokens, 40);
});

Deno.test("5.0 texto puro limpa proposta, lote, habilidade e preservado sem modelo", async () => {
  const proposal = {
    kind: "despesa",
    idempotencyKey: CLOSE_KEY,
    version: 1,
    tripId: CLOSE_TRIP,
    tripLabel: "Osório → São Paulo",
    value: 50,
    category: "pedagio",
    categoryLabel: "Pedágio",
    date: "2026-12-28",
  };
  const preserved = preservedFromProposals([proposal as never]);
  assert(preserved);
  const scenarios: Array<[string, ReturnType<typeof pendingAction50>, string]> = [
    ["proposta", pendingAction50("montar_lancamento", proposal), "cancelei. Não lancei nada"],
    ["lote", pendingAction50("montar_lancamentos", {
      idempotencyKey: CLOSE_KEY,
      tripId: CLOSE_TRIP,
      tripLabel: "Osório → São Paulo",
      version: 1,
      items: [proposal, { ...proposal, idempotencyKey: CLOSE_PLANNED }],
    }), "cancelei esses lançamentos"],
    ["abrir com preservado", pendingAction50("gerir_viagem", {
      name: "abrir_viagem",
      idempotencyKey: CLOSE_KEY,
      version: 1,
      vehicleId: CLOSE_VEHICLE,
      vehicleLabel: "Scania R450 2021",
      preservedLaunch: preserved,
    }), "cancelei tudo"],
    ["fechar", pendingAction50("gerir_viagem", {
      name: "fechar_viagem",
      idempotencyKey: CLOSE_KEY,
      version: 1,
      tripId: CLOSE_TRIP,
      tripLabel: "Osório → São Paulo",
      plannedFreights: [],
    }), "Não fechei viagem"],
    ["preservado", pendingAction50("lancamento_preservado", {
      preservedLaunch: preserved,
    }), "descartei. Não lancei nada"],
  ];
  for (const [name, pending, expected] of scenarios) {
    const { response, body, calls } = await chat50("deixa pra lá", pending);
    assertEquals(response.status, 200, name);
    assert(String(body.reply).includes(expected), `${name}: ${body.reply}`);
    const resolved = calls.filter((call) =>
      call.url.includes("rpc/bino_resolve_pending_action")
    );
    assertEquals(resolved.length, 1, name);
    assertEquals(resolved[0].body.p_status, "cancelled", name);
    assertEquals(
      (resolved[0].body.p_result as Record<string, unknown>).entire_state,
      true,
      name,
    );
    assert(
      !calls.some((call) =>
        call.url.includes("bino_pending_actions") && call.method === "POST"
      ),
      `${name}: nenhum pendente novo`,
    );
    assert(
      !calls.some((call) => new URL(call.url).hostname === "generativelanguage.googleapis.com"),
      `${name}: sem modelo`,
    );
  }
});

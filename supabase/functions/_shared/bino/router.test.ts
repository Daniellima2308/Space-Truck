// Testes do porteiro do Motor 1 (PR 4.1): roteamento determinístico,
// trava financeira absoluta e busca na biblioteca técnica.
// Rodar com: deno test --allow-env supabase/functions/_shared/bino/router.test.ts

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { routeBinoTurn } from "./router.ts";
import {
  buildTechnicalPrompt,
  searchKbDocs,
  type BinoKbDoc,
} from "./kb.ts";

const base = {
  hasImage: false,
  hasPendingAction: false,
  hasPreservedLaunch: false,
  collectingSlot: false,
};

Deno.test("roteador: dúvida técnica de texto vai para a rota técnica", () => {
  const decision = routeBinoTurn({
    ...base,
    text: "O que significa a luz do arla acesa no painel?",
  });
  assertEquals(decision.route, "tecnica");
});

Deno.test("roteador: transcrição de áudio técnica também vai para a técnica", () => {
  // O porteiro roda depois da transcrição: áudio e texto chegam iguais.
  const decision = routeBinoTurn({
    ...base,
    text: "como funciona o tacógrafo e de quanto em quanto tempo troca o disco",
  });
  assertEquals(decision.route, "tecnica");
});

Deno.test("roteador: multa e piso sem lançamento vão para a técnica", () => {
  assertEquals(
    routeBinoTurn({ ...base, text: "Quantos pontos perde numa multa grave?" })
      .route,
    "tecnica",
  );
  assertEquals(
    routeBinoTurn({ ...base, text: "Como funciona o piso mínimo do frete?" })
      .route,
    "tecnica",
  );
});

Deno.test("trava financeira: proposta pendente veta a técnica", () => {
  const decision = routeBinoTurn({
    ...base,
    hasPendingAction: true,
    text: "O que significa a luz do arla?",
  });
  assertEquals(decision.route, "financeira");
});

Deno.test("trava financeira: preservado, slot, foto e confirmar/cancelar/desfazer vetam", () => {
  const technical = "Como calibra o pneu do truck?";
  assertEquals(
    routeBinoTurn({ ...base, hasPreservedLaunch: true, text: technical }).route,
    "financeira",
  );
  assertEquals(
    routeBinoTurn({ ...base, collectingSlot: true, text: technical }).route,
    "financeira",
  );
  assertEquals(
    routeBinoTurn({ ...base, hasImage: true, text: technical }).route,
    "financeira",
  );
  for (
    const text of [
      "confirma",
      "cancela isso",
      "desfaz o último lançamento",
      "pode confirmar o cartão",
    ]
  ) {
    assertEquals(routeBinoTurn({ ...base, text }).route, "financeira", text);
  }
});

Deno.test("trava financeira: intenção de lançamento com valor pessoal veta", () => {
  for (
    const text of [
      "lança 300 de diesel no posto Graal",
      "paguei uma multa de 195 reais ontem",
      "abasteci agora aqui, 500 reais",
      "anota o pedágio de 45",
      "põe 300 de pneu",
      "troquei o pneu, 800 reais",
    ]
  ) {
    assertEquals(routeBinoTurn({ ...base, text }).route, "financeira", text);
  }
});

Deno.test("trava financeira: dúvida financeira fica na rota financeira", () => {
  for (
    const text of [
      "quanto sobrou da minha viagem?",
      "qual foi minha comissão desse frete?",
      "quanto gastei de diesel esse mês?",
      "vale a pena esse frete de 4000?",
      "simula um frete de 3000 por 800 km",
      "abre uma viagem pra mim",
      "fecha a viagem",
      "me mostra o resumo da viagem",
    ]
  ) {
    assertEquals(routeBinoTurn({ ...base, text }).route, "financeira", text);
  }
});

Deno.test("roteador: conversa comum sem sinal técnico fica na financeira", () => {
  assertEquals(
    routeBinoTurn({ ...base, text: "opa, e aí, tudo certo por aí?" }).route,
    "financeira",
  );
});

const docs: BinoKbDoc[] = [
  {
    slug: "arla-32",
    tema: "Arla 32 e luz no painel",
    body: "O Arla 32 reduz emissões. Luz acesa pede conferir nível e qualidade.",
    tags: ["arla", "painel", "emissões"],
    fonte: "Biblioteca técnica Space-Truck v1",
    versao: 1,
    vigenciaInicio: "2026-12-27",
    vigenciaFim: null,
  },
  {
    slug: "tacografo",
    tema: "Tacógrafo",
    body: "Registra velocidade e tempo de direção.",
    tags: ["tacógrafo", "disco", "fiscalização"],
    fonte: "Biblioteca técnica Space-Truck v1",
    versao: 1,
    vigenciaInicio: "2026-12-27",
    vigenciaFim: null,
  },
  {
    slug: "freio-lona",
    tema: "Freio e lona",
    body: "Lona gasta aumenta a distância de frenagem.",
    tags: ["freio", "lona", "frenagem"],
    fonte: "Biblioteca técnica Space-Truck v1",
    versao: 1,
    vigenciaInicio: "2026-12-27",
    vigenciaFim: null,
  },
  {
    slug: "pneu-calibragem",
    tema: "Pneu e calibragem",
    body: "Calibrar frio, pela tabela do fabricante do pneu e do veículo.",
    tags: ["pneu", "calibragem", "pressão"],
    fonte: "Biblioteca técnica Space-Truck v1",
    versao: 1,
    vigenciaInicio: "2026-12-27",
    vigenciaFim: null,
  },
];

Deno.test("biblioteca: busca sem acento e sem caixa acha a ficha", () => {
  const found = searchKbDocs(docs, "LUZ DO ARLA ACESA, o que e?");
  assertEquals(found[0]?.slug, "arla-32");
  const tacografo = searchKbDocs(docs, "tacografo disco");
  assertEquals(tacografo[0]?.slug, "tacografo");
});

Deno.test("biblioteca: no máximo 3 fichas e teto de 1200 tokens", () => {
  const big: BinoKbDoc[] = Array.from({ length: 6 }, (_, i) => ({
    slug: `doc-${i}`,
    tema: `Freio tema ${i}`,
    body: "freio ".repeat(2000),
    tags: ["freio"],
    fonte: "teste",
    versao: 1,
    vigenciaInicio: "2026-12-27",
    vigenciaFim: null,
  }));
  const found = searchKbDocs(big, "freio");
  assert(found.length <= 3);
  const chars = found.reduce((sum, doc) => sum + doc.body.length, 0);
  // 1200 tokens ≈ 4800 caracteres na estimativa conservadora de 4/token.
  assert(chars <= 4800, `corpo total ${chars} acima do teto`);
});

Deno.test("prompt técnico: 3 blocos, sem contexto financeiro, sem inventar número", () => {
  const prompt = buildTechnicalPrompt({
    message: "Qual o torque da roda do meu caminhão?",
    docs: [],
  });
  assert(prompt.includes("Bloco 1"));
  assert(prompt.includes("Bloco 2"));
  assert(prompt.includes("Bloco 3"));
  assert(/nunca invente torque/i.test(prompt));
  assert(/sem ficha/i.test(prompt));
  // Nenhum dado financeiro pessoal entra na rota técnica.
  for (const forbidden of ["saldo", "comissão do motorista", "viagem aberta", "lançamentos recentes"]) {
    assert(!prompt.toLowerCase().includes(forbidden), forbidden);
  }
});

Deno.test("trava financeira: intenção operacional de viagem veta a técnica", () => {
  for (const text of ["inicia uma viagem com o truck", "começa uma viagem na serra"]) {
    assertEquals(
      routeBinoTurn({ ...base, hasOperationalIntent: true, text }).route,
      "financeira",
      text,
    );
  }
});

// Testes da PR 4.2: decisão de busca web, sanitização da consulta,
// kill-switch e fontes só do groundingMetadata.
// Rodar com: deno test --allow-env supabase/functions/_shared/bino/webSearch.test.ts

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  decideWebSearch,
  groundingSources,
  isWebSearchEnabled,
  sanitizeWebQuery,
} from "./webSearch.ts";
import { assessKbCoverage, searchKbDocs, type BinoKbDoc } from "./kb.ts";

const doc = (slug: string, tema: string, body: string, tags: string[]): BinoKbDoc => ({
  slug,
  tema,
  body,
  tags,
  fonte: "teste",
  versao: 1,
  vigenciaInicio: "2026-12-27",
  vigenciaFim: null,
});

const docs = [
  doc("arla-32", "Arla 32 e luz no painel", "Luz do Arla acesa pede conferir nível.", ["arla", "painel"]),
  doc("pneu-calibragem", "Pneu e calibragem", "Calibrar frio pela tabela do fabricante.", ["pneu", "calibragem", "pressão"]),
  doc("tacografo", "Tacógrafo", "Registra velocidade e tempo de direção.", ["tacógrafo", "disco"]),
];

Deno.test("kb: stopword e termo genérico não geram falso positivo", () => {
  // "como funciona" é stopword; "motor" só aparece solto no corpo de
  // nenhuma ficha aqui e "lei" não pode casar com tag por substring.
  assertEquals(searchKbDocs(docs, "como funciona o motor do caminhão?"), []);
  assertEquals(searchKbDocs(docs, "qual a lei que vale para o motorista?"), []);
  assertEquals(searchKbDocs(docs, "o que significa isso no veículo?"), []);
});

Deno.test("kb: cobertura forte só com pontuação mínima de verdade", () => {
  const strong = assessKbCoverage(docs, "luz do arla acesa no painel");
  assertEquals(strong.docs[0]?.slug, "arla-32");
  assertEquals(strong.sufficient, true);
  const weak = assessKbCoverage(docs, "disco");
  assertEquals(weak.sufficient, false);
});

Deno.test("busca web: kill-switch nasce desligado e só liga com true explícito", () => {
  assertEquals(isWebSearchEnabled(undefined), false);
  assertEquals(isWebSearchEnabled(""), false);
  assertEquals(isWebSearchEnabled("false"), false);
  assertEquals(isWebSearchEnabled("sim"), false);
  assertEquals(isWebSearchEnabled("true"), true);
  assertEquals(isWebSearchEnabled(" TRUE "), true);
  assertEquals(isWebSearchEnabled("1"), true);
  // Override de teste vence o ambiente.
  assertEquals(isWebSearchEnabled("false", true), true);
  assertEquals(isWebSearchEnabled("true", false), false);
});

Deno.test("busca web: desligada nunca dispara, mesmo com dado vivo", () => {
  const decision = decideWebSearch({
    message: "qual o piso mínimo vigente hoje?",
    kbSufficient: false,
    enabled: false,
  });
  assertEquals(decision.shouldSearch, false);
  assertEquals(decision.reason, "desligada");
});

Deno.test("busca web: ficha forte sem dado vivo fica só na biblioteca", () => {
  const decision = decideWebSearch({
    message: "o que significa a luz do arla acesa no painel?",
    kbSufficient: true,
    enabled: true,
  });
  assertEquals(decision.shouldSearch, false);
  assertEquals(decision.reason, "biblioteca_forte");
});

Deno.test("busca web: dado vivo dispara mesmo com ficha forte", () => {
  for (
    const message of [
      "qual o valor atual da multa do tacógrafo?",
      "a rodovia está interditada hoje?",
      "qual a tabela vigente do piso mínimo?",
      "mudou a lei do descanso esse ano?",
      "qual o preço atual do pneu 295?",
    ]
  ) {
    const decision = decideWebSearch({ message, kbSufficient: true, enabled: true });
    assertEquals(decision.shouldSearch, true, message);
    assertEquals(decision.reason, "dado_vivo", message);
  }
});

Deno.test("busca web: específico ou biblioteca insuficiente dispara", () => {
  const specific = decideWebSearch({
    message: "qual o torque da roda do Scania R450 2019?",
    kbSufficient: true,
    enabled: true,
  });
  assertEquals(specific.shouldSearch, true);
  assertEquals(specific.reason, "especifico");
  const fault = decideWebSearch({
    message: "o que é o código de falha P0123 no painel?",
    kbSufficient: true,
    enabled: true,
  });
  assertEquals(fault.shouldSearch, true);
  const insufficient = decideWebSearch({
    message: "como funciona o retarder em descida longa?",
    kbSufficient: false,
    enabled: true,
  });
  assertEquals(insufficient.shouldSearch, true);
  assertEquals(insufficient.reason, "biblioteca_insuficiente");
});

Deno.test("busca web: sanitização tira CPF, CNPJ, placa, telefone, e-mail, coordenada e valor pessoal", () => {
  const query = sanitizeWebQuery(
    "meu CPF 123.456.789-09, CNPJ do posto 12.345.678/0001-95, placa ABC1D23, " +
      "telefone (51) 99999-8888, e-mail motorista@exemplo.com, estava em -29.9004, -50.2221 " +
      "e paguei R$ 850,00: qual o torque da roda?",
  );
  for (
    const forbidden of [
      "123.456.789-09",
      "12.345.678/0001-95",
      "ABC1D23",
      "99999-8888",
      "motorista@exemplo.com",
      "-29.9004",
      "-50.2221",
      "850",
    ]
  ) {
    assert(!query.includes(forbidden), forbidden);
  }
  assert(query.toLowerCase().includes("torque"));
});

Deno.test("busca web: sanitização tira dígitos puros de CPF, CNPJ e telefone", () => {
  const query = sanitizeWebQuery(
    "cpf 12345678909 cnpj 12345678000195 fone 51999998888 qual a regra do tacógrafo?",
  );
  assert(!query.includes("12345678909"));
  assert(!query.includes("12345678000195"));
  assert(!query.includes("51999998888"));
  assert(query.toLowerCase().includes("tacógrafo"));
});

Deno.test("busca web: sanitização tira coordenada com vírgula decimal e rotulada", () => {
  for (
    const message of [
      "estou em -29,9004; -50,2221, qual o torque da roda do Scania R450 2019?",
      "latitude -29,9004 longitude -50,2221 qual o torque da roda?",
      "lat: -29.9004, lng: -50.2221 qual o torque da roda?",
    ]
  ) {
    const query = sanitizeWebQuery(message);
    assert(!query.includes("29,9004") && !query.includes("29.9004"), query);
    assert(!query.includes("50,2221") && !query.includes("50.2221"), query);
    assert(query.toLowerCase().includes("torque"), query);
  }
});

Deno.test("fontes: só do groundingMetadata, no máximo 3, título e domínio", () => {
  const sources = groundingSources({
    candidates: [{
      groundingMetadata: {
        groundingChunks: [
          { web: { uri: "https://www.gov.br/antt/piso", title: "ANTT — piso mínimo" } },
          { web: { uri: "https://www.gov.br/antt/piso", title: "ANTT — piso mínimo" } },
          { web: { uri: "https://exemplo.com.br/materia", title: "Matéria" } },
          { web: { uri: "https://outro.com/nota", title: "Nota" } },
          { web: { uri: "https://quarto.com/x", title: "Quarto" } },
          { web: { uri: "não é url", title: "Quebrada" } },
        ],
      },
    }],
  });
  assertEquals(sources.length, 3);
  assertEquals(sources[0], { title: "ANTT — piso mínimo", domain: "gov.br" });
  assertEquals(sources[1].domain, "exemplo.com.br");
});

Deno.test("fontes: sem groundingMetadata não há fonte inventada", () => {
  assertEquals(groundingSources({ candidates: [{ content: { parts: [{ text: "oi" }] } }] }), []);
  assertEquals(groundingSources(null), []);
  assertEquals(groundingSources({}), []);
});

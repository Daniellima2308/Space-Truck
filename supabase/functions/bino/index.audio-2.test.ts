// Testes do Bino — audio (quebra de index.test.ts
// por responsabilidade, quality/max-lines=350). Só funções puras e
// chamadas simuladas, sem rede e sem chave real.
// Rodar com: deno test --allow-env supabase/functions/bino/
import {
  PROPOSAL_CTX,
  geminiOk,
  setFallbackEnv,
  stubFetch,
} from "./index.test-helpers-fetch.ts";
import {
  parseProposal,
  transcribeAudio,
} from "./index.ts";
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";

Deno.test("áudio: marcador de sem fala com aspas e pontuação é sem fala", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const { restore } = stubFetch({
    "generativelanguage.googleapis.com": () => geminiOk('"[sem fala]."'),
  });
  try {
    const result = await transcribeAudio({ data: "AAAA", mimeType: "audio/webm" });
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "audio_sem_fala");
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("áudio: API_KEY_INVALID no 400 é configuração definitiva", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const { restore } = stubFetch({
    "generativelanguage.googleapis.com": () =>
      new Response(
        JSON.stringify({
          error: {
            code: 400,
            message: "API key not valid",
            details: [{ reason: "API_KEY_INVALID" }],
          },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
  });
  try {
    const result = await transcribeAudio({ data: "AAAA", mimeType: "audio/webm" });
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "audio_configuracao");
    assertEquals(result.definitive, true);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("áudio: modelo só de texto no 400 é configuração definitiva", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste" });
  const { restore } = stubFetch({
    "generativelanguage.googleapis.com": () =>
      new Response(
        JSON.stringify({
          error: {
            code: 400,
            message:
              "Audio input modality is not enabled for this model.",
            status: "INVALID_ARGUMENT",
          },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
  });
  try {
    const result = await transcribeAudio({ data: "AAAA", mimeType: "audio/webm" });
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "audio_configuracao");
    assertEquals(result.definitive, true);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("áudio: base64 corrompido no 400 continua áudio inválido", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "chave-teste" });
  const { restore } = stubFetch({
    "generativelanguage.googleapis.com": () =>
      new Response(
        JSON.stringify({
          error: {
            code: 400,
            message:
              "Invalid value at 'contents[0].parts[1].inline_data.data' (TYPE_BYTES), Base64 decoding failed",
            status: "INVALID_ARGUMENT",
          },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
  });
  try {
    const result = await transcribeAudio({ data: "AAAA", mimeType: "audio/webm" });
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "audio_invalido");
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("áudio: transcrição longa demais não é cortada em silêncio", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const { restore } = stubFetch({
    "generativelanguage.googleapis.com": () => geminiOk("a".repeat(4001)),
  });
  try {
    const result = await transcribeAudio({ data: "AAAA", mimeType: "audio/webm" });
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "audio_muito_longo");
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("áudio: transcrição interrompida por MAX_TOKENS é recusada", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const { restore } = stubFetch({
    "generativelanguage.googleapis.com": () =>
      new Response(
        JSON.stringify({
          candidates: [{
            content: { parts: [{ text: "pergunta cortada no meio" }] },
            finishReason: "MAX_TOKENS",
          }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
  });
  try {
    const result = await transcribeAudio({ data: "AAAA", mimeType: "audio/webm" });
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "audio_muito_longo");
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("áudio: bloqueio de segurança no finishReason é terminal", async () => {
  const restoreEnv = setFallbackEnv({ GEMINI_API_KEY: "teste-gemini" });
  const { restore } = stubFetch({
    "generativelanguage.googleapis.com": () =>
      new Response(
        JSON.stringify({
          candidates: [{ finishReason: "SAFETY" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
  });
  try {
    const result = await transcribeAudio({ data: "AAAA", mimeType: "audio/webm" });
    assertEquals(result.ok, false);
    assertEquals(result.reasonCode, "audio_invalido");
    assertEquals(result.status, 422);
  } finally {
    restore();
    restoreEnv();
  }
});

Deno.test("proposta: despesa de pedágio com verbo e valor", () => {
  const proposal = parseProposal("lança 45,90 de pedágio aí", PROPOSAL_CTX);
  assert(proposal !== null);
  assertEquals(proposal.kind, "despesa");
  assertEquals(proposal.category, "pedagio");
  assertEquals(proposal.categoryLabel, "Pedágio");
  assertEquals(proposal.value, 45.9);
  assertEquals(proposal.tripId, PROPOSAL_CTX.tripId);
  assertEquals(proposal.date, "2026-12-15");
  assertEquals(proposal.idempotencyKey, PROPOSAL_CTX.idempotencyKey);
});

Deno.test("proposta: abastecimento com posto e litros", () => {
  const proposal = parseProposal(
    "registra abastecimento de R$ 1.240 no posto Graal, 200 litros de diesel, tanque cheio, km 100900",
    PROPOSAL_CTX,
  );
  assert(proposal !== null);
  assertEquals(proposal.kind, "abastecimento");
  assertEquals(proposal.value, 1240);
  assertEquals(proposal.station, "Posto Graal");
  assertEquals(proposal.liters, 200);
});

Deno.test("proposta: abastecimento sem posto nem litros ainda propõe", () => {
  const proposal = parseProposal("anota 300 reais de diesel, foi parcial, km 100900", PROPOSAL_CTX);
  assert(proposal !== null);
  assertEquals(proposal.kind, "abastecimento");
  assertEquals(proposal.value, 300);
  assertEquals(proposal.station, undefined);
  assertEquals(proposal.liters, undefined);
});

Deno.test("proposta: frete com origem e destino", () => {
  const proposal = parseProposal(
    "lança um frete de Osório pra São Paulo por 5000 reais",
    PROPOSAL_CTX,
  );
  assert(proposal !== null);
  assertEquals(proposal.kind, "frete");
  assertEquals(proposal.origin, "Osório");
  assertEquals(proposal.destination, "São Paulo");
  assertEquals(proposal.value, 5000);
});

Deno.test("proposta: frete sem rota não propõe", () => {
  assertEquals(parseProposal("lança um frete de 5000 reais", PROPOSAL_CTX), null);
});

Deno.test("proposta: sem verbo de lançamento não propõe", () => {
  assertEquals(parseProposal("paguei 45 de pedágio hoje", PROPOSAL_CTX), null);
  assertEquals(parseProposal("quanto gastei de pedágio?", PROPOSAL_CTX), null);
});

Deno.test("proposta: abasteci/abastecer também é verbo de lançamento", () => {
  const proposal = parseProposal(
    "abasteci 300 de diesel no posto Graal, enchi o tanque, km 100900",
    PROPOSAL_CTX,
  );
  assert(proposal !== null);
  assertEquals(proposal.kind, "abastecimento");
  assertEquals(proposal.value, 300);
  assertEquals(proposal.station, "Posto Graal");
  const infinitive = parseProposal("abastecer 250 reais de diesel, tanque cheio, km 100900", PROPOSAL_CTX);
  assert(infinitive !== null);
  assertEquals(infinitive.kind, "abastecimento");
  assertEquals(infinitive.value, 250);
});

Deno.test("proposta: despesa não carrega a frase inteira como descrição", () => {
  const proposal = parseProposal("lança 85 de alimentação", PROPOSAL_CTX);
  assert(proposal !== null);
  assertEquals(proposal.category, "alimentacao");
  assertEquals(proposal.description, undefined);
  const generic = parseProposal("adiciona uma despesa de 80 reais", PROPOSAL_CTX);
  assert(generic !== null);
  assertEquals(generic.description, undefined);
});

Deno.test("proposta: valor inválido ou absurdo não propõe", () => {
  assertEquals(parseProposal("lança 0 de pedágio", PROPOSAL_CTX), null);
  assertEquals(parseProposal("lança -50 reais de pedágio", PROPOSAL_CTX), null);
  assertEquals(
    parseProposal("lança R$ 2.000.000 de pedágio", PROPOSAL_CTX),
    null,
  );
  assertEquals(parseProposal("lança pedágio aí pra mim", PROPOSAL_CTX), null);
});

Deno.test("proposta: despesa genérica cai em outros, alimentação tem categoria", () => {
  const generic = parseProposal("adiciona uma despesa de 80 reais", PROPOSAL_CTX);
  assert(generic !== null);
  assertEquals(generic.category, "outros");
  const food = parseProposal("bota 65,50 de almoço", PROPOSAL_CTX);
  assert(food !== null);
  assertEquals(food.category, "alimentacao");
  const hotel = parseProposal("coloca 180 de hospedagem", PROPOSAL_CTX);
  assert(hotel !== null);
  assertEquals(hotel.category, "hospedagem");
});

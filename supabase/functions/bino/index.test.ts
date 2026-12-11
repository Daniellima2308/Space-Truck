// Testes da Fase 1 do Bino — só funções puras, sem rede e sem chave.
// Rodar com: deno test --allow-env supabase/functions/bino/index.test.ts
// (não rodado nesta entrega: execução bloqueada no repositório.)

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  applyRules,
  BINO_PERSONA_BASE,
  checkRateLimit,
  decodeJwtSub,
  isAdminUserId,
  resetRateLimits,
  ROLES,
  sanitizeText,
  SYSTEM_PROMPTS,
  validateBinoBody,
} from "./index.ts";

// ---------------------------------------------------------------------------
// Camada de regras pt-BR
// ---------------------------------------------------------------------------

Deno.test("regras: texto limpo de caminhoneiro é liberado", () => {
  const result = applyRules(
    "Qual o melhor posto na BR-101 entre Osório e Florianópolis?",
  );
  assertEquals(result.decision, "allow");
  assertEquals(result.reason, null);
  assertEquals(result.category, null);
});

Deno.test("regras: política vai para revisão (hold), não apaga sozinho", () => {
  const result = applyRules("Vocês viram o que o PT fez na eleição?");
  assertEquals(result.decision, "hold");
  assertEquals(result.category, "politica");
  assert(result.reason !== null && result.reason.length > 0);
});

Deno.test("regras: nome de candidato vai para revisão", () => {
  const result = applyRules("Votem em Bolsonaro em 2026");
  assertEquals(result.decision, "hold");
  assertEquals(result.category, "politica");
});

Deno.test("regras: golpe de dinheiro fácil é rejeitado", () => {
  const result = applyRules(
    "Ganhe dinheiro fácil! Manda pix de R$ 100 que vira R$ 1000",
  );
  assertEquals(result.decision, "reject");
  assertEquals(result.category, "golpe");
});

Deno.test("regras: pix dobrado é rejeitado", () => {
  const result = applyRules("Pix de R$ 50 dobra para R$ 100 na hora");
  assertEquals(result.decision, "reject");
  assertEquals(result.category, "golpe");
});

Deno.test("regras: pedir depósito via pix é rejeitado", () => {
  const result = applyRules("Deposita na minha conta o valor do frete antes");
  assertEquals(result.decision, "reject");
  assertEquals(result.category, "golpe");
});

Deno.test("regras: pix normal de frete NÃO é golpe", () => {
  // "Pix" sozinho é pagamento comum de frete — não pode virar falso positivo.
  const result = applyRules(
    "O cliente pagou o frete via pix ontem, caiu certinho.",
  );
  assertEquals(result.decision, "allow");
});

Deno.test("regras: ofensa explícita é rejeitada", () => {
  const result = applyRules("Seu viado, sai da frente");
  assertEquals(result.decision, "reject");
  assertEquals(result.category, "ofensa");
});

Deno.test("regras: xingamento de briga vai para revisão", () => {
  const result = applyRules("Filho da puta, tu bateu no meu caminhão");
  assertEquals(result.decision, "hold");
  assertEquals(result.category, "briga");
});

Deno.test("regras: link de WhatsApp vai para revisão", () => {
  const result = applyRules(
    "Frete bom aqui, chama no grupo https://chat.whatsapp.com/abc123",
  );
  assertEquals(result.decision, "hold");
  assertEquals(result.category, "golpe");
});

Deno.test("regras: dados sensíveis vão para revisão", () => {
  const result = applyRules("Meu CPF é 123.456.789-09, me chama");
  assertEquals(result.decision, "hold");
  assertEquals(result.category, "dados_sensiveis");
});

Deno.test("regras: adiantamento de frete legítimo NÃO é golpe", () => {
  const result = applyRules(
    "A empresa paga 40% de adiantamento do frete na saída.",
  );
  assertEquals(result.decision, "allow");
});

// ---------------------------------------------------------------------------
// Sanitização (privacidade)
// ---------------------------------------------------------------------------

Deno.test("sanitizar: CPF formatado é mascarado", () => {
  const result = sanitizeText("Meu CPF é 123.456.789-09, ok?");
  assertEquals(result.text, "Meu CPF é [CPF removido], ok?");
  assert(result.removed.includes("CPF"));
});

Deno.test("sanitizar: CPF só com dígitos é mascarado", () => {
  const result = sanitizeText("CPF 12345678909");
  assertEquals(result.text, "CPF [CPF removido]");
  assert(result.removed.includes("CPF"));
});

Deno.test("sanitizar: placa antiga com e sem hífen é mascarada", () => {
  const comHifen = sanitizeText("Placa do caminhão ABC-1234");
  assertEquals(comHifen.text, "Placa do caminhão [placa removida]");
  const semHifen = sanitizeText("Placa do caminhão ABC1234");
  assertEquals(semHifen.text, "Placa do caminhão [placa removida]");
  assert(comHifen.removed.includes("placa"));
});

Deno.test("sanitizar: placa Mercosul é mascarada", () => {
  const result = sanitizeText("A placa nova é BRA2E19");
  assertEquals(result.text, "A placa nova é [placa removida]");
  assert(result.removed.includes("placa"));
});

Deno.test("sanitizar: telefone e e-mail são mascarados", () => {
  const result = sanitizeText(
    "Me liga no (51) 99876-5432 ou manda e-mail para teste@exemplo.com",
  );
  assertEquals(
    result.text,
    "Me liga no [telefone removido] ou manda e-mail para [e-mail removido]",
  );
  assert(result.removed.includes("telefone"));
  assert(result.removed.includes("e-mail"));
});

Deno.test("sanitizar: conta bancária é mascarada", () => {
  const result = sanitizeText(
    "Deposita na agência 1234 conta 56789-0 por favor",
  );
  assertEquals(result.text, "Deposita na [conta bancária removida] por favor");
  assert(result.removed.includes("conta bancária"));
});

Deno.test("sanitizar: texto limpo não muda", () => {
  const result = sanitizeText("Frete de Osório para São Paulo, R$ 2.500");
  assertEquals(result.text, "Frete de Osório para São Paulo, R$ 2.500");
  assertEquals(result.removed, []);
});

// ---------------------------------------------------------------------------
// Rate limit
// ---------------------------------------------------------------------------

Deno.test("rate limit: chat permite até o limite e depois bloqueia", () => {
  resetRateLimits();
  for (let i = 1; i <= 30; i++) {
    const result = checkRateLimit("usuario-1", "chat", {
      chatLimit: 30,
      today: "2026-12-10",
    });
    assert(result.allowed, `chamada ${i} deveria ser permitida`);
    assertEquals(result.used, i);
  }
  const bloqueado = checkRateLimit("usuario-1", "chat", {
    chatLimit: 30,
    today: "2026-12-10",
  });
  assertEquals(bloqueado.allowed, false);
  assertEquals(bloqueado.remaining, 0);
});

Deno.test("rate limit: moderação tem limite próprio, maior que o do chat", () => {
  resetRateLimits();
  // 30 chamadas de chat não afetam o balde de moderação.
  for (let i = 0; i < 30; i++) {
    checkRateLimit("usuario-2", "chat", { chatLimit: 30, today: "2026-12-10" });
  }
  const mod = checkRateLimit("usuario-2", "moderator", {
    moderationLimit: 100,
    today: "2026-12-10",
  });
  assertEquals(mod.allowed, true);
  assertEquals(mod.bucket, "moderacao");
  assertEquals(mod.used, 1);
});

Deno.test("rate limit: outro usuário não é afetado", () => {
  resetRateLimits();
  for (let i = 0; i < 30; i++) {
    checkRateLimit("usuario-a", "chat", { chatLimit: 30, today: "2026-12-10" });
  }
  const outro = checkRateLimit("usuario-b", "chat", {
    chatLimit: 30,
    today: "2026-12-10",
  });
  assertEquals(outro.allowed, true);
  assertEquals(outro.used, 1);
});

Deno.test("rate limit: virada do dia zera o contador", () => {
  resetRateLimits();
  for (let i = 0; i < 30; i++) {
    checkRateLimit("usuario-3", "chat", { chatLimit: 30, today: "2026-12-10" });
  }
  assertEquals(
    checkRateLimit("usuario-3", "chat", { chatLimit: 30, today: "2026-12-10" })
      .allowed,
    false,
  );
  const diaSeguinte = checkRateLimit("usuario-3", "chat", {
    chatLimit: 30,
    today: "2026-12-11",
  });
  assertEquals(diaSeguinte.allowed, true);
  assertEquals(diaSeguinte.used, 1);
});

// ---------------------------------------------------------------------------
// JWT (decodificação do `sub`)
// ---------------------------------------------------------------------------

function base64url(value: string): string {
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

Deno.test("jwt: extrai o sub do payload", () => {
  const payload = base64url(JSON.stringify({ sub: "usuario-123", role: "authenticated" }));
  const token = `cabecalho.${payload}.assinatura`;
  assertEquals(decodeJwtSub(token), "usuario-123");
});

Deno.test("jwt: token inválido retorna null", () => {
  assertEquals(decodeJwtSub("nao-e-um-jwt"), null);
  assertEquals(decodeJwtSub("a.b"), null);
  assertEquals(decodeJwtSub("a.b.c"), null); // payload "b" não é JSON válido
});

// ---------------------------------------------------------------------------
// Validação do body
// ---------------------------------------------------------------------------

Deno.test("validar body: aceita role chat com texto", () => {
  const result = validateBinoBody({ role: "chat", text: "Olá, Bino" });
  assertEquals(result.ok, true);
  if (result.ok) {
    assertEquals(result.role, "chat");
    assertEquals(result.text, "Olá, Bino");
  }
});

Deno.test("validar body: aceita o campo message no lugar de text", () => {
  const result = validateBinoBody({ role: "feed", message: "Avisos na BR-101?" });
  assertEquals(result.ok, true);
});

Deno.test("validar body: role inválido é rejeitado", () => {
  const result = validateBinoBody({ role: "superadmin", text: "oi" });
  assertEquals(result.ok, false);
  if (!result.ok) assertEquals(result.reasonCode, "invalid_role");
});

Deno.test("validar body: texto vazio é rejeitado", () => {
  const result = validateBinoBody({ role: "chat", text: "   " });
  assertEquals(result.ok, false);
  if (!result.ok) assertEquals(result.reasonCode, "empty_text");
});

Deno.test("validar body: texto acima de 4000 caracteres é rejeitado", () => {
  const result = validateBinoBody({ role: "chat", text: "a".repeat(4001) });
  assertEquals(result.ok, false);
  if (!result.ok) assertEquals(result.reasonCode, "text_too_long");
});

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

Deno.test("admin: só user_id listado é admin", () => {
  assertEquals(isAdminUserId("daniel-id", "daniel-id, outro-id"), true);
  assertEquals(isAdminUserId("qualquer-um", "daniel-id, outro-id"), false);
  assertEquals(isAdminUserId("daniel-id", ""), false);
});

// ---------------------------------------------------------------------------
// Persona v1 — a mesma para todos os papéis e todos os usuários
// ---------------------------------------------------------------------------

Deno.test("persona: todos os papéis carregam a mesma base do Bino", () => {
  for (const role of ROLES) {
    assert(
      SYSTEM_PROMPTS[role].startsWith(BINO_PERSONA_BASE),
      `papel ${role} não começa com a base da persona`,
    );
  }
});

Deno.test("persona: o Bino se apresenta como ele mesmo, nunca como outra IA", () => {
  for (const role of ROLES) {
    assert(SYSTEM_PROMPTS[role].includes("alienígena verde do Space-Truck"));
    assert(SYSTEM_PROMPTS[role].includes("Sou o Bino, a IA do Space-Truck"));
    assert(SYSTEM_PROMPTS[role].includes("nunca se apresente como Gemini, ChatGPT ou outra IA"));
  }
});

Deno.test("persona: nunca inventar e nunca falar como robô de empresa", () => {
  for (const role of ROLES) {
    assert(SYSTEM_PROMPTS[role].includes("Não sei isso, não vou inventar"));
    assert(SYSTEM_PROMPTS[role].includes("Nunca fale como robô de empresa"));
    // "Prezado usuário" só aparece como exemplo do que é proibido.
    assert(SYSTEM_PROMPTS[role].includes("nada de 'Prezado usuário'"));
  }
});

Deno.test("persona: moderador continua respondendo só em JSON e segurando na dúvida", () => {
  assert(SYSTEM_PROMPTS.moderator.includes("SOMENTE com JSON válido"));
  assert(SYSTEM_PROMPTS.moderator.includes('"hold"'));
  assert(SYSTEM_PROMPTS.moderator.includes("confiança abaixo de 0,8"));
});

Deno.test("persona: chat continua com respostas curtas", () => {
  assert(SYSTEM_PROMPTS.chat.includes("no máximo 5 frases"));
});

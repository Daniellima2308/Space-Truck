import { assert, assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  classifyCancellationText,
  decodeProposalButtonId,
  encodeProposalButtonId,
  isPureWithdrawal,
  proposalButtonMatches,
} from "./cancel.ts";

const KEY = "11111111-1111-4111-8111-111111111111";

Deno.test("cancelamento: desistência pura natural é reconhecida", () => {
  for (
    const text of [
      "cancela",
      "cancelar",
      "cancela isso",
      "cancela esse lançamento",
      "deixa pra lá",
      "deixa para lá, por favor",
      "esquece isso",
      "não quero mais",
      "para com isso",
      "desiste disso",
    "cancela, deixa pra lá",
      "pode cancelar",
      "não confirma",
      "não lança",
    ]
  ) {
    assert(isPureWithdrawal(text), text);
    assertEquals(classifyCancellationText(text), "withdrawal", text);
  }
});

Deno.test("cancelamento: exceções não sequestram assinatura, negação, edição ou lançamento novo", () => {
  const cases: Array<[string, string]> = [
    ["quero cancelar minha assinatura", "subscription"],
    ["cancela a assinatura do Command", "subscription"],
    ["não cancela", "negated"],
    ["não cancela isso", "negated"],
    ["não é pra cancelar", "negated"],
    ["cancela e corrige o item 2 para 50", "mixed"],
    ["não cancela, corrige o valor para 50", "mixed"],
    ["cancela esse e lança 200 de pedágio", "mixed"],
    ["esquece isso, gastei 45 de almoço", "mixed"],
    ["cancela a multa que recebi ontem", "none"],
    ["como cancelo o envio?", "none"],
  ];
  for (const [text, expected] of cases) {
    assertEquals(classifyCancellationText(text), expected, text);
    assertEquals(isPureWithdrawal(text), false, text);
  }
});

Deno.test("botão de proposta carrega ação, chave e versão", () => {
  const confirm = encodeProposalButtonId("confirm", KEY, 3);
  const cancel = encodeProposalButtonId("cancel", KEY, 3);
  assertEquals(decodeProposalButtonId(confirm), {
    action: "confirm",
    idempotencyKey: KEY,
    version: 3,
  });
  assertEquals(decodeProposalButtonId(cancel), {
    action: "cancel",
    idempotencyKey: KEY,
    version: 3,
  });
  assert(proposalButtonMatches(confirm, KEY, 3));
  assertEquals(proposalButtonMatches(confirm, KEY, 4), false);
  assertEquals(
    proposalButtonMatches(
      confirm,
      "22222222-2222-4222-8222-222222222222",
      3,
    ),
    false,
  );
});

Deno.test("botão legado ou torto não casa com proposta atual", () => {
  for (
    const id of [
      "confirmar",
      "cancelar",
      "CONFIRMAR",
      "confirm:not-a-uuid:1",
      `confirm:${KEY}:0`,
      `confirm:${KEY}:x`,
      `confirm:${KEY}`,
    ]
  ) {
    assertEquals(decodeProposalButtonId(id), null, id);
    assertEquals(proposalButtonMatches(id, KEY, 1), false, id);
  }
});

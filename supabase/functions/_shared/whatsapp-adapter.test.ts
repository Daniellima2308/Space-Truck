import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  canonicalCardButtons,
  canonicalCardFromPayload,
  canonicalUndoButtons,
  decodeCanonicalButtonId,
  formatWhatsAppText,
  isCanonicalAllowlisted,
  parseCanonicalAllowlist,
} from "./whatsapp-adapter.ts";

const KEY = "11111111-2222-4333-8444-555555555555";
const OTHER = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

Deno.test("lista fechada só aceita UUID válido e nunca abre sozinha", () => {
  const list = parseCanonicalAllowlist(
    ` ${KEY.toUpperCase()} , lixo, ,${OTHER} `,
  );
  assertEquals(list.size, 2);
  assert(isCanonicalAllowlisted(list, KEY));
  assert(!isCanonicalAllowlisted(list, "99999999-8888-4777-8666-555555555555"));
  assert(!isCanonicalAllowlisted(parseCanonicalAllowlist(""), KEY));
  assert(!isCanonicalAllowlisted(list, null));
});

Deno.test("markdown vira formatação do WhatsApp sem HTML", () => {
  const out = formatWhatsAppText(
    "## Resumo\n**Frete** de R$ 5.400,00\nVeja [o site](https://spacetruckapp.com) e __confirme__.\n| Item | Valor |\n|---|---|\n| Diesel | R$ 300,00 |\n<script>alert(1)</script>",
  );
  assert(out.includes("*Resumo*"));
  assert(out.includes("*Frete* de R$ 5.400,00"));
  assert(out.includes("o site: https://spacetruckapp.com"));
  assert(out.includes("Diesel · R$ 300,00"));
  assert(!out.includes("**"));
  assert(!out.includes("<script>"));
});

Deno.test("cartão do payload gera botões com chave e versão dentro dos limites", () => {
  const card = canonicalCardFromPayload({
    proposal: { idempotencyKey: KEY, version: 3 },
  });
  assertEquals(card, { kind: "proposal", idempotencyKey: KEY, version: 3 });
  const buttons = canonicalCardButtons(card!);
  assertEquals(buttons.length, 2);
  for (const button of buttons) {
    assert(button.title.length <= 20);
    assert(button.id.length <= 256);
  }
  assertEquals(decodeCanonicalButtonId(buttons[0].id), {
    kind: "confirm",
    idempotencyKey: KEY,
    version: 3,
  });
  assertEquals(
    canonicalCardFromPayload({ batchProposal: { idempotencyKey: OTHER } })
      ?.kind,
    "batch",
  );
  assertEquals(
    canonicalCardFromPayload({
      skillProposal: { idempotencyKey: OTHER, version: 2 },
    })
      ?.kind,
    "skill",
  );
  assertEquals(canonicalCardFromPayload({ reply: "oi" }), null);
  assertEquals(
    canonicalCardFromPayload({ proposal: { idempotencyKey: "x" } }),
    null,
  );
});

Deno.test("desfazer único, lote e habilidade decodificam sem inventar registro", () => {
  const single = canonicalUndoButtons(
    { record: { table: "expenses", id: KEY } },
    { kind: "proposal", idempotencyKey: KEY, version: 1 },
  );
  assertEquals(decodeCanonicalButtonId(single[0].id), {
    kind: "undo",
    table: "expenses",
    id: KEY,
  });
  const batch = canonicalUndoButtons(
    { records: [{ table: "expenses", id: KEY }] },
    { kind: "batch", idempotencyKey: OTHER, version: 1 },
  );
  assertEquals(decodeCanonicalButtonId(batch[0].id), {
    kind: "undobatch",
    idempotencyKey: OTHER,
  });
  const skill = canonicalUndoButtons(
    { record: { table: "trips", id: KEY } },
    { kind: "skill", idempotencyKey: OTHER, version: 1 },
  );
  assertEquals(decodeCanonicalButtonId(skill[0].id), {
    kind: "undoskill",
    idempotencyKey: OTHER,
  });
  assertEquals(
    canonicalUndoButtons({ record: { table: "trips", id: KEY } }, null),
    [],
  );
  assertEquals(decodeCanonicalButtonId("confirmar"), null);
  assertEquals(decodeCanonicalButtonId("undo:profiles:" + KEY), null);
  assertEquals(decodeCanonicalButtonId(undefined), null);
});

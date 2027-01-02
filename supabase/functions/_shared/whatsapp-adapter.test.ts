import {
  assert,
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  canonicalCardButtons,
  canonicalCardDetails,
  canonicalCardFromPayload,
  canonicalMediaBody,
  canonicalMessageChunks,
  canonicalReprocessTripIds,
  canonicalStoredResultAllowed,
  canonicalTypedCardRoute,
  canonicalTypedCommand,
  canonicalUndoButtons,
  canonicalWhatsAppCardBody,
  decodeCanonicalButtonId,
  deliverCanonicalPlan,
  formatWhatsAppText,
  isCanonicalCardPayload,
  canonicalWhatsAppEntry,
  legacyHandoffFinishesExisting,
  isCanonicalWhatsAppConfirmed,
  isMediaConsentText,
} from "./whatsapp-adapter.ts";

const KEY = "11111111-2222-4333-8444-555555555555";
const OTHER = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

Deno.test("Command vinculado entra no núcleo sem lista de ambiente", () => {
  // Regressão do teste real da 5.2: sem WHATSAPP_CANONICAL_USER_IDS
  // preenchido, nenhum turno chegava ao núcleo e tudo caía no
  // legado. A entrada não pode depender de configuração externa.
  const base = { linkedCommand: true, wantsHuman: false, wantsSupport: false };
  assert(canonicalWhatsAppEntry({ ...base, text: "gastei 200 de pedágio" }));
  assert(canonicalWhatsAppEntry({ ...base, text: "qual a multa do tacógrafo?" }));
  assert(canonicalWhatsAppEntry({ ...base, text: "" })); // botão/mídia
  assert(!canonicalWhatsAppEntry({ ...base, linkedCommand: false, text: "gastei 200" }));
  assert(!canonicalWhatsAppEntry({ ...base, wantsHuman: true, text: "atendimento" }));
  assert(!canonicalWhatsAppEntry({ ...base, wantsSupport: true, text: "qual o preço?" }));
  assert(!canonicalWhatsAppEntry({ ...base, text: " bino " }));
  // Legenda de foto "bino" é mídia, não retorno digitado: entra
  // no núcleo em vez de cair no legado.
  assert(canonicalWhatsAppEntry({ ...base, text: "bino", type: "image" }));
  assert(canonicalWhatsAppEntry({ ...base, text: "bino", type: "audio" }));
  // Transição: pendência legada válida e desfazer legado drenam
  // no fluxo antigo; sem estado legado, tudo é canônico.
  assert(!canonicalWhatsAppEntry({ ...base, text: "confirmar", legacyHandoff: true }));
  assert(canonicalWhatsAppEntry({ ...base, text: "confirmar", legacyHandoff: false }));
});

Deno.test("áudio e foto viram contrato do núcleo sem GPS nem histórico", () => {
  assertEquals(
    canonicalMediaBody({
      kind: "audio",
      media: { data: "abc", mimeType: "audio/ogg" },
      caption: "ignora",
    }),
    { role: "chat", history: [], audio: { data: "abc", mimeType: "audio/ogg" } },
  );
  assertEquals(
    canonicalMediaBody({
      kind: "image",
      media: { data: "xyz", mimeType: "image/jpeg" },
      caption: "  comprovante do diesel  ",
    }),
    {
      role: "chat",
      history: [],
      image: { data: "xyz", mimeType: "image/jpeg" },
      message: "comprovante do diesel",
    },
  );
  const noCaption = canonicalMediaBody({
    kind: "image",
    media: { data: "xyz", mimeType: "image/jpeg" },
    caption: "   ",
  });
  assert(!("message" in noCaption));
  assert(!JSON.stringify(noCaption).includes("stationLocation"));
});

Deno.test("drenagem legada só termina trabalho existente", () => {
  const base = { type: "text", source: "text", collection: false };
  assert(legacyHandoffFinishesExisting({ ...base, text: "confirmar" }));
  assert(legacyHandoffFinishesExisting({ ...base, text: "cancela isso" }));
  assert(legacyHandoffFinishesExisting({ ...base, text: "muda o valor pra 300" }));
  assert(legacyHandoffFinishesExisting({ ...base, text: "200 litros", collection: true }));
  assert(!legacyHandoffFinishesExisting({ ...base, text: "gastei 200 de pedágio" }));
  assert(!legacyHandoffFinishesExisting({ ...base, text: "gastei 200 de pedágio", collection: true }));
  assert(!legacyHandoffFinishesExisting({ ...base, type: "image", text: "" }));
  assert(!legacyHandoffFinishesExisting({ ...base, type: "audio", text: "" }));
  assert(legacyHandoffFinishesExisting({ ...base, type: "interactive", source: "button", buttonId: `confirm:${KEY}:1`, text: "Confirmar" }));
  assert(legacyHandoffFinishesExisting({ ...base, text: "foi no painel 412500" }));
});

Deno.test("markdown vira formatação do WhatsApp sem HTML", () => {
  const out = formatWhatsAppText(
    "## Resumo\n**Frete** de R$ 5.400,00\nVeja [o site](https://spacetruckapp.com) e __confirme__.\n| Item | Valor |\n|---|---|\n| Diesel | R$ 300,00 |\n<div><b>aviso</b></div>",
  );
  assert(out.includes("*Resumo*"));
  assert(out.includes("*Frete* de R$ 5.400,00"));
  assert(out.includes("o site: https://spacetruckapp.com"));
  assert(out.includes("Diesel · R$ 300,00"));
  assert(out.includes("aviso"));
  assert(!out.includes("**"));
  assert(!out.includes("<"));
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

Deno.test("HTML aninhado não se reconstrói depois da limpeza", () => {
  const out = formatWhatsAppText("<<b>b>negrito</b> e <div<span>>texto</span>");
  assert(out.includes("negrito"));
  assert(out.includes("texto"));
  assert(!out.includes("<"));
});

Deno.test("detalhes da proposta mostram valor, categoria, data e viagem", () => {
  const details = canonicalCardDetails({
    proposal: {
      kind: "despesa",
      value: 200,
      categoryLabel: "Pedágio",
      date: "2026-12-28",
      tripLabel: "Osório para Curitiba",
    },
  });
  assert(details?.includes("Pedágio"));
  assert(details?.includes("200,00"));
  assert(details?.includes("28/12/2026"));
  assert(details?.includes("Osório para Curitiba"));
  const fuel = canonicalCardDetails({
    proposal: {
      kind: "abastecimento",
      value: 900,
      station: "Posto da Serra",
      liters: 150,
      kmCurrent: 452000,
      fullTank: true,
      date: "2026-12-27",
      tripLabel: "Viagem aberta",
    },
  });
  assert(fuel?.includes("Posto da Serra"));
  assert(fuel?.includes("150,00 litros"));
  assert(fuel?.includes("tanque cheio"));
});

Deno.test("detalhes do lote e do fechamento listam tudo antes de confirmar", () => {
  const batch = canonicalCardDetails({
    batchProposal: {
      tripLabel: "Osório para Curitiba",
      items: [
        { kind: "despesa", value: 200, categoryLabel: "Pedágio", date: "2026-12-28" },
        { kind: "abastecimento", value: 900, station: "Posto", liters: 150, fullTank: false, date: "2026-12-28" },
      ],
    },
  });
  assert(batch?.includes("1. Despesa de Pedágio"));
  assert(batch?.includes("2. Abastecimento"));
  assert(batch?.includes("Total:"));
  assert(batch?.includes("1.100,00"));
  const close = canonicalCardDetails({
    skillProposal: {
      name: "fechar_viagem",
      tripLabel: "Osório para Curitiba",
      vehicleLabel: "Scania R450",
      arrivalKm: 452300,
      plannedFreights: [{ id: KEY, label: "Curitiba para São Paulo" }],
    },
  });
  assert(close?.includes("Osório para Curitiba"));
  assert(close?.includes("452.300"));
  assert(close?.includes("Curitiba para São Paulo"));
  assertEquals(canonicalCardDetails({ reply: "oi" }), null);
});


Deno.test("cartão do WhatsApp mostra os dados uma vez, sem processo interno", () => {
  const details = canonicalCardDetails({
    proposal: {
      kind: "abastecimento",
      value: 1084.19,
      station: "VALE REDE DE POSTOS LTDA",
      liters: 181,
      date: "2026-11-27",
      tripLabel: "Viagem aberta desde 24/11",
    },
  });
  assert(details);
  const body = canonicalWhatsAppCardBody(
    "Ó, li aqui: abastecimento · R$ 1.084,19 · 181 litros · posto VALE REDE DE POSTOS LTDA · 27/11/2026.\n\nConfere aí. Se tiver certo, confirma que eu lanço.",
    details,
  );
  assertEquals(body.split("1.084,19").length - 1, 1);
  assert(body.includes("Ó, montei pra você conferir:"));
  assert(body.includes("Confere aí. Se tiver certo, confirma que eu lanço."));
  assert(!body.includes("Confira os detalhes"));
  assert(!body.includes("temporário"));
  assert(body.includes("VALE REDE DE POSTOS LTDA"));
  assert(body.includes("181"));
  assert(body.includes("27/11/2026"));
});

Deno.test("cartão de abrir viagem com lançamento segurado explica as duas confirmações", () => {
  const body = canonicalWhatsAppCardBody(
    "Segurei esse lançamento aqui pra você por até 30 minutos. Pra ele entrar, só falta abrir a viagem. Confere a abertura aí embaixo. Depois eu te mostro esse lançamento de novo pra confirmar, sem lançar nada por conta própria.",
    "- Abrir viagem no caminhão Scania R450 2021",
  );
  assert(body.includes("por até 30 minutos"));
  assert(body.includes("confirma que eu abro a viagem"));
  assert(body.includes("te mostro o lançamento de novo pra confirmar"));
  assert(!body.includes("confirma que eu lanço"));
});

Deno.test("mensagem longa divide sem descartar trecho", () => {
  const text = Array.from({ length: 80 }, (_, i) => `linha ${i} do resumo`)
    .join("\n");
  const chunks = canonicalMessageChunks(text, 300);
  assert(chunks.length > 1);
  for (const chunk of chunks) assert(chunk.length <= 300);
  assertEquals(chunks.join("\n"), text);
  const word = "x".repeat(700);
  assertEquals(canonicalMessageChunks(word, 300).join(""), word);
});

Deno.test("comando digitado só age na palavra explícita", () => {
  assertEquals(canonicalTypedCommand("CONFIRMAR"), "confirm");
  assertEquals(canonicalTypedCommand("pode lançar"), "confirm");
  assertEquals(canonicalTypedCommand("Cancelar."), "cancel");
  assertEquals(canonicalTypedCommand("DESFAZER"), "undo");
  assertEquals(canonicalTypedCommand("sim"), null);
  assertEquals(canonicalTypedCommand("não"), null);
  assertEquals(canonicalTypedCommand("confirma o frete de amanhã?"), null);
});

Deno.test("reprocesso espelha o app no confirmar e no desfazer lote", () => {
  assertEquals(
    canonicalReprocessTripIds({
      action: "confirm",
      cardPayload: { kind: "abastecimento", tripId: KEY },
      resultPayload: { ok: true },
    }),
    [KEY],
  );
  assertEquals(
    canonicalReprocessTripIds({
      action: "confirm",
      cardPayload: { kind: "despesa", tripId: KEY },
      resultPayload: { ok: true },
    }),
    [],
  );
  assertEquals(
    canonicalReprocessTripIds({
      action: "confirm",
      cardPayload: { kind: "abastecimento", tripId: KEY },
      resultPayload: { ok: false },
    }),
    [],
  );
  assertEquals(
    canonicalReprocessTripIds({
      action: "undobatch",
      cardPayload: { tripId: KEY, items: [{ kind: "despesa" }] },
      resultPayload: { ok: true, needsReprocess: true, tripIds: [OTHER] },
    }),
    [OTHER],
  );
  assertEquals(
    canonicalReprocessTripIds({
      action: "undobatch",
      cardPayload: { tripId: KEY, items: [{ kind: "frete" }] },
      resultPayload: { ok: true },
    }),
    [KEY],
  );
});

Deno.test("CANCELAR com rascunho preservado segue para a conversa", () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const past = new Date(Date.now() - 60_000).toISOString();
  // Lançamento preservado não é cartão: a palavra não confirma
  // proposta vazia, ela volta para a conversa cancelar o rascunho.
  assertEquals(
    canonicalTypedCardRoute({
      payload: { preservedLaunch: { proposal: { kind: "despesa" } } },
      expires_at: future,
    }),
    "chat",
  );
  assertEquals(
    canonicalTypedCardRoute({
      payload: { kind: "despesa", value: 200 },
      expires_at: future,
    }),
    "card",
  );
  assertEquals(
    canonicalTypedCardRoute({
      payload: { items: [{ kind: "despesa" }] },
      expires_at: future,
    }),
    "card",
  );
  assertEquals(
    canonicalTypedCardRoute({
      payload: { kind: "despesa" },
      expires_at: past,
    }),
    "missing",
  );
  assertEquals(canonicalTypedCardRoute(null), "missing");
  assert(!isCanonicalCardPayload({ preservedLaunch: {} }));
  assert(isCanonicalCardPayload({ name: "fechar_viagem" }));
});

Deno.test("DESFAZER digitado só alcança cartão confirmado do WhatsApp", () => {
  assert(isCanonicalWhatsAppConfirmed({
    channel: "whatsapp",
    status: "confirmed",
  }));
  assert(!isCanonicalWhatsAppConfirmed({
    channel: "app",
    status: "confirmed",
  }));
  assert(!isCanonicalWhatsAppConfirmed({
    channel: "whatsapp",
    status: "pending",
  }));
  assert(!isCanonicalWhatsAppConfirmed(null));
  assert(!isCanonicalWhatsAppConfirmed({}));
});

Deno.test("plano guardado só reenvia para a mesma conta vinculada", () => {
  assert(canonicalStoredResultAllowed(KEY, KEY.toUpperCase()));
  assert(!canonicalStoredResultAllowed(KEY, OTHER));
  assert(!canonicalStoredResultAllowed(KEY, null));
  assert(!canonicalStoredResultAllowed(undefined, KEY));
  assert(!canonicalStoredResultAllowed("", KEY));
});

Deno.test("entrega para quando o progresso não salva", async () => {
  const sentBodies: string[] = [];
  await assertRejects(
    () =>
      deliverCanonicalPlan(["um", "dois", "três"], 0, {
        send: (body) => {
          sentBodies.push(body);
          return Promise.resolve(true);
        },
        // Lease perdido na primeira gravação: nada mais sai.
        saveProgress: () => Promise.resolve(false),
      }),
    Error,
    "whatsapp_progress_store_failed",
  );
  assertEquals(sentBodies, ["um"]);
});

Deno.test("entrega descarta o resto se o vínculo cair no meio", async () => {
  const sentBodies: string[] = [];
  let checks = 0;
  const outcome = await deliverCanonicalPlan(["um", "dois"], 0, {
    stillAllowed: () => Promise.resolve(++checks === 1),
    send: (body) => {
      sentBodies.push(body);
      return Promise.resolve(true);
    },
    saveProgress: () => Promise.resolve(true),
  });
  assertEquals(outcome, "dropped");
  assertEquals(sentBodies, ["um"]);
  const none: string[] = [];
  assertEquals(
    await deliverCanonicalPlan(["um"], 0, {
      stillAllowed: () => Promise.resolve(false),
      send: (body) => {
        none.push(body);
        return Promise.resolve(true);
      },
      saveProgress: () => Promise.resolve(true),
    }),
    "dropped",
  );
  assertEquals(none, []);
});

Deno.test("entrega retoma do progresso e para em falha de envio", async () => {
  const sentBodies: string[] = [];
  const progress: number[] = [];
  const outcome = await deliverCanonicalPlan(["um", "dois", "três"], 1, {
    send: (body) => {
      sentBodies.push(body);
      return Promise.resolve(true);
    },
    saveProgress: (sent) => {
      progress.push(sent);
      return Promise.resolve(true);
    },
  });
  assertEquals(outcome, "done");
  assertEquals(sentBodies, ["dois", "três"]);
  assertEquals(progress, [2, 3]);
  await assertRejects(
    () =>
      deliverCanonicalPlan(["um", "dois"], 0, {
        send: () => Promise.resolve(false),
        saveProgress: () => Promise.resolve(true),
      }),
    Error,
    "whatsapp_send_failed",
  );
});

Deno.test("frase digitada de consentimento só casa a frase exata", () => {
  assert(isMediaConsentText("Entendi, continuar"));
  assert(isMediaConsentText("  entendi,   continuar "));
  assertEquals(isMediaConsentText("entendi"), false);
  assertEquals(isMediaConsentText("continuar"), false);
});

import test from "node:test";
import assert from "node:assert/strict";
import { eligible, sensitivePath, buildReviewInput, formatComment, requestGeminiReview } from "./gemini-review.mjs";

test("aceita apenas PR aberta, não draft, do mesmo repositório para main", () => {
  const pr = { state: "open", draft: false, base: { ref: "main" }, head: { repo: { full_name: "owner/repo" } } };
  assert.equal(eligible(pr, "owner/repo"), true);
  assert.equal(eligible(pr, "other/repo"), false);
  assert.equal(eligible({ ...pr, draft: true }, "owner/repo"), false);
  assert.equal(eligible({ ...pr, state: "closed" }, "owner/repo"), false);
  assert.equal(eligible({ ...pr, base: { ref: "dev" } }, "owner/repo"), false);
});
test("exclui arquivos sensíveis, renomeados, lockfiles e patches ausentes", () => {
  assert.equal(sensitivePath("src/.env.local"), true);
  assert.equal(sensitivePath("keys/server.pem"), true);
  assert.equal(sensitivePath("src/components/Trip.tsx"), false);
  const scope = buildReviewInput([
    { filename: "src/a.ts", patch: "+const a = 1;" },
    { filename: ".env", patch: "+password=x" },
    { filename: "other.txt", previous_filename: ".env", patch: "+key" },
    { filename: "package-lock.json", patch: "+change" },
    { filename: "image.png" },
    { filename: "src/huge.ts", patch: "x".repeat(100_001) },
    { filename: "src/token.ts", patch: "+const token = 'example-not-a-real-token-123456789';" }
  ], 9);
  assert.equal(scope.included.length, 1);
  assert.equal(scope.omitted.length, 6);
  assert.equal(scope.unlisted, 2);
});
test("neutraliza menções e fechamento do bloco de texto", () => {
  const comment = formatComment({ sha: "abc123", model: "gemini-test", scope: { included: [], omitted: [], unlisted: 0 }, review: "@owner ~~~ <img>" });
  assert.ok(comment.startsWith("<!-- space-truck-gemini-review:v1 -->"));
  assert.ok(!comment.includes("@owner"));
  assert.ok(!comment.includes("<img>"));
  assert.equal((comment.match(/~~~/g) || []).length, 2);
});

const success = () => new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Revisão concluída." }] } }] }), { status: 200 });
const unavailable = () => new Response(null, { status: 503 });

function mockRequests(responses, fallbackModel = "gemini-3.8-flash") {
  const calls = [];
  const delays = [];
  const messages = [];
  const run = () => requestGeminiReview({
    key: "fake-test-key", model: "gemini-4-hydrogen", fallbackModel, payload: {},
    fetchImpl: async url => {
      calls.push(url.split("/").at(-1).split(":")[0]);
      const response = responses.shift();
      if (response instanceof Error) throw response;
      if (!response) throw new Error("Chamada inesperada");
      return response;
    },
    sleep: async ms => { delays.push(ms); },
    log: message => messages.push(message)
  });
  return { run, calls, delays, messages };
}

test("usa o modelo principal sem repetir quando funciona", async () => {
  const m = mockRequests([success()]);
  assert.deepEqual(await m.run(), { review: "Revisão concluída.", model: "gemini-4-hydrogen", usedFallback: false });
  assert.deepEqual(m.calls, ["gemini-4-hydrogen"]);
  assert.deepEqual(m.delays, []);
});

test("repete falhas temporárias com espera progressiva", async () => {
  const m = mockRequests([unavailable(), new Response(null, { status: 502 }), success()]);
  assert.equal((await m.run()).usedFallback, false);
  assert.deepEqual(m.calls, Array(3).fill("gemini-4-hydrogen"));
  assert.deepEqual(m.delays, [2000, 4000]);
});

test("usa Flash após três tentativas no Hydrogen e identifica modelo real", async () => {
  const m = mockRequests([unavailable(), unavailable(), unavailable(), success()]);
  const result = await m.run();
  assert.equal(result.model, "gemini-3.8-flash");
  assert.equal(result.usedFallback, true);
  assert.deepEqual(m.calls, [...Array(3).fill("gemini-4-hydrogen"), "gemini-3.8-flash"]);
  assert.deepEqual(m.delays, [2000, 4000]);
  assert.ok(formatComment({ sha: "abc123", scope: { included: [], omitted: [], unlisted: 0 }, ...result }).includes("Modelo alternativo utilizado"));
});

test("não repete erros de autenticação, modelo inválido ou cota", async () => {
  for (const status of [400, 401, 403, 404, 429]) {
    const m = mockRequests([new Response(null, { status })]);
    await assert.rejects(m.run, new RegExp("HTTP " + status));
    assert.equal(m.calls.length, 1);
    assert.equal(m.delays.length, 0);
  }
});

test("repete falhas de rede e timeout, sem vazar detalhes da exceção", async () => {
  const m = mockRequests([new TypeError("dado privado"), new DOMException("dado privado", "TimeoutError"), success()]);
  assert.equal((await m.run()).usedFallback, false);
  assert.deepEqual(m.delays, [2000, 4000]);
  assert.ok(m.messages.every(message => !message.includes("dado privado")));
});

test("encerra após o limite mesmo se o fallback falhar", async () => {
  const m = mockRequests([unavailable(), unavailable(), unavailable(), unavailable()]);
  await assert.rejects(m.run, /modelos indisponíveis/);
  assert.equal(m.calls.length, 4);
});

test("não duplica o modelo se principal e alternativo forem iguais", async () => {
  const m = mockRequests([unavailable(), unavailable(), unavailable()], "gemini-4-hydrogen");
  await assert.rejects(m.run, /modelos indisponíveis/);
  assert.equal(m.calls.length, 3);
});

test("repete timeout durante a leitura do corpo após HTTP 200", async () => {
  const m = mockRequests([
    { ok: true, json: async () => { throw new DOMException("dado privado", "TimeoutError"); } },
    success()
  ]);
  assert.equal((await m.run()).usedFallback, false);
  assert.deepEqual(m.calls, Array(2).fill("gemini-4-hydrogen"));
  assert.deepEqual(m.delays, [2000]);
});

test("não repete JSON inválido nem revisão incompleta", async () => {
  for (const response of [
    new Response("not-json", { status: 200 }),
    new Response(JSON.stringify({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "incompleta" }] } }] }), { status: 200 })
  ]) {
    const m = mockRequests([response]);
    await assert.rejects(m.run);
    assert.equal(m.calls.length, 1);
    assert.equal(m.delays.length, 0);
  }
});

test("não atribui revisão a um modelo quando nenhum patch foi enviado", () => {
  const comment = formatComment({ sha: "abc123", model: null, scope: { included: [], omitted: [], unlisted: 0 }, review: "Nenhum patch elegível." });
  assert.ok(comment.includes("Modelo: **não utilizado**"));
});

import assert from "node:assert/strict";
import test from "node:test";
import { issueNumbers, validateIssues } from "./pr-issue.mjs";

test("aceita referências locais visíveis e confere cada número uma vez", async () => {
  const calls = [];
  await validateIssues("## Issue\r\n\r\nRefs #12\r\nCloses #13\nrefs #12", number => {
    calls.push(number);
    return { number };
  });
  assert.deepEqual(calls, [12, 13]);
});

test("ignora exemplos, links externos, citações, comentários e trechos de código", () => {
  const body = [
    "Refs #N", "Refs #0", "Closes outro/repo#4", "> Refs #6", "    Refs #8",
    "<!--", "Refs #11", "-->", "````md", "```", "Refs #13", "````", "~~~", "Closes #15", "~~~",
  ].join("\n");
  assert.deepEqual(issueNumbers(body), []);
});

test("falta de referência, PR, número divergente e indisponibilidade falham", async () => {
  await assert.rejects(validateIssues(null, assert.fail), /linha própria/);
  await assert.rejects(validateIssues("Refs #12", () => ({ number: 12, pull_request: {} })), /não uma PR/);
  await assert.rejects(validateIssues("Refs #12", () => ({ number: 13 })), /issue/);
  await assert.rejects(validateIssues("Refs #12", () => Promise.reject(new Error("offline"))), /offline/);
});

test("comentário aberto em exemplo não apaga a vinculação seguinte", () => {
  const body = ["```html", "<!--", "Refs #7", "```", "Closes #416"].join("\n");
  assert.deepEqual(issueNumbers(body), [416]);
});

test("marcadores dentro de comentário não iniciam código nem criam vínculos", () => {
  const body = ["<!--", "~~~", "Refs #7", "-->", "Refs #13", "<!-- Refs #14 -->", "Refs #15"].join("\n");
  assert.deepEqual(issueNumbers(body), [13, 15]);
});

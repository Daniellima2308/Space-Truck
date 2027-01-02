import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function issueNumbers(body) {
  // O modelo tem instruções ocultas. Trechos de exemplo não vinculam trabalho.
  const lines = (body ?? "").split(/\r?\n/);
  const numbers = new Set();
  let fence = "";
  let comment = false;
  for (const line of lines) {
    if (fence) {
      const trimmed = line.trimEnd().trimStart();
      if (trimmed.startsWith(fence) && [...trimmed].every(c => c === fence[0])) fence = "";
      continue;
    }
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (!comment && marker) {
      fence = marker[1];
      continue;
    }
    // Um delimitador escrito em um exemplo não muda o estado do outro.
    // Só aceitamos referências em linha própria, sem marcação HTML.
    if (comment || line.includes("<!--")) {
      let offset = 0;
      while (offset < line.length) {
        const token = comment ? "-->" : "<!--";
        const index = line.indexOf(token, offset);
        if (index < 0) break;
        comment = !comment;
        offset = index + token.length;
      }
      continue;
    }
    const match = /^ {0,3}(?:Refs|Closes)[ \t]+#([1-9]\d{0,9})[ \t]*$/i.exec(line);
    if (match) numbers.add(Number(match[1]));
  }
  return [...numbers];
}

export async function validateIssues(body, getIssue) {
  const numbers = issueNumbers(body);
  if (numbers.length === 0) {
    throw new Error("Escreva Refs #N ou Closes #N em linha própria na descrição da PR.");
  }
  for (const number of numbers) {
    const issue = await getIssue(number);
    if (issue?.number !== number || issue.pull_request) {
      throw new Error(`#${number} precisa ser uma issue deste repositório, não uma PR.`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const repo = process.env.GITHUB_REPOSITORY;
  await validateIssues(event.pull_request.body, async number => {
    const response = await fetch(`https://api.github.com/repos/${repo}/issues/${number}`, {
      headers: { Authorization: `Bearer ${process.env.GH_TOKEN}` },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    if (!response.ok) throw new Error(`Não foi possível conferir #${number} no GitHub (HTTP ${response.status}).`);
    return response.json();
  });
}

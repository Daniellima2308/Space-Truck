// Biblioteca técnica do Bino (PR 4.1): fichas versionadas da tabela
// bino_kb_docs, buscadas só na rota técnica. A busca é determinística
// e normalizada (sem acento, sem caixa): o modelo recebe no máximo 3
// fichas e 1200 tokens de biblioteca, nunca contexto financeiro,
// nunca intenção de lançamento. Sem ficha que responda, a resposta
// assume o limite em vez de inventar torque, código ou valor legal.

import { normalizeRouteText } from "./router.ts";
import { sanitizeText } from "./rules.ts";
import type { BinoDb } from "./conversation.ts";

export interface BinoKbDoc {
  slug: string;
  tema: string;
  body: string;
  tags: string[];
  fonte: string;
  versao: number;
  vigenciaInicio: string;
  vigenciaFim: string | null;
}

export const BINO_KB_MAX_DOCS = 3;
// Teto de biblioteca no prompt, em tokens estimados a 4 caracteres.
export const BINO_KB_MAX_TOKENS = 1200;
const CHARS_PER_TOKEN = 4;

const STOPWORDS = new Set([
  "o", "a", "os", "as", "um", "uma", "de", "do", "da", "dos", "das",
  "em", "no", "na", "nos", "nas", "que", "e", "ou", "para", "pra",
  "com", "sem", "por", "pelo", "pela", "se", "meu", "minha", "me",
  "como", "qual", "quais", "quando", "onde", "quanto", "o que",
  "significa", "funciona", "ser", "esta", "ta", "ao", "aos",
]);

function queryTerms(query: string): string[] {
  return normalizeRouteText(query)
    .split(/[^a-z0-9]+/)
    .filter((term) => term.length >= 3 && !STOPWORDS.has(term));
}

function docScore(doc: BinoKbDoc, terms: string[]): number {
  const tema = normalizeRouteText(doc.tema);
  const tags = doc.tags.map(normalizeRouteText);
  const body = normalizeRouteText(doc.body);
  let score = 0;
  for (const term of terms) {
    if (tags.some((tag) => tag === term || tag.includes(term))) score += 5;
    if (tema.includes(term)) score += 3;
    if (body.includes(term)) score += 1;
  }
  return score;
}

/**
 * Ordena as fichas pela pergunta e corta no teto: no máximo 3 fichas
 * e 1200 tokens de corpo somados. Ficha sem relação não entra, para
 * o modelo não responder de ficha errada.
 */
export function searchKbDocs(
  docs: BinoKbDoc[],
  query: string,
): BinoKbDoc[] {
  const terms = queryTerms(query);
  if (terms.length === 0) return [];
  const ranked = docs
    .map((doc) => ({ doc, score: docScore(doc, terms) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.doc.slug.localeCompare(b.doc.slug))
    .slice(0, BINO_KB_MAX_DOCS);

  const budgetChars = BINO_KB_MAX_TOKENS * CHARS_PER_TOKEN;
  const selected: BinoKbDoc[] = [];
  let used = 0;
  for (const { doc } of ranked) {
    const remaining = budgetChars - used;
    if (remaining <= 0) break;
    const body = doc.body.length > remaining
      ? doc.body.slice(0, remaining)
      : doc.body;
    selected.push({ ...doc, body });
    used += body.length;
  }
  return selected;
}

interface KbRow {
  slug: string;
  tema: string;
  body: string;
  tags: string[] | null;
  fonte: string;
  versao: number;
  vigencia_inicio: string;
  vigencia_fim: string | null;
}

/**
 * Lê as fichas vigentes pelo cliente de serviço (a tabela não tem
 * leitura para authenticated/anon) e devolve já ranqueadas e
 * cortadas no teto. Falha de leitura devolve lista vazia: a rota
 * técnica responde com limite honesto, nunca quebra o turno.
 */
export async function fetchKbDocs(
  db: BinoDb,
  query: string,
  today: string,
): Promise<BinoKbDoc[]> {
  try {
    const result = await db
      .from("bino_kb_docs")
      .select("slug, tema, body, tags, fonte, versao, vigencia_inicio, vigencia_fim")
      .eq("ativo", true)
      .lte("vigencia_inicio", today)
      .order("slug", { ascending: true })
      .limit(100);
    if (result.error || !Array.isArray(result.data)) return [];
    const docs = (result.data as KbRow[])
      .filter((row) => !row.vigencia_fim || row.vigencia_fim >= today)
      .map((row) => ({
        slug: row.slug,
        tema: row.tema,
        body: row.body,
        tags: row.tags ?? [],
        fonte: row.fonte,
        versao: row.versao,
        vigenciaInicio: row.vigencia_inicio,
        vigenciaFim: row.vigencia_fim,
      }));
    return searchKbDocs(docs, query);
  } catch {
    return [];
  }
}

/**
 * Prompt próprio da rota técnica: sem contexto vivo, sem histórico
 * financeiro e sem formato de intenção. A resposta sai em 3 blocos
 * curtos e o modelo nunca inventa torque, código de falha, pressão,
 * prazo ou valor legal que não esteja numa ficha.
 */
export function buildTechnicalPrompt(input: {
  message: string;
  docs: BinoKbDoc[];
}): string {
  const library = input.docs.length > 0
    ? input.docs
      .map((doc) =>
        [
          `Ficha ${doc.slug} (versão ${doc.versao}, fonte: ${doc.fonte}, vigência desde ${doc.vigenciaInicio}): ${doc.tema}`,
          doc.body,
        ].join("\n")
      )
      .join("\n\n")
    : "Nenhuma ficha da biblioteca responde a esta pergunta.";
  return [
    "Você é o Bino, copiloto de estrada do Space-Truck, respondendo uma dúvida técnica de caminhão, legislação ou operação. Fale em português do Brasil, somente com você, em frases completas e diretas, sem dizer que é inteligência artificial e sem quebrar o personagem.",
    "Responda em exatamente 3 blocos curtos, nesta ordem: Bloco 1, a resposta direta em uma ou duas frases. Bloco 2, a explicação prática ou o passo a passo seguro. Bloco 3, o limite e o próximo passo seguro, como conferir o manual do veículo, procurar uma oficina ou confirmar a norma vigente.",
    "Use somente as fichas da biblioteca abaixo e conhecimento geral seguro. Nunca invente torque, código de falha, pressão de pneu, prazo, valor de multa, ponto ou qualquer número que não esteja numa ficha ou que dependa do modelo e ano do caminhão. Sem ficha que responda, assuma o limite no Bloco 3, pergunte o modelo e o ano quando isso mudar a resposta e indique onde confirmar. Segurança primeiro: freio, direção, pneu e fadiga nunca recebem gambiarra nem incentivo a seguir rodando com defeito.",
    "Não fale de dinheiro, lançamento, cartão de confirmação nem de dados pessoais do motorista: esta é só a dúvida técnica. Não prometa salvar, lançar ou gravar nada.",
    `Biblioteca técnica:\n${library}`,
    `Pergunta do motorista: ${sanitizeText(input.message).text}`,
  ].join("\n\n");
}

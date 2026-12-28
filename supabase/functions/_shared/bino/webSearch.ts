// Busca web sob demanda do Motor 1 (PR 4.2): só na rota técnica,
// nunca na financeira. O porteiro já vetou proposta pendente,
// lançamento preservado, foto e sinal financeiro antes de chegar
// aqui. A busca nasce desligada (kill-switch) e só dispara para
// dado vivo, pergunta específica ou biblioteca insuficiente; ficha
// forte sem atualidade responde só com a biblioteca. A consulta que
// sai é sanitizada: nenhum dado pessoal, contexto, histórico,
// perfil, GPS ou CNPJ de posto acompanha a pergunta.

import { normalizeRouteText } from "./router.ts";
import { sanitizeText } from "./rules.ts";

export const BINO_WEB_SEARCH_DAILY_LIMIT = 6;
export const BINO_WEB_SEARCH_TIMEOUT_MS = 15_000;

/**
 * Kill-switch: padrão desligado. Só "true"/"1" explícito liga, para
 * a busca nunca nascer ligada por variável esquecida. O override
 * existe para teste e vence o ambiente.
 */
export function isWebSearchEnabled(
  envValue: string | undefined,
  override?: boolean,
): boolean {
  if (override !== undefined) return override;
  const value = (envValue ?? "").trim().toLowerCase();
  return value === "true" || value === "1";
}

// Dado vivo: a resposta muda com o tempo e a ficha não pode cravar.
const LIVE_DATA =
  /\b(hoje|agora|atual|atualmente|vigente|vigencia|ultima|ultimo|mudou|mudanca|novo valor|nova regra|nova tabela|tabela vigente|preco atual|quanto custa hoje|cotacao|interditad\w*|bloquead\w*|transito|congestionamento|previsao do tempo|vai chover|greve|fiscalizacao hoje|condicao da rodovia|rodovia esta|esta liberad\w*|foi liberad\w*|reajuste|aumentou|diminuiu|valor atual|regra atual|lei atual|esse ano|este ano|neste ano|2026|2027)\b/;

// Específico: modelo, ano ou código que a ficha genérica não cobre.
const FAULT_CODE = /\b[a-z]\d{4}\b|\bspn\s*\d+\b|\bfmi\s*\d+\b/;
const VEHICLE_YEAR = /\b(19|20)\d{2}\b/;
const VEHICLE_BRAND =
  /\b(scania|volvo|mercedes|iveco|daf|man|volkswagen|ford cargo|constellation|actros|axor|fh|fm|r450|r500|s500|g540|tgx|tgs|xf|cf)\b/;
const SPECIFIC_ASK =
  /\b(torque|pressao|medida|peca|codigo|quantos litros|capacidade|especificacao|referencia|calibragem|aperto)\b/;

export type WebSearchReason =
  | "desligada"
  | "biblioteca_forte"
  | "dado_vivo"
  | "especifico"
  | "biblioteca_insuficiente";

export interface WebSearchDecision {
  shouldSearch: boolean;
  reason: WebSearchReason;
}

export function decideWebSearch(input: {
  message: string;
  kbSufficient: boolean;
  enabled: boolean;
}): WebSearchDecision {
  if (!input.enabled) return { shouldSearch: false, reason: "desligada" };
  const text = normalizeRouteText(input.message);
  if (LIVE_DATA.test(text)) return { shouldSearch: true, reason: "dado_vivo" };
  if (
    FAULT_CODE.test(text) ||
    (SPECIFIC_ASK.test(text) &&
      (VEHICLE_YEAR.test(text) || VEHICLE_BRAND.test(text)))
  ) {
    return { shouldSearch: true, reason: "especifico" };
  }
  if (!input.kbSufficient) {
    return { shouldSearch: true, reason: "biblioteca_insuficiente" };
  }
  return { shouldSearch: false, reason: "biblioteca_forte" };
}

/**
 * Consulta externa sanitizada: parte da sanitização geral e remove o
 * que ela não cobre para busca — coordenada, valor pessoal em reais
 * e sequências longas de dígitos (CPF, CNPJ e telefone sem máscara).
 * Só a pergunta técnica limpa sai; contexto e perfil nunca entram.
 */
export function sanitizeWebQuery(message: string): string {
  let query = sanitizeText(message).text;
  query = query
    // Coordenada GPS: par ou número solto, com ponto ou vírgula
    // decimal e com ou sem rótulo (lat/lng/latitude/longitude).
    .replace(
      /\b(?:lat(?:itude)?|lng|lon(?:gitude)?)\s*[:=]?\s*-?\d{1,3}[.,]\d{3,}/gi,
      " ",
    )
    .replace(
      /-?\d{1,3}[.,]\d{4,}\s*[,;]\s*-?\d{1,3}[.,]\d{4,}/g,
      " ",
    )
    .replace(/-?\d{1,3}[.,]\d{5,}/g, " ")
    // Valor pessoal: a busca não precisa saber quanto o motorista pagou.
    .replace(/r\$\s*\d[\d.,]*/gi, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*(reais|real|conto|contos|pila|pilas)\b/gi, " ")
    // Telefone com DDD, com ou sem +55 e máscara.
    .replace(/(?:\+?55\s*)?\(?\d{2}\)?\s*9?\d{4}[- ]?\d{4}\b/g, " ")
    // CPF, CNPJ e qualquer sequência longa de dígitos sem máscara.
    .replace(/(?<!\d)\d{11,}(?!\d)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return query.slice(0, 300);
}

export interface WebSearchSource {
  title: string;
  domain: string;
}

/**
 * Fontes somente do groundingMetadata da resposta do Gemini, no
 * máximo 3, só título e domínio. Fonte citada pelo modelo no texto
 * nunca entra: sem metadata, lista vazia e a busca não conta como
 * sucesso.
 */
export function groundingSources(data: unknown): WebSearchSource[] {
  const candidates = (data as { candidates?: unknown } | null)?.candidates;
  if (!Array.isArray(candidates)) return [];
  const metadata = (candidates[0] as {
    groundingMetadata?: { groundingChunks?: unknown };
  } | null)?.groundingMetadata;
  const chunks = metadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const sources: WebSearchSource[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks) {
    const web = (chunk as { web?: { uri?: unknown; title?: unknown } } | null)
      ?.web;
    if (!web || typeof web.uri !== "string") continue;
    let domain: string;
    try {
      domain = new URL(web.uri).hostname.replace(/^www\./, "").toLowerCase();
    } catch {
      continue;
    }
    if (!domain || !domain.includes(".")) continue;
    const title = typeof web.title === "string"
      ? sanitizeText(web.title).text.replace(/\s+/g, " ").trim().slice(0, 120)
      : "";
    const key = `${domain}|${title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sources.push({ title: title || domain, domain });
    if (sources.length >= 3) break;
  }
  return sources;
}

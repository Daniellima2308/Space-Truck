// Nome do posto como o motorista informou. "Posto Ipiranga da 116"
// não vira "Ipiranga da 116", e "no Graal"/"na Rede Sim" também são
// nome de posto mesmo sem a palavra "posto".

import { sanitizeText } from "./rules.ts";

const STOP_AFTER_NAME =
  "(?=\\s+(?:com|no|na|por)\\s+(?:cart[aã]o|pix|dinheiro|boleto|d[eé]bito|cr[eé]dito)\\b|\\s+(?:e|com)\\s+(?:tanque\\s+cheio|parcial)\\b|\\s+(?:de|por|com|e)\\s+(?:r\\$\\s*)?\\d|\\s+r\\$\\s*\\d|\\s+\\d+(?:[.,]\\d+)?\\s*(?:litros?|l|reais?)\\b|\\s+(?:tanque\\s+cheio|parcial|enchi|completei|km\\b)|\\s+(?:hoje|ontem|anteontem)\\b|\\s+em\\s+\\d{1,2}\\/\\d{1,2}|\\s*$|[,.;])";

const KNOWN_STATIONS = new Set([
  "graal",
  "rede sim",
  "ipiranga",
  "shell",
  "petrobras",
  "ale",
  "br",
]);

const GENERIC_PLACES = new Set([
  "tanque",
  "estrada",
  "rodovia",
  "caminho",
  "posto",
  "diesel",
  "combustivel",
  "combustível",
]);

function cleanStation(value: string): string | undefined {
  const station = sanitizeText(value).text
    .replace(/\s+(de\s+)?(diesel|combust[ií]vel)$/i, "")
    .replace(/\s+(em|no dia|dia)\s+\d{1,2}\/\d{1,2}(\/\d{2,4})?$/i, "")
    .replace(/\s+(hoje|ontem|anteontem)$/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  if (!station) return undefined;
  const normalized = station.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (GENERIC_PLACES.has(normalized)) return undefined;
  return station;
}

export function extractStationName(text: string): string | undefined {
  const withPosto = text.match(
    new RegExp(`\\b(posto\\s+[A-Za-zÀ-ÿ0-9][^,.;]*?)${STOP_AFTER_NAME}`, "i"),
  );
  if (withPosto) {
    // Capitaliza só o prefixo informado, preservando o restante.
    return cleanStation(
      withPosto[1].replace(/^posto\b/i, "Posto"),
    );
  }

  // Sem "posto": só aceita depois de verbo/contexto de abastecimento
  // e preposição de lugar, para "gastei no restaurante" não virar posto.
  const withoutPosto = text.match(
    new RegExp(
      `\\b(?:abastec\\w*|diesel|combust[ií]vel)\\b[^,.;]*?\\b(?:no|na|em)\\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9]*(?:\\s+(?:da|de|do|das|dos)\\s+[A-Za-zÀ-ÿ0-9]+|\\s+[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9]*|\\s+\\d{1,4}){0,4}?)${STOP_AFTER_NAME}`,
      "i",
    ),
  );
  if (!withoutPosto) return undefined;
  const candidate = cleanStation(withoutPosto[1]);
  if (!candidate) return undefined;
  // Nome solto precisa parecer nome próprio/rede, não palavra comum da
  // frase ("abasteci no caminho", "diesel na estrada").
  const normalized = candidate.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/^(caminho|estrada|rodovia)\b/.test(normalized)) return undefined;
  const words = candidate.split(/\s+/);
  const looksLikeName = [...KNOWN_STATIONS].some((known) => normalized === known || normalized.startsWith(`${known} `)) ||
    words.some((word) => /^[A-ZÀ-Ÿ]/.test(word) || /^\d+$/.test(word));
  return looksLikeName ? candidate : undefined;
}

export function stationDisplayName(station: string): string {
  return /^posto\b/i.test(station) ? station : `posto ${station}`;
}

export function stationPlacePhrase(station: string): string {
  return `no ${stationDisplayName(station)}`;
}

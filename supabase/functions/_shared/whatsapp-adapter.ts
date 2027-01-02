// Adaptador fino do WhatsApp sobre o núcleo canônico (Passo 5.2).
//
// Aqui só mora tradução de canal, sem regra de negócio nova:
// decisão de entrada no canônico, formatação Markdown ->
// WhatsApp e botões de cartão com chave e versão. Conversa,
// proposta, confirmação, telemetria e teto diário são do núcleo
// (processBinoTurn, canal whatsapp).

import {
  decodeProposalButtonId,
  encodeProposalButtonId,
  proposalPayloadVersion,
} from "./bino/cancel.ts";
import type { WhatsAppButton } from "./whatsapp.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Entrada no núcleo canônico: todo Command vinculado entra, sem
 * lista em variável de ambiente. A lista fechada da 5.2 fazia o
 * teste real cair no legado em silêncio quando o ambiente não
 * tinha o UUID preenchido, e nenhum turno chegava ao núcleo.
 * Fora do canônico ficam só as saídas determinísticas: visitante
 * ou não-Command, atendimento humano, suporte e o retorno
 * digitado "bino". O núcleo reconfere vínculo + Command no
 * banco antes de ler, gravar ou chamar IA.
 */
/**
 * Drenagem legada só termina trabalho que já existia no deploy:
 * botão legado, confirmar/cancelar/desfazer explícito, escolha da
 * ambiguidade, resposta curta de coleta ou correção explícita da
 * proposta. Mídia e lançamento novo nunca renovam o legado: vão
 * ao núcleo, com teto, telemetria e aviso de mídia da 5.2.
 */
export function legacyHandoffFinishesExisting(input: {
  type: string;
  source?: string;
  buttonId?: string | null;
  text: string;
  collection: boolean;
}): boolean {
  const button = (input.buttonId ?? "").toLowerCase();
  if (input.source === "button") {
    return ["confirmar", "cancelar", "desfazer", "lancamento", "duvida"]
      .includes(button) || button.startsWith("confirm:") ||
      button.startsWith("cancel:");
  }
  if (input.type !== "text") return false;
  const text = input.text.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().trim();
  if (/^(confirmar|confirma|sim|isso|ok|pode lancar|cancelar|cancela|desfazer|desfaz|apaga o ultimo|remove o ultimo|nao)$/.test(text)) {
    return true;
  }
  if (/^(cancela isso|nao quero mais|deixa pra la|deixa quieto|esquece|para com isso)$/.test(text)) {
    return true;
  }
  const correction = /\b(muda|mudar|altera|alterar|corrige|corrigir|troca|trocar|nao e|na verdade|era|foi no painel|painel|tanque cheio|parcial|litros|quilometragem)\b/.test(text) &&
    !/\b(gastei|paguei|abasteci|recebi)\b/.test(text);
  if (correction) return true;
  // Resposta de coleta é curta e não abre lançamento novo com
  // verbo de gasto/recebimento; lançamento novo vai ao núcleo.
  const freshLaunch = /\b(gastei|paguei|abasteci|recebi|frete de|pedagio de|almoco de|janta de)\b/.test(text);
  return input.collection && !freshLaunch && text.length <= 80;
}

export function canonicalWhatsAppEntry(input: {
  linkedCommand: boolean;
  wantsHuman: boolean;
  wantsSupport: boolean;
  text: string;
  /** Tipo da mensagem: legenda de mídia nunca é retorno "bino". */
  type?: string;
  /**
   * Transição segura: proposta/coleta legada ainda válida, ou
   * DESFAZER do último lançamento legado dentro de 24 horas,
   * termina no fluxo antigo em vez de quebrar no canônico, que
   * não enxerga whatsapp_sessions. Estado legado novo não nasce
   * para Command: ele só drena o que já existia no deploy.
   */
  legacyHandoff?: boolean;
}): boolean {
  const typedBinoReturn = (input.type ?? "text") === "text" &&
    input.text.trim().toLowerCase() === "bino";
  return input.linkedCommand && !input.wantsHuman &&
    !input.wantsSupport && !input.legacyHandoff && !typedBinoReturn;
}

/**
 * Markdown do núcleo -> formatação do WhatsApp. Negrito de
 * asterisco duplo vira simples, título vira negrito, link vira
 * texto e endereço, tabela vira linha corrida e cerca de código
 * some mantendo o conteúdo. Nada de HTML vaza para a conversa.
 */
export function formatWhatsAppText(text: string): string {
  let out = text.replace(/\r\n/g, "\n");
  out = out.replace(/```[a-zA-Z0-9_-]*\n?/g, "");
  out = out.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  out = out.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "$1: $2");
  out = out.replace(/^#{1,6}\s+(.+)$/gm, "*$1*");
  out = out.replace(/\*\*([^*]+)\*\*/g, "*$1*");
  out = out.replace(/__([^_]+)__/g, "*$1*");
  out = out.replace(/~~([^~]+)~~/g, "~$1~");
  out = out.replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, "");
  out = out.replace(
    /^\s*\|(.+)\|\s*$/gm,
    (_m, row: string) =>
      row.split("|").map((cell) => cell.trim()).filter(Boolean).join(" · "),
  );
  // Remoção em ponto fixo: uma passada só deixaria a marca
  // reconstruída por aninhamento (ex.: <<b>b>) virar HTML de novo.
  let previous = "";
  while (previous !== out) {
    previous = out;
    out = out.replace(/<[^>]+>/g, "");
  }
  out = out.replace(/\n{3,}/g, "\n\n");
  return out.trim();
}

export type CanonicalCardKind = "proposal" | "batch" | "skill";

export interface CanonicalCardRef {
  kind: CanonicalCardKind;
  idempotencyKey: string;
  version: number;
}

function cardRef(
  kind: CanonicalCardKind,
  value: unknown,
): CanonicalCardRef | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const key = record.idempotencyKey;
  if (typeof key !== "string" || !UUID_PATTERN.test(key)) return null;
  return {
    kind,
    idempotencyKey: key.toLowerCase(),
    version: proposalPayloadVersion(record),
  };
}

/** Cartão pendente do payload do núcleo, se houver. */
export function canonicalCardFromPayload(
  payload: Record<string, unknown>,
): CanonicalCardRef | null {
  return cardRef("proposal", payload.proposal) ??
    cardRef("batch", payload.batchProposal) ??
    cardRef("skill", payload.skillProposal);
}

/**
 * Botões confirmar/cancelar com chave e versão do cartão, no
 * mesmo formato que o portão 5.0 já decodifica. Título dentro
 * dos 20 caracteres e id dentro dos 256 da Meta.
 */
export function canonicalCardButtons(card: CanonicalCardRef): WhatsAppButton[] {
  return [
    {
      id: encodeProposalButtonId("confirm", card.idempotencyKey, card.version),
      title: "Confirmar",
    },
    {
      id: encodeProposalButtonId("cancel", card.idempotencyKey, card.version),
      title: "Cancelar",
    },
  ];
}

const UNDO_TABLES = new Set(["expenses", "fuelings", "freights"]);

/**
 * Botão desfazer depois de salvar. Lançamento único carrega
 * tabela e id; lote e habilidade carregam a chave do cartão e o
 * adaptador reidrata os registros do pendente canônico resolvido,
 * sem inventar dado no botão.
 */
export function canonicalUndoButtons(
  payload: Record<string, unknown>,
  confirmedCard: CanonicalCardRef | null,
): WhatsAppButton[] {
  const record = payload.record as Record<string, unknown> | undefined;
  if (
    record && typeof record.table === "string" &&
    UNDO_TABLES.has(record.table) &&
    typeof record.id === "string" && UUID_PATTERN.test(record.id)
  ) {
    return [{
      id: `undo:${record.table}:${record.id.toLowerCase()}`,
      title: "Desfazer",
    }];
  }
  if (Array.isArray(payload.records) && confirmedCard?.kind === "batch") {
    return [{
      id: `undobatch:${confirmedCard.idempotencyKey}`,
      title: "Desfazer",
    }];
  }
  if (
    record?.table === "trips" && typeof record.id === "string" &&
    UUID_PATTERN.test(record.id) && confirmedCard?.kind === "skill"
  ) {
    return [{
      id: `undoskill:${confirmedCard.idempotencyKey}`,
      title: "Desfazer",
    }];
  }
  return [];
}

export type CanonicalButtonAction =
  | { kind: "confirm" | "cancel"; idempotencyKey: string; version: number }
  | { kind: "undo"; table: string; id: string }
  | { kind: "undobatch" | "undoskill"; idempotencyKey: string };

/** Decodifica botão do adaptador; botão desconhecido não age. */
export function decodeCanonicalButtonId(
  buttonId: string | undefined,
): CanonicalButtonAction | null {
  if (!buttonId) return null;
  const card = decodeProposalButtonId(buttonId);
  if (card) {
    return {
      kind: card.action,
      idempotencyKey: card.idempotencyKey,
      version: card.version,
    };
  }
  const undo = buttonId.trim().match(
    /^undo:(expenses|fuelings|freights):([0-9a-f-]{36})$/i,
  );
  if (undo && UUID_PATTERN.test(undo[2])) {
    return {
      kind: "undo",
      table: undo[1].toLowerCase(),
      id: undo[2].toLowerCase(),
    };
  }
  const batch = buttonId.trim().match(
    /^(undobatch|undoskill):([0-9a-f-]{36})$/i,
  );
  if (batch && UUID_PATTERN.test(batch[2])) {
    return {
      kind: batch[1].toLowerCase() as "undobatch" | "undoskill",
      idempotencyKey: batch[2].toLowerCase(),
    };
  }
  return null;
}

/**
 * Mídia do Command vinculado entra no mesmo núcleo do aplicativo:
 * o adaptador só traduz o arquivo baixado da Meta para o contrato
 * canônico. Transcrição, leitura do comprovante, teto de mídia,
 * anexo privado, CNPJ sem GPS e proposta continuam sendo do
 * núcleo, sem regra paralela no webhook.
 */
export function canonicalMediaBody(input: {
  kind: "audio" | "image";
  media: { data: string; mimeType: string };
  caption?: string;
}): Record<string, unknown> {
  if (input.kind === "audio") {
    return { role: "chat", history: [], audio: input.media };
  }
  const caption = (input.caption ?? "").trim().slice(0, 4000);
  return {
    role: "chat",
    history: [],
    image: input.media,
    ...(caption ? { message: caption } : {}),
  };
}

export const CANONICAL_MEDIA_FAILURE_NOTICE =
  "Não consegui abrir essa mídia agora, então não lancei nada. Manda de novo ou me fala por texto que eu monto pra você.";

export const CANONICAL_UNSUPPORTED_MEDIA_NOTICE =
  "Esse tipo de arquivo eu ainda não abro por aqui, então não lancei nada. Manda por texto, áudio ou foto do comprovante.";

/**
 * Aviso legal de mídia (mesmo texto do aplicativo, legal v1.2):
 * o arquivo bruto vai para a IA ler antes de qualquer limpeza.
 * No WhatsApp o consentimento é explícito e fica registrado;
 * sem ele a mídia nem baixa. Depois de tocar em continuar, a
 * pessoa envia o áudio ou a foto de novo.
 */
export const CANONICAL_MEDIA_CONSENT_NOTICE =
  "Space Truck: pra eu ler sua foto ou áudio, o arquivo vai do jeito que você enviou pra IA ler e montar o lançamento. Você confere tudo antes de salvar. Evita mandar RG, CNH ou cartão, tá? Toca em Entendi, continuar e manda de novo.";

/** Resposta digitada equivalente ao botão, para quando a Meta
 * recusa o botão e o fallback pede a frase por texto. */
export function isMediaConsentText(text: string): boolean {
  return text.trim().toLowerCase().replace(/\s+/g, " ") ===
    "entendi, continuar";
}

export const CANONICAL_MEDIA_CONSENT_BUTTON: WhatsAppButton = {
  id: "media_consent",
  title: "Entendi, continuar",
};

// ---------------------------------------------------------------------------
// Detalhes do cartão, divisão de mensagem longa e comando digitado.
// O reply do núcleo aponta para o cartão da tela do app; no WhatsApp
// os detalhes precisam ir no texto, antes dos botões, sem corte.
// ---------------------------------------------------------------------------

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}
function cleanField(value: unknown, max = 160): string {
  return typeof value === "string"
    ? formatWhatsAppText(value).replace(/\s+/g, " ").slice(0, max).trim()
    : "";
}
function moneyField(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value)
    ? new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
      .format(value)
    : "";
}
function dateField(value: unknown): string {
  const match = typeof value === "string"
    ? value.match(/^(\d{4})-(\d{2})-(\d{2})/)
    : null;
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}
function numberField(value: unknown, digits = 2): string {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toLocaleString("pt-BR", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
    : "";
}

/** Uma linha de detalhes de um lançamento proposto, sem inventar campo. */
export function canonicalProposalLine(
  proposal: Record<string, unknown>,
): string {
  const value = moneyField(proposal.value);
  const date = dateField(proposal.date);
  const parts: string[] = [];
  if (proposal.kind === "despesa") {
    const category = cleanField(proposal.categoryLabel) ||
      cleanField(proposal.category) || "Despesa";
    parts.push(`Despesa de ${category}${value ? `: ${value}` : ""}`);
    const description = cleanField(proposal.description);
    if (description) parts.push(description);
  } else if (proposal.kind === "abastecimento") {
    parts.push(`Abastecimento${value ? `: ${value}` : ""}`);
    const station = cleanField(proposal.station);
    if (station) parts.push(station);
    const liters = numberField(proposal.liters);
    if (liters) parts.push(`${liters} litros`);
    const km = numberField(proposal.kmCurrent, 0);
    if (km && proposal.kmCurrent !== 0) parts.push(`km ${km}`);
    if (typeof proposal.fullTank === "boolean") {
      parts.push(proposal.fullTank ? "tanque cheio" : "tanque parcial");
    }
  } else if (proposal.kind === "frete") {
    const origin = cleanField(proposal.origin);
    const destination = cleanField(proposal.destination);
    parts.push(
      `Frete${origin && destination ? ` de ${origin} para ${destination}` : ""}${
        value ? `: ${value}` : ""
      }`,
    );
  } else {
    return "";
  }
  if (date) parts.push(`em ${date}`);
  return parts.join(", ");
}

/**
 * Bloco de detalhes do cartão pendente (proposta, lote ou
 * habilidade), para o motorista confirmar vendo valor, categoria,
 * data e viagem. Sem cartão reconhecível, devolve null e o reply
 * segue sozinho.
 */
export function canonicalCardDetails(
  payload: Record<string, unknown>,
): string | null {
  const proposal = asRecord(payload.proposal);
  if (proposal) {
    const line = canonicalProposalLine(proposal);
    if (!line) return null;
    const trip = cleanField(proposal.tripLabel, 120);
    return `- ${line}${trip ? `\n- Viagem: ${trip}` : ""}`;
  }
  const batch = asRecord(payload.batchProposal);
  if (batch && Array.isArray(batch.items)) {
    const lines = batch.items
      .map((item) => asRecord(item))
      .filter((item): item is Record<string, unknown> => Boolean(item))
      .map((item) => canonicalProposalLine(item))
      .filter(Boolean);
    if (!lines.length) return null;
    const trip = cleanField(batch.tripLabel, 120) ||
      cleanField(asRecord(batch.items[0])?.tripLabel, 120);
    const total = batch.items.reduce((sum, item) => {
      const value = asRecord(item)?.value;
      return sum + (typeof value === "number" && Number.isFinite(value)
        ? value
        : 0);
    }, 0);
    return [
      `Ó, montei ${lines.length} lançamentos pra você conferir:`,
      ...lines.map((line, index) => `${index + 1}. ${line}`),
      ...(total > 0 ? [`Total: ${moneyField(total)}`] : []),
      ...(trip ? [`Viagem: ${trip}`] : []),
    ].join("\n");
  }
  const skill = asRecord(payload.skillProposal);
  if (skill?.name === "abrir_viagem") {
    const vehicle = cleanField(skill.vehicleLabel, 120);
    return vehicle
      ? `- Abrir viagem no caminhão ${vehicle}`
      : null;
  }
  if (skill?.name === "fechar_viagem") {
    const lines = ["Ó, montei o fechamento pra você conferir:"];
    const trip = cleanField(skill.tripLabel, 120);
    if (trip) lines.push(`- Viagem: ${trip}`);
    const vehicle = cleanField(skill.vehicleLabel, 120);
    if (vehicle) lines.push(`- Caminhão: ${vehicle}`);
    const arrivalKm = numberField(skill.arrivalKm, 0);
    if (arrivalKm) lines.push(`- Km de chegada: ${arrivalKm}`);
    const active = cleanField(skill.activeFreightLabel, 160);
    if (active) lines.push(`- Frete em andamento que conclui junto: ${active}`);
    const planned = Array.isArray(skill.plannedFreights)
      ? skill.plannedFreights
        .map((item) => cleanField(asRecord(item)?.label, 160))
        .filter(Boolean)
      : [];
    if (planned.length) {
      lines.push(
        `- Fretes planejados que ficam fora do fechamento: ${
          planned.join("; ")
        }`,
      );
    }
    return lines.length > 1 ? lines.join("\n") : null;
  }
  return null;
}


/**
 * Corpo do cartão no WhatsApp sem repetir a leitura do núcleo:
 * os dados aparecem uma vez, o Bino pede a conferência em uma
 * frase leve e só aviso que muda a decisão continua no texto.
 */
export function canonicalWhatsAppCardBody(
  reply: string,
  details: string,
): string {
  const warnings = [
    "Só a foto não ficou guardada, tá? O lançamento segue normal.",
    "Aquele lançamento segue comigo. Depois que a viagem abrir, eu te mostro ele de novo pra confirmar.",
  ].filter((warning) => reply.includes(warning));
  const held = reply.match(
    /Segurei (?:esse lançamento|esses \d+ lançamentos) aqui pra você por até 30 minutos\. Pra (?:ele entrar|eles entrarem), só falta abrir a viagem\./,
  )?.[0];
  const setAside = reply.includes("Deixei aquele lançamento pra depois, tá?")
    ? "Deixei aquele lançamento pra depois, tá?"
    : "";
  const opening = details.includes("Abrir viagem");
  const closing = details.includes("montei o fechamento");
  const prompt = held
    ? "Confere aí. Se tiver certo, confirma que eu abro a viagem. Depois eu te mostro o lançamento de novo pra confirmar."
    : opening
    ? "Confere aí. Se tiver certo, confirma que eu abro a viagem."
    : closing
    ? "Confere aí. Se tiver certo, confirma que eu fecho a viagem."
    : "Confere aí. Se tiver certo, confirma que eu lanço.";
  const intro = details.startsWith("-")
    ? "Ó, montei pra você conferir:"
    : "";
  return [
    intro,
    details,
    setAside,
    held ?? "",
    prompt,
    ...warnings,
  ].filter(Boolean).join("\n\n");
}

/**
 * Divide texto longo em mensagens que cabem no limite, quebrando
 * em linha ou espaço e só cortando no meio quando uma palavra
 * sozinha passa do limite. Nenhum trecho é descartado.
 */
export function canonicalMessageChunks(text: string, limit = 3500): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= limit) return [clean];
  const chunks: string[] = [];
  let rest = clean;
  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    let cut = window.lastIndexOf("\n");
    if (cut < limit * 0.5) cut = window.lastIndexOf(" ");
    if (cut < limit * 0.5) cut = limit;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks.filter(Boolean);
}

export type CanonicalTypedCommand = "confirm" | "cancel" | "undo";

/**
 * Comando digitado quando o botão interativo não chega: só a
 * palavra explícita age no cartão. "sim", "ok" e "não" continuam
 * conversa, para não confirmar nem cancelar por acidente.
 */
export function canonicalTypedCommand(
  text: string,
): CanonicalTypedCommand | null {
  const normalized = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  if (["confirmar", "confirma", "pode lancar"].includes(normalized)) {
    return "confirm";
  }
  if (["cancelar", "cancela"].includes(normalized)) return "cancel";
  if (["desfazer", "desfaz"].includes(normalized)) return "undo";
  return null;
}

/**
 * Viagens que precisam recalcular média e rateio depois da ação,
 * espelhando o app: confirmar abastecimento recalcula a viagem do
 * cartão; desfazer lote obedece o needsReprocess do núcleo e, sem
 * ele, recalcula quando o lote tinha abastecimento ou frete.
 */
export function canonicalReprocessTripIds(input: {
  action: "confirm" | "undobatch";
  cardPayload: Record<string, unknown>;
  resultPayload: Record<string, unknown>;
}): string[] {
  if (input.resultPayload.ok !== true) return [];
  const items = Array.isArray(input.cardPayload.items)
    ? input.cardPayload.items
      .map((item) => asRecord(item))
      .filter((item): item is Record<string, unknown> => Boolean(item))
    : [];
  const cardTrip = cleanField(input.cardPayload.tripId, 64) ||
    cleanField(items[0]?.tripId, 64);
  if (input.action === "confirm") {
    const hasFueling = input.cardPayload.kind === "abastecimento" ||
      items.some((item) => item.kind === "abastecimento");
    return hasFueling && cardTrip ? [cardTrip] : [];
  }
  if (input.resultPayload.needsReprocess === true) {
    const ids = new Set<string>();
    if (Array.isArray(input.resultPayload.tripIds)) {
      for (const id of input.resultPayload.tripIds) {
        const clean = cleanField(id, 64);
        if (clean) ids.add(clean);
      }
    }
    const single = cleanField(input.resultPayload.tripId, 64);
    if (single) ids.add(single);
    if (!ids.size && cardTrip) ids.add(cardTrip);
    return [...ids];
  }
  const touchesFuel = items.some((item) =>
    item.kind === "abastecimento" || item.kind === "frete"
  );
  return touchesFuel && cardTrip ? [cardTrip] : [];
}

// ---------------------------------------------------------------------------
// Travas da rodada de revisão: comando digitado, desfazer, reentrega
// e progresso de envio. Funções puras para o webhook só fiar banco e
// rede, e o comportamento ficar provado em teste sem subir a função.
// ---------------------------------------------------------------------------

/** Payload pendente é cartão (proposta, lote ou habilidade)? */
export function isCanonicalCardPayload(
  payload: Record<string, unknown> | null | undefined,
): boolean {
  return Boolean(payload && (typeof payload.kind === "string" ||
    Array.isArray(payload.items) ||
    typeof payload.name === "string"));
}

export type CanonicalTypedCardRoute = "card" | "missing" | "chat";

/**
 * Para onde vai CONFIRMAR/CANCELAR digitado: cartão pendente válido
 * age no cartão; sem cartão (ou vencido) avisa; pendente que não é
 * cartão (ex.: lançamento preservado) segue para a conversa, que
 * sabe cancelar o rascunho pelo contexto. Nunca confirma proposta
 * vazia no lugar do cancelamento.
 */
export function canonicalTypedCardRoute(
  pending: { payload: Record<string, unknown>; expires_at: string } | null,
  now: Date = new Date(),
): CanonicalTypedCardRoute {
  if (!pending) return "missing";
  if (!isCanonicalCardPayload(pending.payload)) return "chat";
  if (new Date(pending.expires_at) <= now) return "missing";
  return "card";
}

/**
 * DESFAZER digitado só alcança o último lançamento do WhatsApp:
 * cartão confirmado criado no aplicativo não entra, mesmo sendo o
 * mais novo da conta. A consulta já filtra o canal e esta trava
 * confere a linha antes de apagar qualquer registro.
 */
export function isCanonicalWhatsAppConfirmed(
  row: { channel?: unknown; status?: unknown } | null | undefined,
): boolean {
  return row?.channel === "whatsapp" && row?.status === "confirmed";
}

/**
 * Plano guardado só reenvia para o telefone ainda vinculado à mesma
 * conta que gerou a resposta. Vínculo revogado ou movido para outra
 * conta (ou plano antigo sem conta guardada) não recebe detalhe
 * financeiro de ninguém.
 */
export function canonicalStoredResultAllowed(
  storedUserId: unknown,
  currentUserId: unknown,
): boolean {
  return typeof storedUserId === "string" && storedUserId.length > 0 &&
    typeof currentUserId === "string" &&
    storedUserId.toLowerCase() === currentUserId.toLowerCase();
}

export interface CanonicalDeliveryHooks<T> {
  send: (item: T) => Promise<boolean>;
  saveProgress: (sent: number) => Promise<boolean>;
  stillAllowed?: () => Promise<boolean>;
}

/**
 * Entrega o plano mensagem a mensagem conferindo cada passo:
 * vínculo reconferido antes de cada envio (revogou no meio, para e
 * descarta o resto), envio falho para, e progresso que não salvou
 * (erro ou lease perdido) para a entrega na hora, para o processo
 * sem lease não continuar mandando nem repetir o plano inteiro na
 * reentrega.
 */
export async function deliverCanonicalPlan<T>(
  plan: T[],
  sent: number,
  hooks: CanonicalDeliveryHooks<T>,
): Promise<"done" | "dropped"> {
  for (let i = Math.max(0, sent); i < plan.length; i++) {
    if (hooks.stillAllowed && !(await hooks.stillAllowed())) {
      return "dropped";
    }
    if (!(await hooks.send(plan[i]))) {
      throw new Error("whatsapp_send_failed");
    }
    if (!(await hooks.saveProgress(i + 1))) {
      throw new Error("whatsapp_progress_store_failed");
    }
  }
  return "done";
}

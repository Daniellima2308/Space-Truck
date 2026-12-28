// Bino — chat dentro do app.
//
// Lógica do chat com a Edge Function `bino` (papel "chat"), sem nada visual
// aqui dentro para poder testar isolado. A função só é chamada com o JWT do
// usuário logado (o cliente do Supabase anexa o token sozinho); sem login,
// o Supabase devolve 401 e a mensagem é de login, nunca erro técnico.
//
// Offline: sem sinal, a pergunta NÃO é perdida — ela fica guardada no
// celular, na fila daquele usuário, e é enviada sozinha quando o sinal
// volta. A fila e o histórico são por usuário (a chave leva o user_id),
// para a conversa de um nunca aparecer na conta de outro.

import { supabase } from "@/integrations/supabase/client";

export const BINO_GREETING_FIRST =
  "Opa, e aí? Sou o Bino, seu copiloto aqui no Space-Truck. Posso te ajudar com frete, rota, suas contas e com o caminhão. O que você precisa agora?";

export const BINO_GREETING_RETURNING =
  "Opa, e aí? De volta na estrada? O que você precisa agora?";

export const BINO_GREETING_OFFLINE =
  "Opa, e aí? Tô sem internet agora, então vou te ajudar com o básico que eu sei aqui no celular. Quando o sinal voltar, eu busco o resto para você.";

export const BINO_PENDING_NOTICE =
  "Sem sinal: sua pergunta ficou guardada e será enviada sozinha quando o sinal voltar.";

export type BinoChatRole = "user" | "bino";

/**
 * Lançamento que eu montei a partir do que o motorista falou e que
 * só entra no app depois que ele confirma no cartão. A proposta vem
 * da função `bino` junto da resposta; nada é lançado sem o toque
 * dele em "Confirmar". A `idempotencyKey` é a identidade do
 * lançamento: confirmar duas vezes (toque duplo, sinal que cai no
 * meio) nunca lança em dobro.
 */
export type BinoProposalKind = "despesa" | "abastecimento" | "frete";

export interface BinoProposal {
  kind: BinoProposalKind;
  idempotencyKey: string;
  /** Versão do cartão; legado sem o campo vale como versão 1. */
  version?: number;
  tripId: string;
  /** Nome da viagem como aparece na tela (ex.: "Osório → São Paulo"). */
  tripLabel: string;
  /** Valor em reais, sempre positivo; o sinal vem do tipo. */
  value: number;
  category?: string;
  categoryLabel?: string;
  description?: string;
  station?: string;
  liters?: number;
  /** Abastecimento: true = tanque cheio, false = parcial. Ausente só em cartão antigo, que pergunta no cartão. */
  fullTank?: boolean;
  /** Km do painel no abastecimento. */
  kmCurrent?: number;
  origin?: string;
  destination?: string;
  /** Data do lançamento, só `AAAA-MM-DD` (mesmo formato do servidor). */
  date: string;
  /**
   * Comprovante temporário guardado no servidor a partir da foto.
   * Só fica vinculado ao lançamento se o cartão confirmar; cancelar
   * remove a foto guardada.
   */
  attachmentId?: string;
  /**
   * Identidade do posto: metadado silencioso congelado na
   * proposta. Não aparece no cartão e só grava depois da
   * confirmação, com o opt-in ligado e revalidação do servidor.
   */
  stationCnpj?: string;
  cnpjSource?: "nfce_qr" | "receipt_image" | "manual";
  receiptIssuedAt?: string;
  fuelType?: string;
  explicitNow?: boolean;
  stationLocation?: BinoStationLocation;
}

export interface BinoStationLocation {
  latitude: number;
  longitude: number;
  heading: number | null;
  speedMps: number | null;
  accuracyMeters: number;
  capturedAt: string;
}

export type BinoProposalStatus =
  | "pendente"
  | "salvando"
  | "salvo"
  | "cancelado"
  | "desfeito"
  // Recusa definitiva do servidor (viagem encerrada, valor inválido
  // etc.): mostra o motivo e não oferece "Tentar de novo", porque
  // repetir o mesmo lançamento recusaria de novo.
  | "recusado"
  | "erro";

/** Registro já lançado, para poder desfazer depois. */
export interface BinoSavedRecord {
  table: string;
  id: string | number;
}

/**
 * Lote de lançamentos da mesma viagem (2 a 5 itens) que só entra
 * no app depois que o motorista confirma o cartão inteiro. A
 * `idempotencyKey` do lote é a identidade da confirmação; cada
 * item tem a sua própria chave. `version` sobe quando o motorista
 * edita algum item antes de confirmar, para o servidor nunca
 * confundir o lote editado com o lote original.
 */
export interface BinoBatchProposal {
  idempotencyKey: string;
  tripId: string;
  /** Nome da viagem como aparece na tela (ex.: "Osório → São Paulo"). */
  tripLabel: string;
  version: number;
  items: BinoProposal[];
}

/**
 * Habilidade que eu montei a partir da conversa e que só entra no
 * app depois que o motorista confirma no cartão: abrir uma viagem
 * com o veículo escolhido ou fechar a viagem aberta com o resumo
 * final conferido. Mesmo contrato do lançamento: a
 * `idempotencyKey` é a identidade da ação, confirmar duas vezes
 * nunca abre nem fecha em dobro, e o estado do cartão reaproveita
 * `proposalStatus`/`savedRecord`/`proposalError`/
 * `proposalUncertain` da mensagem (um cartão por resposta).
 */
export interface BinoOpenTripProposal {
  name: "abrir_viagem";
  idempotencyKey: string;
  version?: number;
  vehicleId: string;
  /** Veículo como aparece na tela (ex.: "Scania R450 2021"). */
  vehicleLabel: string;
}

export interface BinoPlannedFreightRef {
  id: string;
  label: string;
}

export interface BinoCloseTripProposal {
  name: "fechar_viagem";
  idempotencyKey: string;
  version?: number;
  tripId: string;
  tripLabel: string;
  vehicleLabel?: string;
  /** Km de chegada falado pelo motorista, quando ele falou. */
  arrivalKm?: number;
  /**
   * Fretes planejados pendentes nomeados no cartão: confirmar deixa
   * esses trechos fora do consolidado final, sem apagar nada. Se a
   * lista mudar até o toque, o servidor recusa e pede cartão novo.
   */
  plannedFreights: BinoPlannedFreightRef[];
  /** Frete em andamento que conclui junto, quando houver. */
  activeFreightLabel?: string;
}

export type BinoSkillProposal = BinoOpenTripProposal | BinoCloseTripProposal;

/**
 * Resumo visual da viagem que eu montei com os dados reais do
 * motorista. Só leitura: nenhum número daqui é lançado, o cartão
 * só mostra. Média e distância vêm `null` quando não dá para
 * calcular (sem abastecimento, sem km) e aí nem aparecem.
 */
export interface BinoTripSummary {
  tripLabel: string;
  freightsCount: number;
  freightsTotal: number;
  commissionsTotal: number;
  expensesCount: number;
  expensesTotal: number;
  fuelingsCount: number;
  fuelingsTotal: number;
  litersTotal: number;
  /** Fretes menos comissões, despesas e abastecimentos; pode ser negativo. */
  balance: number;
  averageKmPerLiter: number | null;
  distanceKm: number | null;
  /** "rodada" = odômetro lançado; "estimada" = rota estimada. */
  distanceSource?: "rodada" | "estimada" | null;
  /** Diário de Gastos da viagem, fora do saldo. */
  personalExpensesTotal?: number;
}

export interface BinoBatchItemDraft {
  valueText: string;
  fullTank?: boolean;
  kmText: string;
}

export interface BinoChatMessage {
  id: string;
  role: BinoChatRole;
  text: string;
  /** Pergunta guardada na fila offline, ainda não enviada. */
  pending?: boolean;
  createdAt: string;
  /**
   * Áudio gravado pelo usuário. Só vale como data: (ou blob na sessão):
   * endereço blob morre quando o app fecha, então ao guardar no celular
   * ele é descartado e a mensagem fica só com o texto "[Áudio]". Áudio
   * em data: só vale se for bem curto (ver MAX_AUDIO_DATA_URL_BYTES no
   * componente) — e se o celular não tiver espaço, o save descarta o
   * áudio e guarda só o texto, avisando o usuário. Áudio guardado fica
   * neste celular: cuidado se outra pessoa usar o aparelho.
   * O Bino ouve o áudio: ele vai para a função `bino`, é transcrito
   * lá e a transcrição vira o `text` desta mensagem (ver
   * docs/bino-ia-plano.md §5.1). O arquivo em si não é guardado no
   * servidor — só fica neste celular, se couber.
   */
  audioUrl?: string;
  audioDurationSeconds?: number;
  /**
   * Resposta falada com minha voz (Gemini), quando o usuário mandou
   * áudio. Só nesta sessão: WAV é grande demais pro armazenamento
   * do celular — ao salvar, sai e fica a transcrição; o botão Ouvir
   * gera de novo quando quiser.
   */
  voiceAudioUrl?: string;
  voiceDurationSeconds?: number;
  /** Minha voz falhou: a resposta veio em texto, sem voz estranha no lugar. */
  voiceFallback?: boolean;
  /** Motivo da falha da voz quando é limite de uso ("voz_limite"). */
  voiceFallbackReasonCode?: string;
  /**
   * Foto que o usuário mandou, já comprimida neste celular
   * (data:image/jpeg;base64,…). Fica guardada junto da conversa
   * neste celular, com o mesmo cuidado de quota do áudio: se não
   * couber, o save solta a foto e mantém legenda/resposta,
   * avisando o usuário. A foto vai para a função `bino` e de lá
   * para o Google analisar; o arquivo não é guardado no servidor.
   */
  imageUrl?: string;
  /**
   * Esta mensagem levou uma foto (mesmo que a foto em si não tenha
   * cabido no celular). Sem isto, "[Foto]" sem imagem viraria
   * pergunta digitada no histórico e a bolha perderia o sentido.
   */
  imageAttached?: boolean;
  /** Avaliação do motorista sobre esta resposta minha. Fica neste celular. */
  feedback?: "gostei" | "nao-gostei";
  /**
   * Lançamento proposto nesta resposta, aguardando (ou já com) a
   * confirmação do motorista. Fica guardado junto da conversa neste
   * celular, com o estado do cartão e o registro lançado — fechar o
   * app não perde nem o cartão pendente nem o "Desfazer".
   */
  proposal?: BinoProposal;
  /**
   * Habilidade proposta nesta resposta (abrir viagem), com o mesmo
   * ciclo de confirmação do lançamento: o estado mora nos campos
   * `proposalStatus`/`savedRecord`/`proposalError`/
   * `proposalUncertain` abaixo, porque uma resposta traz no máximo
   * um cartão de ação.
   */
  skillProposal?: BinoSkillProposal;
  /**
   * Lote de lançamentos proposto nesta resposta, com o mesmo ciclo
   * de confirmação do lançamento único. Uma resposta traz no
   * máximo um cartão de ação: lote só aparece sem lançamento
   * único e sem habilidade.
   */
  batchProposal?: BinoBatchProposal;
  /** Edição ainda não confirmada do cartão de lote, por item. */
  batchDrafts?: BinoBatchItemDraft[];
  /** Lote ao qual a edição pertence; refazer troca a chave e invalida drafts antigos. */
  batchDraftsKey?: string;
  /** Resumo visual da viagem nesta resposta. Só leitura, sem estado. */
  summary?: BinoTripSummary;
  proposalStatus?: BinoProposalStatus;
  /**
   * A confirmação já foi enviada e o resultado é desconhecido (a
   * resposta se perdeu): pode ter lançado. Nesse estado o cartão
   * NÃO oferece Cancelar — só "Tentar de novo", que a
   * idempotencyKey torna seguro. Antes do 1º envio, cancelar é
   * normal porque nada foi mandado.
   */
  proposalUncertain?: boolean;
  savedRecord?: BinoSavedRecord;
  /** Registros do lote já lançado, na mesma ordem dos itens, para desfazer. */
  savedRecords?: BinoSavedRecord[];
  /** Frase simples do último erro do cartão, para mostrar de novo. */
  proposalError?: string;
}

const BINO_PROPOSAL_KINDS: ReadonlySet<string> = new Set([
  "despesa",
  "abastecimento",
  "frete",
]);

function cleanProposalText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = value.trim();
  if (!clean) return undefined;
  return clean.length > maxLength ? clean.slice(0, maxLength).trim() : clean;
}

// Mesmos limites do servidor (validateProposalInput): proposta fora
// deles some aqui em vez de virar cartão que falha sempre ao confirmar.
const BINO_PROPOSAL_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const BINO_PROPOSAL_MAX_VALUE = 1_000_000;
export const BINO_PROPOSAL_MAX_LITERS = 10_000;

/**
 * Confirmação enviada sem resposta confiável: pode ter lançado.
 * Nunca afirmar "não lancei nada" aqui — o caminho honesto é tentar
 * de novo, porque a idempotencyKey impede lançar em dobro.
 */
export const BINO_PROPOSAL_UNKNOWN_NOTICE =
  "Não sei se esse lançamento chegou. Toca em tentar de novo — se já tiver lançado, não lança duas vezes.";

function isValidProposalDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

/**
 * Confere a proposta que veio da função `bino` antes de confiar
 * nela: tipo conhecido, valor finito e positivo, textos de verdade.
 * Proposta torta devolve `undefined` e é ignorada em silêncio — o
 * chat nunca quebra por causa de um cartão malformado, e nenhum
 * campo estranho atravessa para a tela nem para o armazenamento.
 */
function parseBinoStationLocation(
  raw: unknown,
): BinoStationLocation | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const data = raw as Record<string, unknown>;
  const { latitude, longitude, heading, speedMps, accuracyMeters, capturedAt } =
    data;
  if (
    typeof latitude !== "number" || !Number.isFinite(latitude) ||
    latitude < -90 || latitude > 90 ||
    typeof longitude !== "number" || !Number.isFinite(longitude) ||
    longitude < -180 || longitude > 180 ||
    (latitude === 0 && longitude === 0) ||
    typeof accuracyMeters !== "number" ||
    !Number.isFinite(accuracyMeters) ||
    accuracyMeters < 0 || accuracyMeters > 50 ||
    typeof capturedAt !== "string" ||
    Number.isNaN(new Date(capturedAt).getTime())
  ) {
    return undefined;
  }
  return {
    latitude,
    longitude,
    heading: typeof heading === "number" && Number.isFinite(heading) &&
        heading >= 0 && heading < 360
      ? heading
      : null,
    speedMps: typeof speedMps === "number" && Number.isFinite(speedMps) &&
        speedMps >= 0
      ? speedMps
      : null,
    accuracyMeters,
    capturedAt: new Date(capturedAt).toISOString(),
  };
}

export type StationLocationCaptureMode =
  | "eligible_candidate"
  | "opaque_media"
  | "never";

/**
 * GPS do posto capturado no início do fluxo, sem atrito: só com o
 * opt-in de mapeamento ligado. Texto só captura quando o próprio
 * texto é candidato a abastecimento; texto comum nunca aciona o
 * GPS nem envia localização. Áudio e foto são mídia opaca para o
 * cliente, então podem capturar somente com permissão já
 * concedida, sem pedir nada. GPS desligado, negado, sem sinal ou
 * lento devolve undefined em silêncio e a conversa segue do mesmo
 * jeito. A captura viaja congelada na proposta e o servidor
 * revalida tudo na confirmação; capturar no toque de confirmar
 * gravaria o lugar errado.
 */
export async function captureStationLocationAtFlowStart(
  mode: StationLocationCaptureMode,
  signal?: AbortSignal,
): Promise<BinoStationLocation | undefined> {
  if (mode === "never" || signal?.aborted) return undefined;
  let finished = false;
  const capture = (async (): Promise<BinoStationLocation | undefined> => {
    try {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        return undefined;
      }
      // O cliente não enxerga o conteúdo de áudio nem de foto
      // antes de enviar. Nessa mídia opaca, a captura só acontece
      // com permissão já concedida: nunca abre pedido de
      // permissão e, sem a API de permissões para provar a
      // concessão, não captura. Texto comum nem chega aqui.
      if (mode === "opaque_media") {
        if (!navigator.permissions?.query) return undefined;
        const permission = await navigator.permissions.query({
          name: "geolocation",
        });
        if (
          permission.state !== "granted" || finished || signal?.aborted
        ) {
          return undefined;
        }
      }
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return undefined;
      const { data: profile } = await supabase
        .from("profiles")
        .select("station_mapping_enabled")
        .eq("user_id", auth.user.id)
        .single();
      if (!profile?.station_mapping_enabled || finished || signal?.aborted) {
        return undefined;
      }
      return await new Promise<BinoStationLocation | undefined>((resolve) => {
        const timer = setTimeout(() => resolve(undefined), 2500);
        navigator.geolocation.getCurrentPosition(
          (position) => {
            clearTimeout(timer);
            resolve(
              position.coords.accuracy > 50
                ? undefined
                : {
                  latitude: position.coords.latitude,
                  longitude: position.coords.longitude,
                  heading: position.coords.heading,
                  speedMps: position.coords.speed,
                  accuracyMeters: position.coords.accuracy,
                  capturedAt: new Date(position.timestamp).toISOString(),
                },
            );
          },
          () => {
            clearTimeout(timer);
            resolve(undefined);
          },
          { timeout: 2500, maximumAge: 60_000 },
        );
      });
    } catch {
      return undefined;
    }
  })();
  // A etapa opcional inteira tem teto: leitura de perfil lenta ou
  // cancelamento do motorista nunca seguram a mensagem.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([
      capture,
      new Promise<undefined>((resolve) => {
        const finish = () => {
          finished = true;
          resolve(undefined);
        };
        timer = setTimeout(finish, 3000);
        onAbort = finish;
        signal?.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
  } finally {
    finished = true;
    if (timer) clearTimeout(timer);
    if (onAbort) signal?.removeEventListener("abort", onAbort);
  }
}

const FUELING_CANDIDATE_PATTERN =
  /abastec|diesel|gasolina|etanol|gnv|arla|posto|notinha|comprovante|tanque|combust[ií]vel/i;

export function parseBinoProposal(raw: unknown): BinoProposal | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const data = raw as Record<string, unknown>;
  if (typeof data.kind !== "string" || !BINO_PROPOSAL_KINDS.has(data.kind)) {
    return undefined;
  }
  const idempotencyKey = cleanProposalText(data.idempotencyKey, 200);
  const tripId = cleanProposalText(data.tripId, 200);
  const tripLabel = cleanProposalText(data.tripLabel, 160);
  const date = cleanProposalText(data.date, 40);
  const value = data.value;
  if (
    !idempotencyKey ||
    !BINO_PROPOSAL_UUID_PATTERN.test(idempotencyKey) ||
    !tripId ||
    !BINO_PROPOSAL_UUID_PATTERN.test(tripId) ||
    !tripLabel ||
    !date ||
    !isValidProposalDate(date) ||
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value <= 0 ||
    value > BINO_PROPOSAL_MAX_VALUE ||
    // Valor que arredonda pra zero centavos o servidor recusa.
    Math.round(value * 100) <= 0
  ) {
    return undefined;
  }
  // Litros presente mas fora do limite do servidor invalida a
  // proposta inteira: descartar o campo em silêncio lançaria um
  // abastecimento diferente do que o cartão mostrou.
  let liters: number | undefined;
  if (data.liters !== undefined && data.liters !== null) {
    if (
      typeof data.liters !== "number" ||
      !Number.isFinite(data.liters) ||
      data.liters <= 0 ||
      data.liters > BINO_PROPOSAL_MAX_LITERS ||
      Math.round(data.liters * 100) <= 0
    ) {
      return undefined;
    }
    liters = data.liters;
  }
  // Tanque presente mas não-booleano invalida; ausente em
  // abastecimento é cartão antigo: o cartão pergunta e só
  // confirma depois da escolha, nunca assume.
  if (
    data.fullTank !== undefined && data.fullTank !== null &&
    typeof data.fullTank !== "boolean"
  ) {
    return undefined;
  }
  const fullTank = typeof data.fullTank === "boolean" ? data.fullTank : undefined;
  if (
    data.kmCurrent !== undefined && data.kmCurrent !== null &&
    (typeof data.kmCurrent !== "number" ||
      !Number.isFinite(data.kmCurrent) ||
      data.kmCurrent <= 0 ||
      data.kmCurrent > 9_999_999)
  ) {
    return undefined;
  }
  const kmCurrent =
    typeof data.kmCurrent === "number" ? Math.round(data.kmCurrent) : undefined;
  const category = cleanProposalText(data.category, 80);
  const categoryLabel = cleanProposalText(data.categoryLabel, 80);
  const description = cleanProposalText(data.description, 240);
  const station = cleanProposalText(data.station, 160);
  const stationCnpjRaw = cleanProposalText(data.stationCnpj, 20)?.replace(/\D/g, "");
  const stationCnpj = stationCnpjRaw && /^\d{14}$/.test(stationCnpjRaw)
    ? stationCnpjRaw
    : undefined;
  const cnpjSource = stationCnpj &&
      (data.cnpjSource === "nfce_qr" ||
        data.cnpjSource === "receipt_image" ||
        data.cnpjSource === "manual")
    ? data.cnpjSource
    : undefined;
  const receiptIssuedAtRaw = cleanProposalText(data.receiptIssuedAt, 40);
  const receiptIssuedAt = receiptIssuedAtRaw &&
      !Number.isNaN(new Date(receiptIssuedAtRaw).getTime())
    ? new Date(receiptIssuedAtRaw).toISOString()
    : undefined;
  const fuelType = typeof data.fuelType === "string" &&
      ["diesel_s10", "diesel_s500", "diesel", "gasolina", "etanol", "gnv", "arla32"]
        .includes(data.fuelType)
    ? data.fuelType
    : undefined;
  let version: number | undefined | null;
  if (data.version === undefined || data.version === null) {
    version = undefined;
  } else if (
    typeof data.version === "number" &&
    Number.isSafeInteger(data.version) &&
    data.version >= 1
  ) {
    version = data.version;
  } else {
    version = null;
  }
  if (version === null) return undefined;
  const stationLocation = parseBinoStationLocation(data.stationLocation);
  const origin = cleanProposalText(data.origin, 160);
  const destination = cleanProposalText(data.destination, 160);
  let attachmentId: string | undefined;
  if (data.attachmentId !== undefined && data.attachmentId !== null) {
    const cleanAttachment = cleanProposalText(data.attachmentId, 200);
    if (!cleanAttachment || !BINO_PROPOSAL_UUID_PATTERN.test(cleanAttachment)) {
      return undefined;
    }
    attachmentId = cleanAttachment.toLowerCase();
  }
  return {
    kind: data.kind as BinoProposalKind,
    idempotencyKey: idempotencyKey.toLowerCase(),
    ...(version !== undefined ? { version } : {}),
    tripId: tripId.toLowerCase(),
    tripLabel,
    value,
    ...(category ? { category } : {}),
    ...(categoryLabel ? { categoryLabel } : {}),
    ...(description ? { description } : {}),
    ...(station ? { station } : {}),
    ...(stationCnpj ? { stationCnpj } : {}),
    ...(cnpjSource ? { cnpjSource } : {}),
    ...(receiptIssuedAt ? { receiptIssuedAt } : {}),
    ...(fuelType ? { fuelType } : {}),
    ...(data.explicitNow === true ? { explicitNow: true } : {}),
    ...(stationLocation ? { stationLocation } : {}),
    ...(liters !== undefined ? { liters } : {}),
    ...(fullTank !== undefined ? { fullTank } : {}),
    ...(kmCurrent !== undefined ? { kmCurrent } : {}),
    ...(origin ? { origin } : {}),
    ...(destination ? { destination } : {}),
    ...(attachmentId ? { attachmentId } : {}),
    date,
  };
}

/**
 * Confirmação do lote enviada sem resposta confiável: pode ter
 * lançado tudo. Mesmo caminho honesto do lançamento único —
 * tentar de novo, porque a idempotencyKey impede lançar em dobro.
 */
export const BINO_BATCH_UNKNOWN_NOTICE =
  "Não sei se esses lançamentos chegaram. Toca em tentar de novo — se já tiver lançado, não lança duas vezes.";

export const BINO_BATCH_MIN_ITEMS = 2;
export const BINO_BATCH_MAX_ITEMS = 5;

/**
 * Confere o lote que veio da função `bino` antes de confiar nele:
 * 2 a 5 itens, cada um uma proposta válida por si, todos da mesma
 * viagem do lote, chaves únicas (a do lote inclusive) e `version`
 * inteira a partir de 1. Lote torto devolve `undefined` e some em
 * silêncio — nenhum item entra pela metade.
 */
export function parseBinoBatchProposal(
  raw: unknown,
): BinoBatchProposal | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const data = raw as Record<string, unknown>;
  const idempotencyKey = cleanProposalText(data.idempotencyKey, 200);
  const tripId = cleanProposalText(data.tripId, 200);
  const tripLabel = cleanProposalText(data.tripLabel, 160);
  const version = data.version;
  if (
    !idempotencyKey ||
    !BINO_PROPOSAL_UUID_PATTERN.test(idempotencyKey) ||
    !tripId ||
    !BINO_PROPOSAL_UUID_PATTERN.test(tripId) ||
    !tripLabel ||
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    !Array.isArray(data.items) ||
    data.items.length < BINO_BATCH_MIN_ITEMS ||
    data.items.length > BINO_BATCH_MAX_ITEMS
  ) {
    return undefined;
  }
  const normalizedBatchKey = idempotencyKey.toLowerCase();
  const normalizedTripId = tripId.toLowerCase();
  const items: BinoProposal[] = [];
  const seenKeys = new Set<string>([normalizedBatchKey]);
  for (const rawItem of data.items) {
    const item = parseBinoProposal(rawItem);
    if (
      !item ||
      // Comprovante de foto só vincula lançamento único.
      item.attachmentId ||
      item.tripId !== normalizedTripId ||
      seenKeys.has(item.idempotencyKey)
    ) {
      return undefined;
    }
    seenKeys.add(item.idempotencyKey);
    // O nome da viagem que vale é o do lote: o cartão mostra um
    // nome só, e o que confirma é exatamente o que ele mostrou.
    items.push({ ...item, tripLabel });
  }
  return {
    idempotencyKey: normalizedBatchKey,
    tripId: normalizedTripId,
    tripLabel,
    version,
    items,
  };
}

/**
 * Valor digitado no cartão do lote, em pt-BR simples: "85",
 * "85,5", "1.234,56" (ponto de milhar, vírgula decimal) e também
 * "1234.56". Devolve o número em reais ou `undefined` quando o
 * texto não é um valor lançável — o cartão bloqueia o confirmar
 * em vez de arredondar em silêncio o que o motorista digitou.
 */
export function parseBinoBatchValueText(text: string): number | undefined {
  const clean = text.trim().replace(/^R\$\s*/i, "").replace(/\s+/g, "");
  if (!clean) return undefined;
  let normalized: string;
  if (clean.includes(",")) {
    // Com vírgula, ponto só pode ser milhar: "1.234,56".
    if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(clean)) {
      return undefined;
    }
    normalized = clean.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(clean)) {
    // Só ponto de milhar, sem centavos: "1.234" é mil e pouco.
    normalized = clean.replace(/\./g, "");
  } else {
    if (!/^\d+(\.\d{1,2})?$/.test(clean)) return undefined;
    normalized = clean;
  }
  const value = Number(normalized);
  if (
    !Number.isFinite(value) ||
    value <= 0 ||
    value > BINO_PROPOSAL_MAX_VALUE ||
    Math.round(value * 100) <= 0
  ) {
    return undefined;
  }
  // Centavos exatos: o valor confirmado é o valor exibido.
  return Math.round(value * 100) / 100;
}

/** Edição de um item do lote antes de confirmar. */
export interface BinoBatchItemEdit {
  value?: number;
  /** Só abastecimento: tanque cheio ou parcial. */
  fullTank?: boolean;
  /** Só abastecimento: km do painel. */
  kmCurrent?: number;
}

/**
 * Edita um item do lote sem tocar nos demais: devolve um lote
 * novo, com `version` uma acima, ou `undefined` quando a edição
 * não é lançável (valor fora do limite, tanque/km em item que
 * não é abastecimento, chave que não existe). O lote original
 * nunca é alterado.
 */
export function editBinoBatchItem(
  batch: BinoBatchProposal,
  itemIdempotencyKey: string,
  edit: BinoBatchItemEdit,
): BinoBatchProposal | undefined {
  const clean = parseBinoBatchProposal(batch);
  if (!clean) return undefined;
  const normalizedItemKey = itemIdempotencyKey.toLowerCase();
  const index = clean.items.findIndex(
    (item) => item.idempotencyKey === normalizedItemKey,
  );
  if (index < 0) return undefined;
  const current = clean.items[index];
  if (
    (edit.fullTank !== undefined || edit.kmCurrent !== undefined) &&
    current.kind !== "abastecimento"
  ) {
    return undefined;
  }
  // Valor editado é centavo exato: fração de centavo não confirma
  // um número diferente do que o cartão exibiu.
  if (
    edit.value !== undefined &&
    (!Number.isFinite(edit.value) ||
      Math.abs(edit.value * 100 - Math.round(edit.value * 100)) > 1e-9)
  ) {
    return undefined;
  }
  const edited: BinoProposal = {
    ...current,
    ...(edit.value !== undefined ? { value: edit.value } : {}),
    ...(edit.fullTank !== undefined ? { fullTank: edit.fullTank } : {}),
    ...(edit.kmCurrent !== undefined ? { kmCurrent: edit.kmCurrent } : {}),
  };
  const parsedItem = parseBinoProposal(edited);
  if (!parsedItem) return undefined;
  // Km fracionário o parse arredonda; aqui edição torta bloqueia
  // em vez de confirmar um km diferente do digitado.
  if (
    edit.kmCurrent !== undefined &&
    (!Number.isInteger(edit.kmCurrent) || edit.kmCurrent <= 0)
  ) {
    return undefined;
  }
  const items = clean.items.map((item, i) =>
    i === index ? { ...parsedItem, tripLabel: clean.tripLabel } : item,
  );
  return { ...clean, version: clean.version + 1, items };
}

export interface BinoBatchTotals {
  expensesTotal: number | null;
  freightsTotal: number | null;
  netTotal: number | null;
}

/**
 * Totais do lote exibido. Valor ainda inválido em edição devolve
 * total nulo, nunca uma soma parcial com cara de certa.
 */
export function calculateBinoBatchTotals(
  items: Array<{ kind: BinoProposalKind; value: number | undefined }>,
): BinoBatchTotals {
  if (items.some((item) =>
    item.value === undefined || !Number.isFinite(item.value)
  )) {
    return { expensesTotal: null, freightsTotal: null, netTotal: null };
  }
  const sum = (kind: "frete" | "saida") =>
    Math.round(
      items
        .filter((item) =>
          kind === "frete" ? item.kind === "frete" : item.kind !== "frete"
        )
        .reduce((total, item) => total + (item.value ?? 0), 0) * 100,
    ) / 100;
  const expensesTotal = sum("saida");
  const freightsTotal = sum("frete");
  return {
    expensesTotal,
    freightsTotal,
    netTotal: Math.round((freightsTotal - expensesTotal) * 100) / 100,
  };
}

/**
 * Confirmação de habilidade enviada sem resposta confiável: pode
 * ter aberto a viagem. Mesmo caminho honesto do lançamento —
 * tentar de novo, porque a idempotencyKey impede abrir em dobro.
 */
export const BINO_SKILL_UNKNOWN_NOTICE =
  "Não sei se abri essa viagem. Toca em tentar de novo — se já tiver aberto, não abre duas vezes.";

export const BINO_CLOSE_SKILL_UNKNOWN_NOTICE =
  "Não sei se fechei essa viagem. Toca em tentar de novo — se já tiver fechado, não fecha duas vezes.";

/**
 * Confere a habilidade que veio da função `bino` antes de confiar
 * nela: nome conhecido, UUIDs de verdade e veículo com nome.
 * Habilidade torta devolve `undefined` e é ignorada em silêncio —
 * o chat nunca quebra por causa de um cartão malformado.
 */
export function parseBinoSkillProposal(
  raw: unknown,
): BinoSkillProposal | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const data = raw as Record<string, unknown>;
  const idempotencyKey = cleanProposalText(data.idempotencyKey, 200);
  if (!idempotencyKey || !BINO_PROPOSAL_UUID_PATTERN.test(idempotencyKey)) {
    return undefined;
  }
  let version: number | undefined | null;
  if (data.version === undefined || data.version === null) {
    version = undefined;
  } else if (
    typeof data.version === "number" &&
    Number.isSafeInteger(data.version) &&
    data.version >= 1
  ) {
    version = data.version;
  } else {
    version = null;
  }
  if (version === null) return undefined;
  if (data.name === "abrir_viagem") {
    const vehicleId = cleanProposalText(data.vehicleId, 200);
    const vehicleLabel = cleanProposalText(data.vehicleLabel, 160);
    if (
      !vehicleId ||
      !BINO_PROPOSAL_UUID_PATTERN.test(vehicleId) ||
      !vehicleLabel
    ) {
      return undefined;
    }
    return {
      name: "abrir_viagem",
      idempotencyKey: idempotencyKey.toLowerCase(),
      ...(version !== undefined ? { version } : {}),
      vehicleId: vehicleId.toLowerCase(),
      vehicleLabel,
    };
  }
  if (data.name === "fechar_viagem") {
    const tripId = cleanProposalText(data.tripId, 200);
    const tripLabel = cleanProposalText(data.tripLabel, 160);
    if (!tripId || !BINO_PROPOSAL_UUID_PATTERN.test(tripId) || !tripLabel) {
      return undefined;
    }
    let vehicleLabel: string | undefined;
    if (data.vehicleLabel !== undefined && data.vehicleLabel !== null) {
      vehicleLabel = cleanProposalText(data.vehicleLabel, 160);
      if (!vehicleLabel) return undefined;
    }
    let arrivalKm: number | undefined;
    if (data.arrivalKm !== undefined && data.arrivalKm !== null) {
      if (
        typeof data.arrivalKm !== "number" ||
        !Number.isInteger(data.arrivalKm) ||
        data.arrivalKm <= 0 ||
        data.arrivalKm > 9_999_999
      ) {
        return undefined;
      }
      arrivalKm = data.arrivalKm;
    }
    if (!Array.isArray(data.plannedFreights) || data.plannedFreights.length > 200) {
      return undefined;
    }
    const plannedFreights: BinoPlannedFreightRef[] = [];
    const seenPlanned = new Set<string>();
    for (const rawPlanned of data.plannedFreights) {
      if (typeof rawPlanned !== "object" || rawPlanned === null) {
        return undefined;
      }
      const planned = rawPlanned as Record<string, unknown>;
      const plannedId = cleanProposalText(planned.id, 200);
      const plannedLabel = cleanProposalText(planned.label, 160);
      if (
        !plannedId ||
        !BINO_PROPOSAL_UUID_PATTERN.test(plannedId) ||
        !plannedLabel ||
        seenPlanned.has(plannedId.toLowerCase())
      ) {
        return undefined;
      }
      seenPlanned.add(plannedId.toLowerCase());
      plannedFreights.push({ id: plannedId.toLowerCase(), label: plannedLabel });
    }
    let activeFreightLabel: string | undefined;
    if (data.activeFreightLabel !== undefined && data.activeFreightLabel !== null) {
      activeFreightLabel = cleanProposalText(data.activeFreightLabel, 160);
      if (!activeFreightLabel) return undefined;
    }
    return {
      name: "fechar_viagem",
      idempotencyKey: idempotencyKey.toLowerCase(),
      ...(version !== undefined ? { version } : {}),
      tripId: tripId.toLowerCase(),
      tripLabel,
      ...(vehicleLabel ? { vehicleLabel } : {}),
      ...(arrivalKm !== undefined ? { arrivalKm } : {}),
      plannedFreights,
      ...(activeFreightLabel ? { activeFreightLabel } : {}),
    };
  }
  return undefined;
}

// Tetos sãos do resumo: acima disso não foi conta de viagem de
// verdade que gerou o número — o cartão some em vez de mostrar
// valor absurdo com cara de certo.
const BINO_SUMMARY_MAX_COUNT = 100_000;
const BINO_SUMMARY_MAX_MONEY = 100_000_000;
const BINO_SUMMARY_MAX_LITERS = 1_000_000;
const BINO_SUMMARY_MAX_KM_PER_LITER = 100;
const BINO_SUMMARY_MAX_DISTANCE_KM = 1_000_000;

function isValidSummaryCount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= BINO_SUMMARY_MAX_COUNT
  );
}

function isValidSummaryTotal(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= BINO_SUMMARY_MAX_MONEY
  );
}

/**
 * Confere o resumo que veio da função `bino`: contagens inteiras,
 * totais finitos e não-negativos, saldo finito (pode ser
 * negativo), média/distância `null` ou dentro do são. Resumo
 * torto devolve `undefined` e some em silêncio — número errado
 * com cara de certo é pior que resumo nenhum.
 */
export function parseBinoTripSummary(
  raw: unknown,
): BinoTripSummary | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const data = raw as Record<string, unknown>;
  const tripLabel = cleanProposalText(data.tripLabel, 160);
  if (
    !tripLabel ||
    !isValidSummaryCount(data.freightsCount) ||
    !isValidSummaryTotal(data.freightsTotal) ||
    !isValidSummaryTotal(data.commissionsTotal) ||
    !isValidSummaryCount(data.expensesCount) ||
    !isValidSummaryTotal(data.expensesTotal) ||
    !isValidSummaryCount(data.fuelingsCount) ||
    !isValidSummaryTotal(data.fuelingsTotal) ||
    typeof data.litersTotal !== "number" ||
    !Number.isFinite(data.litersTotal) ||
    data.litersTotal < 0 ||
    data.litersTotal > BINO_SUMMARY_MAX_LITERS ||
    typeof data.balance !== "number" ||
    !Number.isFinite(data.balance) ||
    Math.abs(data.balance) > BINO_SUMMARY_MAX_MONEY
  ) {
    return undefined;
  }
  let averageKmPerLiter: number | null = null;
  if (data.averageKmPerLiter !== null && data.averageKmPerLiter !== undefined) {
    if (
      typeof data.averageKmPerLiter !== "number" ||
      !Number.isFinite(data.averageKmPerLiter) ||
      data.averageKmPerLiter <= 0 ||
      data.averageKmPerLiter > BINO_SUMMARY_MAX_KM_PER_LITER
    ) {
      return undefined;
    }
    averageKmPerLiter = data.averageKmPerLiter;
  }
  let distanceKm: number | null = null;
  if (data.distanceKm !== null && data.distanceKm !== undefined) {
    if (
      typeof data.distanceKm !== "number" ||
      !Number.isFinite(data.distanceKm) ||
      data.distanceKm < 0 ||
      data.distanceKm > BINO_SUMMARY_MAX_DISTANCE_KM
    ) {
      return undefined;
    }
    distanceKm = data.distanceKm;
  }
  const distanceSource =
    data.distanceSource === "rodada" || data.distanceSource === "estimada"
      ? data.distanceSource
      : null;
  let personalExpensesTotal = 0;
  if (data.personalExpensesTotal !== null && data.personalExpensesTotal !== undefined) {
    if (!isValidSummaryTotal(data.personalExpensesTotal)) return undefined;
    personalExpensesTotal = data.personalExpensesTotal;
  }
  return {
    tripLabel,
    freightsCount: data.freightsCount,
    freightsTotal: data.freightsTotal,
    commissionsTotal: data.commissionsTotal,
    expensesCount: data.expensesCount,
    expensesTotal: data.expensesTotal,
    fuelingsCount: data.fuelingsCount,
    fuelingsTotal: data.fuelingsTotal,
    litersTotal: data.litersTotal,
    balance: data.balance,
    averageKmPerLiter,
    distanceKm,
    distanceSource,
    personalExpensesTotal,
  };
}

function parseBinoSavedRecord(raw: unknown): BinoSavedRecord | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const data = raw as Record<string, unknown>;
  const table = cleanProposalText(data.table, 80);
  const id = data.id;
  const validId =
    (typeof id === "string" && id.trim().length > 0 && id.length <= 200) ||
    (typeof id === "number" && Number.isFinite(id));
  if (!table || !validId) return undefined;
  return { table, id: id as string | number };
}

/**
 * Registros do lote guardados: só valem inteiros, um por item e
 * sem repetição — registro faltando ou duplicado não prova que o
 * lote entrou, então o cartão não finge "salvo" com ele.
 */
function parseBinoSavedRecords(
  raw: unknown,
  expectedCount: number,
): BinoSavedRecord[] | undefined {
  if (!Array.isArray(raw) || raw.length !== expectedCount) return undefined;
  const records: BinoSavedRecord[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) return undefined;
    const data = entry as Record<string, unknown>;
    const table = data.table;
    const id = data.id;
    if (
      (table !== "expenses" && table !== "fuelings" &&
        table !== "freights") ||
      typeof id !== "string" ||
      !BINO_PROPOSAL_UUID_PATTERN.test(id)
    ) {
      return undefined;
    }
    const normalizedId = id.toLowerCase();
    const identity = `${table}:${normalizedId}`;
    if (seen.has(identity)) return undefined;
    seen.add(identity);
    records.push({ table, id: normalizedId });
  }
  return records;
}

function parseBinoBatchDrafts(
  raw: unknown,
  expectedCount: number,
): BinoBatchItemDraft[] | undefined {
  if (!Array.isArray(raw) || raw.length !== expectedCount) return undefined;
  const drafts: BinoBatchItemDraft[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) return undefined;
    const data = entry as Record<string, unknown>;
    if (
      typeof data.valueText !== "string" || data.valueText.length > 32 ||
      typeof data.kmText !== "string" || data.kmText.length > 16 ||
      (data.fullTank !== undefined && typeof data.fullTank !== "boolean")
    ) {
      return undefined;
    }
    drafts.push({
      valueText: data.valueText,
      ...(typeof data.fullTank === "boolean"
        ? { fullTank: data.fullTank }
        : {}),
      kmText: data.kmText,
    });
  }
  return drafts;
}

/**
 * Limpa os cartões ao reler a conversa guardada neste celular:
 * proposta/habilidade/resumo inválidos somem (a resposta
 * continua), "salvando" preso de um fechamento no meio vira erro
 * que dá para tentar de novo sem lançar/abrir em dobro, e "salvo"
 * sem registro não finge que entrou. Lançamento e habilidade
 * dividem o mesmo estado — uma resposta, um cartão de ação.
 */
function sanitizeBinoProposalFields(message: BinoChatMessage): BinoChatMessage {
  if (
    !message.proposal &&
    !message.skillProposal &&
    !message.batchProposal &&
    !message.summary &&
    !message.proposalStatus &&
    !message.savedRecord &&
    !message.savedRecords
  ) {
    return message;
  }
  const summary = parseBinoTripSummary(message.summary);
  const base: BinoChatMessage = { ...message };
  if (summary) {
    base.summary = summary;
  } else {
    delete base.summary;
  }
  const proposal = parseBinoProposal(message.proposal);
  // Um cartão de ação por resposta: lançamento único primeiro,
  // depois habilidade, e o lote só entra sem nenhum dos dois —
  // nunca dois cartões disputando a mesma bolha.
  const skillProposal = proposal
    ? undefined
    : parseBinoSkillProposal(message.skillProposal);
  const batchProposal =
    proposal || skillProposal
      ? undefined
      : parseBinoBatchProposal(message.batchProposal);
  if (!proposal && !skillProposal && !batchProposal) {
    const clean = { ...base };
    delete clean.proposal;
    delete clean.skillProposal;
    delete clean.batchProposal;
    delete clean.batchDrafts;
    delete clean.batchDraftsKey;
    delete clean.proposalStatus;
    delete clean.proposalUncertain;
    delete clean.savedRecord;
    delete clean.savedRecords;
    delete clean.proposalError;
    return clean;
  }
  const isSkill = Boolean(skillProposal);
  const isCloseSkill = skillProposal?.name === "fechar_viagem";
  const isBatch = Boolean(batchProposal);
  // Rascunho guardado antes de existir batchDraftsKey continua
  // valendo (mesma mensagem, mesmo lote); chave presente e de outro
  // lote é que descarta, para edição não atravessar cartão trocado.
  const batchDrafts = batchProposal &&
      (message.batchDraftsKey === undefined ||
        (typeof message.batchDraftsKey === "string" &&
          message.batchDraftsKey.toLowerCase() ===
            batchProposal.idempotencyKey))
    ? parseBinoBatchDrafts(message.batchDrafts, batchProposal.items.length)
    : undefined;
  const cardFields: Partial<BinoChatMessage> = {
    proposal,
    skillProposal,
    batchProposal,
    batchDrafts,
    batchDraftsKey: batchDrafts ? batchProposal?.idempotencyKey : undefined,
  };
  const parsedRecord = parseBinoSavedRecord(message.savedRecord);
  // Viagem aberta desfaz pelo registro da tabela de viagens;
  // registro de outra tabela não prova que abriu. Lote desfaz
  // pelos registros dele, nunca pelo registro único.
  const savedRecord = isBatch
    ? undefined
    : isSkill && parsedRecord?.table !== "trips"
      ? undefined
      : parsedRecord;
  const savedRecords = batchProposal
    ? parseBinoSavedRecords(message.savedRecords, batchProposal.items.length)
    : undefined;
  const hasSavedProof = isBatch ? Boolean(savedRecords) : Boolean(savedRecord);
  const status = message.proposalStatus;
  if (status === "salvo" && hasSavedProof) {
    return {
      ...base,
      ...cardFields,
      proposalStatus: "salvo",
      proposalUncertain: undefined,
      savedRecord,
      savedRecords,
      proposalError:
        typeof message.proposalError === "string" && message.proposalError
          ? message.proposalError
          : undefined,
    };
  }
  if (status === "cancelado" || status === "desfeito") {
    return {
      ...base,
      ...cardFields,
      proposalStatus: status,
      proposalUncertain: undefined,
      savedRecord: status === "desfeito" ? savedRecord : undefined,
      savedRecords: status === "desfeito" ? savedRecords : undefined,
      proposalError: undefined,
    };
  }
  if (status === "recusado") {
    return {
      ...base,
      ...cardFields,
      proposalStatus: "recusado",
      proposalUncertain: undefined,
      savedRecord: undefined,
      savedRecords: undefined,
      proposalError:
        typeof message.proposalError === "string" && message.proposalError
          ? message.proposalError
          : isCloseSkill
            ? "Não fechei essa viagem. Me pede de novo do jeito certo, por favor."
            : isSkill
            ? "Não abri essa viagem. Me pede de novo do jeito certo, por favor."
            : isBatch
              ? "Não lancei esses registros. Me pede de novo do jeito certo, por favor."
              : "Não lancei esse registro. Me pede de novo do jeito certo, por favor.",
    };
  }
  if (status === "erro") {
    return {
      ...base,
      ...cardFields,
      proposalStatus: "erro",
      // Resultado desconhecido continua desconhecido depois de
      // reabrir o app: sem Cancelar, só tentar de novo.
      proposalUncertain: message.proposalUncertain === true ? true : undefined,
      savedRecord: undefined,
      savedRecords: undefined,
      proposalError:
        typeof message.proposalError === "string" && message.proposalError
          ? message.proposalError
          : isCloseSkill
            ? "Não consegui fechar a viagem agora. Tenta de novo."
            : isSkill
            ? "Não consegui abrir a viagem agora. Tenta de novo."
            : isBatch
              ? "Não consegui lançar esses registros agora. Tenta de novo."
              : "Não consegui lançar agora. Tenta de novo.",
    };
  }
  if (status === "salvando" || status === "salvo") {
    // Fechou no meio (ou "salvo" sem registro): não dá para afirmar
    // que entrou. Tentar de novo é seguro — a idempotencyKey impede
    // o dobro se o primeiro tiver chegado.
    return {
      ...base,
      ...cardFields,
      proposalStatus: "erro",
      proposalUncertain: true,
      savedRecord: undefined,
      savedRecords: undefined,
      proposalError: isCloseSkill
        ? BINO_CLOSE_SKILL_UNKNOWN_NOTICE
        : isSkill
        ? BINO_SKILL_UNKNOWN_NOTICE
        : isBatch
          ? BINO_BATCH_UNKNOWN_NOTICE
          : BINO_PROPOSAL_UNKNOWN_NOTICE,
    };
  }
  return {
    ...base,
    ...cardFields,
    proposalStatus: "pendente",
    proposalUncertain: undefined,
    savedRecord: undefined,
    savedRecords: undefined,
    proposalError: undefined,
  };
}

const BINO_IMAGE_DATA_URL_PATTERN =
  /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
// Teto da foto comprimida guardada (data: infla ~1,3x): acima
// disso não foi a nossa compressão que guardou — não confia.
const MAX_IMAGE_DATA_URL_LENGTH = 2_800_000;

export function isValidBinoImageDataUrl(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= MAX_IMAGE_DATA_URL_LENGTH &&
    BINO_IMAGE_DATA_URL_PATTERN.test(value)
  );
}

/**
 * Foto relida do celular só vale se for data: de imagem nos
 * formatos do contrato. Endereço blob:/http: ou base64 torto sai
 * fora (a legenda e a resposta continuam) em vez de quebrar a
 * bolha ou vazar para a tela um endereço que não é nosso.
 */
function sanitizeBinoImageFields(message: BinoChatMessage): BinoChatMessage {
  if (!message.imageUrl && !message.imageAttached) return message;
  if (isValidBinoImageDataUrl(message.imageUrl)) {
    return { ...message, imageAttached: true };
  }
  const clean = { ...message, imageAttached: true };
  delete clean.imageUrl;
  return clean;
}

const HISTORY_PREFIX = "bino-chat-historico:";
const PENDING_PREFIX = "bino-chat-pendentes:";
const SEEN_PREFIX = "bino-chat-ja-usou:";
const MAX_HISTORY_MESSAGES = 30;

function scopedKey(prefix: string, userId: string | null | undefined): string {
  return `${prefix}${userId ?? "anonimo"}`;
}

function readJsonArray(key: string): unknown[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJsonArray(key: string, value: unknown[]): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Celular sem espaço ou armazenamento bloqueado: o chat continua
    // funcionando nesta sessão, só não guarda o histórico. Quem chama
    // recebe `false` e decide o que fazer (ver saveBinoConversations).
    return false;
  }
}

export function getBinoGreeting(options: {
  online: boolean;
  hasChattedBefore: boolean;
}): string {
  if (!options.online) return BINO_GREETING_OFFLINE;
  return options.hasChattedBefore ? BINO_GREETING_RETURNING : BINO_GREETING_FIRST;
}

export function hasUsedBinoBefore(userId: string | null | undefined): boolean {
  try {
    return localStorage.getItem(scopedKey(SEEN_PREFIX, userId)) === "1";
  } catch {
    return false;
  }
}

export function markBinoAsUsed(userId: string | null | undefined): void {
  try {
    localStorage.setItem(scopedKey(SEEN_PREFIX, userId), "1");
  } catch {
    // Sem armazenamento, a saudação volta a ser a da primeira vez.
  }
}

export function readBinoHistory(userId: string | null | undefined): BinoChatMessage[] {
  return readJsonArray(scopedKey(HISTORY_PREFIX, userId))
    .filter(
      (item): item is BinoChatMessage =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as BinoChatMessage).text === "string" &&
        ((item as BinoChatMessage).role === "user" ||
          (item as BinoChatMessage).role === "bino"),
    )
    .map(sanitizeBinoProposalFields)
    .map(sanitizeBinoImageFields);
}

export function saveBinoHistory(
  userId: string | null | undefined,
  messages: BinoChatMessage[],
): void {
  writeJsonArray(
    scopedKey(HISTORY_PREFIX, userId),
    messages.slice(-MAX_HISTORY_MESSAGES),
  );
}

export function readPendingBinoMessages(
  userId: string | null | undefined,
): string[] {
  return readJsonArray(scopedKey(PENDING_PREFIX, userId)).filter(
    (item): item is string => typeof item === "string" && item.trim().length > 0,
  );
}

export function queueBinoMessage(
  userId: string | null | undefined,
  text: string,
): void {
  const pending = readPendingBinoMessages(userId);
  pending.push(text);
  writeJsonArray(scopedKey(PENDING_PREFIX, userId), pending);
}

export function clearPendingBinoMessages(
  userId: string | null | undefined,
): void {
  try {
    localStorage.removeItem(scopedKey(PENDING_PREFIX, userId));
  } catch {
    // Fila já vazia ou armazenamento indisponível: nada a fazer.
  }
}

export interface BinoConversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: BinoChatMessage[];
}

const CONVERSATIONS_PREFIX = "bino-chats:v1:";
const PENDING_V2_PREFIX = "bino-chat-pendentes-v2:";
const MAX_CONVERSATIONS = 50;
const MAX_HISTORY_SENT = 10;

export function newBinoConversationId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function titleFromMessage(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "Conversa nova";
  return clean.length > 40 ? `${clean.slice(0, 40).trim()}…` : clean;
}

export function formatBinoDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

export function formatBinoTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/**
 * Título que aparece na lista. Conversa sem título próprio não vira mais
 * uma "Conversa nova" igual a todas as outras: usa o primeiro assunto
 * que o usuário escreveu e, sem assunto nenhum, a data da conversa.
 */
/** Saudação sozinha não é assunto: "Opa eai" não pode virar título. */
export function isBinoGreetingOnly(text: string): boolean {
  const clean = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return true;
  const greetings = new Set([
    "opa", "opa eai", "opa e ai", "eai", "e ai", "oi", "ola", "blz",
    "beleza", "fala", "fala ai", "bom dia", "boa tarde", "boa noite",
    "tudo bem", "tudo certo", "opa tudo bem", "oi bino", "opa bino",
  ]);
  return greetings.has(clean);
}

/** "Hoje, 14:32" / "Ontem, 09:10" / "11/12, 12:00" — pra diferenciar
 * conversas do mesmo dia na lista. */
export function formatBinoWhen(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const time = formatBinoTime(iso);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, now)) return `Hoje, ${time}`;
  if (sameDay(date, yesterday)) return `Ontem, ${time}`;
  return `${formatBinoDate(iso)}, ${time}`;
}

/** Data curta da lista: hora hoje, "Ontem", senão dd/mm. */
export function formatBinoListDate(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, now)) return formatBinoTime(iso);
  if (sameDay(date, yesterday)) return "Ontem";
  return formatBinoDate(iso);
}

export function displayBinoTitle(chat: BinoConversation): string {
  if (
    chat.title &&
    chat.title !== "Conversa nova" &&
    !isBinoGreetingOnly(chat.title)
  ) {
    return chat.title;
  }
  const subject = chat.messages.find(
    (message) =>
      message.role === "user" && !isBinoGreetingOnly(message.text),
  );
  if (subject) {
    return subject.text === "[Foto]" && subject.imageAttached
      ? "Foto"
      : titleFromMessage(subject.text);
  }
  const when = formatBinoWhen(chat.createdAt);
  return when ? `Conversa de ${when}` : "Conversa nova";
}

/** Conversa só com a saudação do Bino (nenhuma pergunta ainda):
 * reaproveitar em vez de empilhar duplicatas na lista. */
export function isBinoEmptyGreetingChat(chat: BinoConversation): boolean {
  return !chat.messages.some((message) => message.role === "user");
}

export function createBinoConversation(
  firstMessage?: BinoChatMessage,
): BinoConversation {
  const now = new Date().toISOString();
  return {
    id: newBinoConversationId(),
    title:
      firstMessage && firstMessage.role === "user"
        ? firstMessage.text === "[Foto]" && firstMessage.imageAttached
          ? "Foto"
          : titleFromMessage(firstMessage.text)
        : "Conversa nova",
    createdAt: now,
    updatedAt: now,
    messages: firstMessage ? [firstMessage] : [],
  };
}

export function listBinoConversations(
  userId: string | null | undefined,
): BinoConversation[] {
  const list = readJsonArray(scopedKey(CONVERSATIONS_PREFIX, userId))
    .filter(
      (item): item is BinoConversation =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as BinoConversation).id === "string" &&
        Array.isArray((item as BinoConversation).messages),
    )
    .map((chat) => ({
      ...chat,
      // Mensagem torta guardada no celular (null, texto solto,
      // número) sai fora em vez de quebrar o carregamento inteiro.
      messages: chat.messages
        .filter(
          (item): item is BinoChatMessage =>
            typeof item === "object" &&
            item !== null &&
            typeof (item as BinoChatMessage).text === "string" &&
            ((item as BinoChatMessage).role === "user" ||
              (item as BinoChatMessage).role === "bino"),
        )
        .map(sanitizeBinoProposalFields)
        .map(sanitizeBinoImageFields),
    }));
  if (list.length > 0) return list;
  // Migração: quem já conversava numa conversa só não perde o histórico.
  const legacy = readBinoHistory(userId);
  if (legacy.length === 0) return [];
  const firstUser = legacy.find((message) => message.role === "user");
  const migrated: BinoConversation = {
    id: newBinoConversationId(),
    title: firstUser ? titleFromMessage(firstUser.text) : "Conversa nova",
    createdAt: legacy[0]?.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messages: legacy,
  };
  saveBinoConversations(userId, [migrated]);
  return [migrated];
}

export interface BinoSaveResult {
  /** `false` quando nem sem áudio/foto o histórico coube no celular. */
  ok: boolean;
  /** `true` quando algum áudio em data: foi descartado para salvar o resto. */
  audioDropped: boolean;
  /** `true` quando alguma foto foi descartada para salvar o resto. */
  imageDropped: boolean;
}

export function saveBinoConversations(
  userId: string | null | undefined,
  conversations: BinoConversation[],
): BinoSaveResult {
  const byRecency = [...conversations].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  // Conversa com pergunta guardada na fila offline fica FORA do
  // corte das 50: sem a conversa salva, a drenagem descartaria a
  // pergunta como "conversa apagada" e ela se perderia — nem com
  // 51 conversas pendentes. E conversa nova sem fila também não
  // some: o limite de 50 vale só para as sem pendências, por
  // recência.
  const pendingConversationIds = new Set(
    listPendingBinoMessages(userId).map((item) => item.conversationId),
  );
  const withPending = byRecency.filter((chat) =>
    pendingConversationIds.has(chat.id),
  );
  const withoutPending = byRecency.filter(
    (chat) => !pendingConversationIds.has(chat.id),
  );
  const kept = [
    ...withPending,
    ...withoutPending.slice(0, MAX_CONVERSATIONS),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const sorted = kept
    .map((chat) => ({
      ...chat,
      // Áudio em blob morre quando o app fecha: não guarda endereço
      // quebrado. Áudio em data: (curto) continua tocando depois.
      // Foto idem: só data: de imagem válido é guardado.
      messages: chat.messages.map((message) => {
        let clean = message;
        if (clean.audioUrl && !clean.audioUrl.startsWith("data:")) {
          clean = { ...clean, audioUrl: undefined };
        }
        if (clean.voiceAudioUrl) {
          clean = { ...clean, voiceAudioUrl: undefined, voiceDurationSeconds: undefined };
        }
        if (clean.imageUrl && !isValidBinoImageDataUrl(clean.imageUrl)) {
          clean = { ...clean, imageUrl: undefined, imageAttached: true };
        }
        return clean;
      }),
    }));
  // Sem conversa nenhuma, não deixa um "[]" no celular: apagar tudo
  // apaga de verdade, e a leitura volta a ser lista vazia.
  if (sorted.length === 0) {
    try {
      localStorage.removeItem(scopedKey(CONVERSATIONS_PREFIX, userId));
      return { ok: true, audioDropped: false, imageDropped: false };
    } catch {
      // Armazenamento indisponível: nada a apagar.
      return { ok: false, audioDropped: false, imageDropped: false };
    }
  }
  const key = scopedKey(CONVERSATIONS_PREFIX, userId);
  if (writeJsonArray(key, sorted)) {
    return { ok: true, audioDropped: false, imageDropped: false };
  }
  // Não coube: foto e áudio em data: são os culpados prováveis —
  // base64 infla ~1,3x e todas as conversas ficam numa única chave
  // (limite ~5 MB). Antes, o erro era engolido em silêncio e na
  // tela parecia salvo, mas sumia ao fechar o app. Agora solta
  // primeiro a foto (maior), depois o áudio, mantendo legenda,
  // transcrição e resposta — e avisa quem chamou o que caiu.
  const hadDataAudio = sorted.some((chat) =>
    chat.messages.some((message) => message.audioUrl?.startsWith("data:")),
  );
  const hadImage = sorted.some((chat) =>
    chat.messages.some((message) => Boolean(message.imageUrl)),
  );
  const stripMedia = (dropAudio: boolean, dropImage: boolean) =>
    sorted.map((chat) => ({
      ...chat,
      messages: chat.messages.map((message) => {
        let clean = message;
        if (dropAudio && clean.audioUrl?.startsWith("data:")) {
          clean = { ...clean, audioUrl: undefined };
        }
        if (dropImage && clean.imageUrl) {
          clean = { ...clean, imageUrl: undefined, imageAttached: true };
        }
        return clean;
      }),
    }));
  if (hadImage && writeJsonArray(key, stripMedia(false, true))) {
    return { ok: true, audioDropped: false, imageDropped: true };
  }
  if (writeJsonArray(key, stripMedia(true, true))) {
    return { ok: true, audioDropped: hadDataAudio, imageDropped: hadImage };
  }
  return { ok: false, audioDropped: hadDataAudio, imageDropped: hadImage };
}

export function deleteBinoConversation(
  userId: string | null | undefined,
  conversationId: string,
): void {
  saveBinoConversations(
    userId,
    listBinoConversations(userId).filter((chat) => chat.id !== conversationId),
  );
  clearPendingBinoMessagesForChat(userId, conversationId);
}

export function renameBinoConversation(
  userId: string | null | undefined,
  conversationId: string,
  title: string,
): void {
  const clean = title.replace(/\s+/g, " ").trim().slice(0, 60);
  if (!clean) return;
  saveBinoConversations(
    userId,
    listBinoConversations(userId).map((chat) =>
      chat.id === conversationId
        ? { ...chat, title: clean, updatedAt: new Date().toISOString() }
        : chat,
    ),
  );
}

function normalizeForSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export function filterBinoConversations(
  conversations: BinoConversation[],
  query: string,
): BinoConversation[] {
  const words = normalizeForSearch(query.trim())
    .split(/\s+/)
    .filter((word) => word.length > 0);
  // Busca por palavra: cada palavra digitada precisa aparecer em algum
  // lugar da conversa (título ou mensagens). Uma frase inteira nunca
  // some com a lista toda só porque não existe igualzinha.
  if (words.length === 0) return conversations;
  return conversations.filter((chat) => {
    const haystack = normalizeForSearch(
      [chat.title, ...chat.messages.map((message) => message.text)].join("\n"),
    );
    return words.every((word) => haystack.includes(word));
  });
}

export function searchBinoConversations(
  userId: string | null | undefined,
  query: string,
): BinoConversation[] {
  return filterBinoConversations(listBinoConversations(userId), query);
}

// ---------------------------------------------------------------------------
// Sugestões iniciais — chips tocáveis junto com a saudação.
// ---------------------------------------------------------------------------
// São sorteadas, nunca fixas: a cada abertura e a cada pedido de mais,
// saem 3 novas de uma lista grande, sem repetir as 3 anteriores —
// parecem infinitas. Todas são perguntas reais sobre o app (frete, rota,
// contas, caminhão, como usar o app). O rótulo é o que aparece no chip;
// o prompt é a pergunta completa que vai para o Bino.

export interface BinoSuggestion {
  label: string;
  prompt: string;
}

export const BINO_SUGGESTIONS: BinoSuggestion[] = [
  { label: "Esse frete vale a pena?", prompt: "Esse frete vale a pena? Me ajuda a calcular o que sobra." },
  { label: "Onde lança o diesel?", prompt: "Onde eu lanço o diesel no app?" },
  { label: "Como uso o app?", prompt: "Opa, como q usa esse app?" },
  { label: "Quanto sobra do frete?", prompt: "Quanto sobra desse frete depois de diesel e pedágio?" },
  { label: "Revisão antes de sair", prompt: "O que olhar no caminhão antes de sair?" },
  { label: "Minhas contas", prompt: "Onde vejo minhas contas e gastos?" },
  { label: "Cadastrar viagem", prompt: "Como cadastro uma viagem nova?" },
  { label: "Viagens passadas", prompt: "Onde vejo minhas viagens passadas?" },
  { label: "Pedágio na rota", prompt: "Como vejo os pedágios da minha rota?" },
  { label: "Manutenção", prompt: "Quando faço a manutenção do caminhão?" },
  { label: "Frete de volta", prompt: "Como acho frete para voltar sem rodar vazio?" },
  { label: "Registrar abastecimento", prompt: "Onde registro o abastecimento?" },
  { label: "Comissão do frete", prompt: "Como funciona a comissão do frete?" },
  { label: "Documentos da viagem", prompt: "Onde guardo os documentos da viagem?" },
  { label: "Avisar no PX", prompt: "Como aviso de blitz ou problema na estrada?" },
  { label: "Gastos do mês", prompt: "Quanto gastei esse mês?" },
  { label: "Cadastrar caminhão", prompt: "Onde cadastro meu caminhão?" },
  { label: "Falar com o suporte", prompt: "Como falo com o suporte?" },
  { label: "Finalizar viagem", prompt: "Como finalizo uma viagem?" },
  { label: "Rota Osório–SP", prompt: "Qual a melhor rota de Osório para São Paulo?" },
  { label: "Análise de frete", prompt: "Onde analiso se um frete compensa?" },
];

/**
 * Sorteia `count` sugestões sem repetir nenhuma das anteriores.
 * Se a lista acabar, recomeça do zero — com 21 sugestões, um trio só
 * volta a se repetir depois de muitos sorteios.
 */
export function drawBinoSuggestions(
  previousLabels: string[] = [],
  count = 3,
): BinoSuggestion[] {
  const pool = BINO_SUGGESTIONS.filter(
    (suggestion) => !previousLabels.includes(suggestion.label),
  );
  const source = pool.length >= count ? pool : [...BINO_SUGGESTIONS];
  const picked: BinoSuggestion[] = [];
  const remaining = [...source];
  while (picked.length < count && remaining.length > 0) {
    const index = Math.floor(Math.random() * remaining.length);
    picked.push(remaining.splice(index, 1)[0]);
  }
  return picked;
}

/** Últimas mensagens da conversa, no formato que a função `bino` aceita. */
export function historyForBino(
  messages: BinoChatMessage[],
): Array<{ role: "user" | "bino"; text: string }> {
  return messages
    .filter(
      (message) =>
        !message.pending &&
        // Só os placeholders de áudio/foto saem; "[Áudio]"/"[Foto]"
        // digitados são pergunta. A legenda da foto vai como texto.
        !(
          message.role === "user" &&
          message.text === "[Foto]" &&
          (message.imageAttached || message.imageUrl)
        ) &&
        !(
          message.role === "user" &&
          message.text === "[Áudio]" &&
          // Áudio maior perde o audioUrl ao salvar, mas mantém a
          // duração: continua placeholder, não pergunta digitada.
          (message.audioUrl || message.audioDurationSeconds !== undefined)
        ),
    )
    .slice(-MAX_HISTORY_SENT)
    .map((message) => ({ role: message.role, text: message.text }));
}

export interface BinoAudioPayload {
  /** Áudio em base64, sem o prefixo data:. */
  data: string;
  mimeType: string;
}

export type BinoImageMimeType = "image/jpeg" | "image/png" | "image/webp";

export interface BinoImagePayload {
  /** Foto em base64, sem o prefixo data:. */
  data: string;
  mimeType: BinoImageMimeType;
}

const BINO_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

/**
 * Confere a foto antes de mandar/guardar: formato do contrato,
 * base64 de verdade e abaixo do teto. Foto torta não vai para a
 * função nem para a fila — quem chama avisa em pt-BR.
 */
export function isValidBinoImagePayload(
  image: BinoImagePayload | undefined | null,
): image is BinoImagePayload {
  return (
    Boolean(image) &&
    BINO_IMAGE_MIME_TYPES.has(image?.mimeType ?? "") &&
    typeof image?.data === "string" &&
    image.data.length > 0 &&
    // base64 de ~1,9 MB de foto fica abaixo disto com folga.
    image.data.length <= 2_700_000 &&
    /^[A-Za-z0-9+/=]+$/.test(image.data)
  );
}

/** Payload a partir da foto guardada na bolha (data:), para refazer. */
export function binoImagePayloadFromDataUrl(
  dataUrl: string | undefined,
): BinoImagePayload | undefined {
  if (!isValidBinoImageDataUrl(dataUrl)) return undefined;
  const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dataUrl);
  if (!match) return undefined;
  const payload: BinoImagePayload = {
    mimeType: match[1] as BinoImageMimeType,
    data: match[2],
  };
  return isValidBinoImagePayload(payload) ? payload : undefined;
}

export interface BinoPendingMessage {
  conversationId: string;
  text: string;
  /** Pergunta em áudio guardada sem sinal: o áudio vai junto na fila. */
  audio?: BinoAudioPayload;
  /** Pergunta com foto guardada sem sinal: a foto vai junto na fila. */
  image?: BinoImagePayload;
  /**
   * A pergunta levou foto de verdade (mesmo se os bytes se perderem
   * depois). É o marcador que separa foto sem bytes de "[Foto]"
   * digitado, igual ao áudio: sem marcador, é texto e vai como texto.
   */
  imageAttached?: boolean;
  /** Bolha dona desta pergunta: a transcrição entra só nela. */
  messageId?: string;
  /**
   * Identidade estável da entrada na fila. Itens legados sem
   * messageId ganham uma ao serem lidos (gravada de volta), para a
   * posição deles na ordem não se perder atrás de um retry novo.
   */
  queueId?: string;
  /**
   * Limite diário já atingido neste item: nunca drena sozinho na
   * reconexão/reabertura, só pelo botão "Tentar de novo" (que tira
   * o item da fila antes de enviar). Persistido porque o bloqueio
   * só em memória sumia ao fechar o app e a pergunta saía sozinha.
   */
  manualOnly?: boolean;
}

export function readPendingBinoMessagesForChat(
  userId: string | null | undefined,
  conversationId: string,
): string[] {
  return readJsonArray(scopedKey(PENDING_V2_PREFIX, userId))
    .filter(
      (item): item is BinoPendingMessage =>
        typeof item === "object" &&
        item !== null &&
        (item as BinoPendingMessage).conversationId === conversationId &&
        typeof (item as BinoPendingMessage).text === "string",
    )
    .map((item) => item.text);
}

export function queueBinoMessageForChat(
  userId: string | null | undefined,
  conversationId: string,
  text: string,
  audio?: BinoAudioPayload,
  messageId?: string,
  options?: {
    /**
     * Envio que estava em andamento e falhou por rede: ele volta
     * para a fila ANTES dos itens da mesma conversa guardados
     * durante a chamada (ids que não estavam na fila no início),
     * sem furar os itens mais antigos que já esperavam.
     */
    queuedBeforeMessageIds?: ReadonlySet<string>;
    /** Volta para a fila já marcada só-manual (limite diário). */
    manualOnly?: boolean;
    /** Identidade legada preservada ao repor a entrada. */
    queueId?: string;
    /** Foto comprimida que acompanha a legenda nesta entrada. */
    image?: BinoImagePayload;
    /** Foto real cujos bytes já não estão aqui: mantém o marcador. */
    imageAttached?: boolean;
  },
): boolean {
  const pending = readJsonArray(scopedKey(PENDING_V2_PREFIX, userId)).filter(
    (item): item is BinoPendingMessage =>
      typeof item === "object" && item !== null &&
      typeof (item as BinoPendingMessage).text === "string",
  );
  const entry: BinoPendingMessage = {
    conversationId,
    text,
    ...(audio ? { audio } : {}),
    ...(options?.image ? { image: options.image } : {}),
    // Marcador sempre que há foto (ou já havia): drenar sem bytes
    // avisa em vez de mandar "[Foto]"/legenda como pergunta digitada.
    ...(options?.image || options?.imageAttached
      ? { imageAttached: true }
      : {}),
    ...(messageId ? { messageId } : {}),
    ...(options?.queueId ? { queueId: options.queueId } : {}),
    ...(options?.manualOnly ? { manualOnly: true } : {}),
  };
  const beforeIds = options?.queuedBeforeMessageIds;
  const insertAt = beforeIds
    ? pending.findIndex((item) => {
        const identity = item.messageId ?? item.queueId;
        return (
          item.conversationId === conversationId &&
          identity !== undefined &&
          !beforeIds.has(identity)
        );
      })
    : -1;
  if (insertAt >= 0) {
    pending.splice(insertAt, 0, entry);
  } else {
    pending.push(entry);
  }
  // Devolve se guardou de verdade: áudio em base64 é grande e o
  // celular pode não ter espaço — quem chama avisa em vez de prometer
  // envio automático de uma pergunta que não foi guardada.
  return writeJsonArray(scopedKey(PENDING_V2_PREFIX, userId), pending);
}

/**
 * Tira da fila só o item que acabou de ser enviado, relendo a fila
 * atual: pergunta guardada enquanto o envio estava na rede não pode
 * ser apagada por uma foto antiga da fila.
 */
export function removePendingBinoMessage(
  userId: string | null | undefined,
  sent: BinoPendingMessage,
): boolean {
  const current = listPendingBinoMessages(userId);
  let index = current.findIndex((item) =>
    sent.messageId
      ? item.messageId === sent.messageId
      : sent.queueId
        ? item.queueId === sent.queueId
        : false,
  );
  if (index < 0 && !sent.messageId) {
    // Identidade não casou (fila mudou entre leituras): volta ao
    // casamento por conteúdo, senão o item já respondido fica na
    // fila e é reenviado na próxima reconexão.
    index = current.findIndex(
      (item) =>
        // Só entrada legada (sem messageId) casa por conteúdo:
        // pergunta nova repetida tem identidade própria e nunca é
        // apagada no lugar da antiga.
        !item.messageId &&
        item.conversationId === sent.conversationId &&
        item.text === sent.text &&
        item.audio?.data === sent.audio?.data &&
        item.image?.data === sent.image?.data,
    );
  }
  if (index >= 0) current.splice(index, 1);
  // Devolve se a remoção foi gravada: se a escrita falhar, quem drena
  // a fila precisa parar em vez de reler e reenviar o mesmo item.
  return writeJsonArray(scopedKey(PENDING_V2_PREFIX, userId), current);
}

/** Marca o item como só-manual (limite diário), gravado na fila. */
export function markPendingBinoMessageManualOnly(
  userId: string | null | undefined,
  target: BinoPendingMessage,
): boolean {
  const current = listPendingBinoMessages(userId);
  const index = current.findIndex((item) =>
    target.messageId
      ? item.messageId === target.messageId
      : target.queueId
        ? item.queueId === target.queueId
        : false,
  );
  if (index < 0) return false;
  current[index] = { ...current[index], manualOnly: true };
  return writeJsonArray(scopedKey(PENDING_V2_PREFIX, userId), current);
}

export function clearPendingBinoMessagesForChat(
  userId: string | null | undefined,
  conversationId: string,
): void {
  const remaining = readJsonArray(scopedKey(PENDING_V2_PREFIX, userId)).filter(
    (item) =>
      !(
        typeof item === "object" &&
        item !== null &&
        (item as BinoPendingMessage).conversationId === conversationId
      ),
  );
  writeJsonArray(scopedKey(PENDING_V2_PREFIX, userId), remaining);
}

export function countPendingBinoMessages(
  userId: string | null | undefined,
): number {
  return readJsonArray(scopedKey(PENDING_V2_PREFIX, userId)).length;
}

export function listPendingBinoMessages(
  userId: string | null | undefined,
): BinoPendingMessage[] {
  const pending = readJsonArray(scopedKey(PENDING_V2_PREFIX, userId)).filter(
    (item): item is BinoPendingMessage =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as BinoPendingMessage).conversationId === "string" &&
      typeof (item as BinoPendingMessage).text === "string",
  );
  // Fila legada sem messageId: cada entrada ganha identidade estável
  // gravada de volta, senão a posição dela some do snapshot de ordem
  // e um retry novo fura a pergunta antiga. Texto não serve de id:
  // a fila aceita perguntas iguais em posições diferentes.
  let changed = false;
  pending.forEach((item, index) => {
    if (!item.messageId && !item.queueId) {
      // Determinístico (posição + conteúdo): se gravar de volta
      // falhar por falta de espaço, a próxima leitura gera o mesmo
      // id e o snapshot de ordem continua casando. Posição separa
      // perguntas iguais em lugares diferentes da fila.
      const seed = `${item.conversationId}|${item.text}|${item.audio?.data ?? ""}|${item.image?.data.length ?? 0}:${item.image?.data.slice(0, 64) ?? ""}`;
      let hash = 0;
      for (let i = 0; i < seed.length; i += 1) {
        hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
      }
      item.queueId = `legado-${index}-${hash.toString(36)}`;
      changed = true;
    }
  });
  if (changed) {
    writeJsonArray(scopedKey(PENDING_V2_PREFIX, userId), pending);
  }
  return pending;
}

export function clearAllBinoConversations(
  userId: string | null | undefined,
): void {
  try {
    localStorage.removeItem(scopedKey(CONVERSATIONS_PREFIX, userId));
    localStorage.removeItem(scopedKey(PENDING_V2_PREFIX, userId));
    localStorage.removeItem(scopedKey(HISTORY_PREFIX, userId));
    localStorage.removeItem(scopedKey(PENDING_PREFIX, userId));
  } catch {
    // Armazenamento indisponível: nada a apagar.
  }
}

export class BinoChatError extends Error {
  readonly reasonCode?: string;

  constructor(message: string, reasonCode?: string) {
    super(message);
    this.name = "BinoChatError";
    this.reasonCode = reasonCode;
  }
}

/**
 * Traduz qualquer falha ao falar com o Bino para uma frase simples em
 * português. Nunca devolve erro técnico, código HTTP ou texto da API.
 */
export function mapBinoChatError(reasonCode?: string | null, message?: string): string {
  const haystack = `${reasonCode ?? ""} ${message ?? ""}`;

  if (/nao_autenticado|token_invalido|\b401\b/.test(haystack)) {
    return "Entre na sua conta pra falar comigo.";
  }
  if (/voz_limite/.test(haystack)) {
    return "Minha voz bateu no limite de uso agora. Lê aqui no texto — quando liberar, eu volto a falar.";
  }
  if (/limite_voz/.test(haystack)) {
    return "Já falei bastante hoje. Amanhã eu volto a falar.";
  }
  if (/limite_diario|\b429\b/.test(haystack)) {
    return "Você já falou bastante comigo hoje. Amanhã a gente continua.";
  }
  if (/audio_sem_fala/.test(haystack)) {
    return "Não ouvi fala nesse áudio. Grava de novo, falando perto do celular.";
  }
  if (/audio_muito_longo/.test(haystack)) {
    return "Esse áudio ficou longo demais. Grava um de até 1 minuto.";
  }
  if (/audio_invalido|audio_formato_nao_suportado|audio_so_no_chat/.test(haystack)) {
    return "Não consegui entender esse áudio. Tenta gravar de novo.";
  }
  if (/audio_configuracao/.test(haystack)) {
    return "Não consegui ouvir seu áudio por um problema meu aqui. Tenta digitar a pergunta.";
  }
  if (/voz_/.test(haystack)) {
    return "Minha voz falhou agora.";
  }
  if (/audio_indisponivel/.test(haystack)) {
    return "Não consegui ouvir seu áudio agora. Tenta de novo em alguns minutos.";
  }
  if (/imagem_.*(muito_grande|tamanho|limite|exced)/.test(haystack)) {
    return "Essa foto ficou grande demais pra mim. Manda uma menor ou tira outra.";
  }
  if (/imagem_formato_nao_suportado|imagem_tipo_nao_suportado/.test(haystack)) {
    return "Não consigo abrir foto nesse formato. Manda em JPG ou PNG, por favor.";
  }
  if (/imagem_so_no_chat/.test(haystack)) {
    return "Só consigo olhar foto aqui na nossa conversa. Manda ela por aqui.";
  }
  if (/imagem_configuracao/.test(haystack)) {
    return "Não consegui olhar sua foto por um problema meu aqui. Me conta por texto o que tem nela.";
  }
  if (/imagem_indisponivel/.test(haystack)) {
    return "Não consegui olhar sua foto agora. Tenta de novo em alguns minutos.";
  }
  if (/imagem_/.test(haystack)) {
    return "Não consegui olhar essa foto. Tenta mandar de novo, com ela bem nítida.";
  }
  if (/ia_nao_configurada|ia_indisponivel|\b503\b/.test(haystack)) {
    return "Tô indisponível no momento. Tenta de novo em alguns minutos.";
  }
  if (/Failed to fetch|NetworkError|Network request failed|sem sinal|offline/i.test(haystack)) {
    return BINO_PENDING_NOTICE;
  }
  return "Não consegui te responder agora. Tenta de novo em alguns minutos.";
}

interface BinoChatResponse {
  ok?: boolean;
  reply?: string;
  /** O que o Bino ouviu no áudio, já sem dado sensível. */
  transcript?: string;
  decision?: string;
  reason?: string;
  reasonCode?: string;
  /** Lançamento proposto junto da resposta; conferido antes de usar. */
  proposal?: unknown;
  /** Habilidade proposta junto da resposta; conferida antes de usar. */
  skillProposal?: unknown;
  /** Lote de lançamentos junto da resposta; conferido antes de usar. */
  batchProposal?: unknown;
  /** Resumo da viagem junto da resposta; conferido antes de usar. */
  summary?: unknown;
  /** Registro lançado ao confirmar; conferido antes de usar. */
  record?: unknown;
  /** Registros do lote confirmado, na ordem dos itens; conferidos antes de usar. */
  records?: unknown;
  /** Quantos registros o desfazer do lote removeu. */
  removed?: unknown;
  alreadySaved?: boolean;
  /** Comprovante da foto vinculado ao lançamento confirmado. */
  attachmentLinked?: unknown;
  /** Lançamento guardado que não deu para recuperar na abertura. */
  preservedLost?: unknown;
  /** Desfazer de registro que já não existia: já estava desfeito. */
  alreadyUndone?: boolean;
  needsReprocess?: unknown;
  tripId?: unknown;
  vehicleId?: unknown;
  tripIds?: unknown;
  vehicleIds?: unknown;
  voiceAudio?: unknown;
  voiceFallback?: boolean;
  voiceFallbackReasonCode?: unknown;
}

export interface BinoVoiceAudio {
  /** data:audio/wav;base64,… pronto pro player. */
  dataUrl: string;
  durationSeconds: number;
}

/** Confere a voz que veio da função antes de tocar: WAV em base64, tamanho são. */
export function parseBinoVoiceAudio(raw: unknown): BinoVoiceAudio | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const data = raw as Record<string, unknown>;
  if (data.mimeType !== "audio/wav") return undefined;
  if (typeof data.data !== "string" || data.data.length < 100) return undefined;
  // Teto são: ~70s de WAV em base64. O servidor corta o texto falado
  // em 600 caracteres (~40s), então voz legítima nunca bate aqui.
  if (data.data.length > 4_500_000 || !/^[A-Za-z0-9+/=]+$/.test(data.data)) {
    return undefined;
  }
  const duration = data.durationSeconds;
  return {
    dataUrl: `data:audio/wav;base64,${data.data}`,
    durationSeconds:
      typeof duration === "number" && Number.isFinite(duration) && duration > 0
        ? duration
        : 0,
  };
}

/**
 * Bip de rádio PX gerado via WebAudio, sem arquivo. Na minha voz de
 * verdade os beeps já vêm emendados no áudio pelo servidor; aqui é
 * só o sinal imediato de "tô na escuta" enquanto a voz carrega.
 * Falha em silêncio: bip é enfeite, nunca pode quebrar a fala.
 */
export const BINO_PX_BEEP_FREQUENCY_HZ = 1_200;
export const BINO_PX_BEEP_DURATION_SECONDS = 0.15;
const BINO_PX_BEEP_PAUSE_SECONDS = 0.09;
const BINO_PX_BEEP_VOLUME = 0.18;

let pxBeepContext: AudioContext | null = null;

function getPxBeepContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (pxBeepContext && pxBeepContext.state !== "closed") return pxBeepContext;
  const AudioCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtor) return null;
  try {
    pxBeepContext = new AudioCtor();
  } catch {
    return null;
  }
  return pxBeepContext;
}

/**
 * Acorda o WebAudio ainda no toque que começou a fala: contexto
 * criado só no fim da fala nasce suspenso no celular e o bip some.
 */
export function primeBinoPxBeep(): void {
  const context = getPxBeepContext();
  if (context?.state === "suspended") {
    void context.resume().catch(() => undefined);
  }
}

export function playBinoPxBeep(): boolean {
  const context = getPxBeepContext();
  if (!context) return false;
  try {
    if (context.state === "suspended") {
      void context.resume().catch(() => undefined);
    }
    const start = context.currentTime + BINO_PX_BEEP_PAUSE_SECONDS;
    const end = start + BINO_PX_BEEP_DURATION_SECONDS;
    const oscillator = context.createOscillator();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(BINO_PX_BEEP_FREQUENCY_HZ, start);
    const gain = context.createGain();
    // Envelope suave nas pontas pra não estalar, igual ao do servidor.
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(BINO_PX_BEEP_VOLUME, start + 0.012);
    gain.gain.setValueAtTime(BINO_PX_BEEP_VOLUME, end - 0.04);
    gain.gain.linearRampToValueAtTime(0, end);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(start);
    oscillator.stop(end + 0.02);
    return true;
  } catch {
    return false;
  }
}

async function readErrorReasonCode(error: unknown): Promise<string | undefined> {
  const context = (error as { context?: unknown } | null)?.context;
  if (context && typeof (context as Response).json === "function") {
    try {
      const parsed = (await (context as Response).json()) as {
        reasonCode?: unknown;
      };
      return typeof parsed.reasonCode === "string" ? parsed.reasonCode : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * Envia uma pergunta para o Bino (papel "chat") e devolve a resposta dele.
 * O `history` é o que o Bino lembra desta conversa: as últimas mensagens
 * vão junto, para ele não tratar cada pergunta como se fosse a primeira.
 * Quando a função devolve "reject" ou "hold" pelas regras, a resposta é o
 * motivo em português — não é erro. Erro de rede ou de servidor vira
 * BinoChatError com mensagem simples.
 */
function isNetworkFailure(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: unknown }).name;
  const message = error instanceof Error ? error.message : "";
  // O SDK do Supabase embrulha a queda de conexão em
  // FunctionsFetchError, cuja mensagem não casa com os padrões de
  // rede do mapBinoChatError — sem isto, cair a conexão no meio do
  // envio não enfileirava a pergunta para quando o sinal voltasse.
  return (
    name === "FunctionsFetchError" ||
    /Failed to fetch|NetworkError|Network request failed/i.test(message)
  );
}

async function invokeBino(
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<BinoChatResponse> {
  let data: BinoChatResponse | null = null;
  let error: unknown = null;

  try {
    const result = await supabase.functions.invoke("bino", { body, signal });
    data = result.data as BinoChatResponse | null;
    error = result.error;
  } catch (error_) {
    error = error_;
  }

  if (error) {
    if (signal?.aborted) {
      throw new BinoChatError(
        "Parei por aqui. Sua pergunta está guardada, é só tentar de novo quando quiser.",
        "cancelado",
      );
    }
    if (isNetworkFailure(error)) {
      throw new BinoChatError(BINO_PENDING_NOTICE);
    }
    const reasonCode = await readErrorReasonCode(error);
    throw new BinoChatError(
      mapBinoChatError(reasonCode, error instanceof Error ? error.message : undefined),
      reasonCode,
    );
  }

  if (data && data.ok === false) {
    throw new BinoChatError(
      mapBinoChatError(data.reasonCode, data.reason),
      data.reasonCode,
    );
  }

  if (!data) {
    throw new BinoChatError(mapBinoChatError());
  }
  return data;
}

export interface BinoChatResult {
  reply: string;
  /** Lançamento para o motorista confirmar, quando eu montei um. */
  proposal?: BinoProposal;
  /** Habilidade para o motorista confirmar, quando eu montei uma. */
  skillProposal?: BinoSkillProposal;
  /** Lote de lançamentos para o motorista confirmar, quando eu montei um. */
  batchProposal?: BinoBatchProposal;
  /** Resumo visual da viagem, quando eu montei um. */
  summary?: BinoTripSummary;
}

/** Cartões que podem vir junto da resposta, já conferidos um a um. */
interface BinoReplyCards {
  proposal?: BinoProposal;
  skillProposal?: BinoSkillProposal;
  batchProposal?: BinoBatchProposal;
  summary?: BinoTripSummary;
}

function parseBinoReplyCards(data: BinoChatResponse): BinoReplyCards {
  const proposal = parseBinoProposal(data.proposal);
  // Um cartão de ação por resposta: lançamento e habilidade nunca
  // disputam a mesma bolha.
  const skillProposal = proposal
    ? undefined
    : parseBinoSkillProposal(data.skillProposal);
  // Lote só sem lançamento único e sem habilidade: se o servidor
  // mandar mais de um cartão de ação, o lote é o que sai.
  const batchProposal =
    proposal || skillProposal
      ? undefined
      : parseBinoBatchProposal(data.batchProposal);
  const summary = parseBinoTripSummary(data.summary);
  return {
    ...(proposal ? { proposal } : {}),
    ...(skillProposal ? { skillProposal } : {}),
    ...(batchProposal ? { batchProposal } : {}),
    ...(summary ? { summary } : {}),
  };
}

/**
 * Texto da resposta, com frase que aponta para o cartão quando o
 * servidor mandou só o cartão. Sem texto e sem cartão, é erro —
 * bolha vazia não entra na conversa.
 */
function resolveBinoReplyText(
  data: BinoChatResponse,
  cards: BinoReplyCards,
): string {
  const reply = typeof data.reply === "string" ? data.reply.trim() : "";
  if (reply) return reply;
  if (cards.proposal) {
    return "Montei o lançamento para você. Confere aí embaixo e confirma se tiver certo.";
  }
  if (cards.skillProposal) {
    return "Montei a abertura da viagem para você. Confere aí embaixo e confirma se tiver certo.";
  }
  if (cards.batchProposal) {
    return "Montei os lançamentos para você. Confere aí embaixo e confirma se tiver certo.";
  }
  if (cards.summary) {
    return "Montei o resumo da viagem para você. Confere aí embaixo.";
  }
  throw new BinoChatError(mapBinoChatError());
}

/**
 * Igual ao `callBinoChat`, mas devolve também o lançamento proposto
 * junto da resposta (despesa, abastecimento ou frete), já conferido.
 * Proposta inválida é ignorada e a resposta segue normal. Quando a
 * regra segura o texto ("reject"/"hold"), nunca vem cartão junto.
 */
export async function callBinoChatWithProposal(
  text: string,
  history: Array<{ role: "user" | "bino"; text: string }> = [],
  signal?: AbortSignal,
): Promise<BinoChatResult> {
  const stationLocation = await captureStationLocationAtFlowStart(
    FUELING_CANDIDATE_PATTERN.test(text)
      ? "eligible_candidate"
      : "never",
    signal,
  );
  const data = await invokeBino(
    {
      role: "chat",
      text,
      history,
      ...(stationLocation ? { stationLocation } : {}),
    },
    signal,
  );

  if (data.decision === "reject" || data.decision === "hold") {
    return { reply: data.reason ?? "Não consegui responder isso agora." };
  }

  const cards = parseBinoReplyCards(data);
  return { reply: resolveBinoReplyText(data, cards), ...cards };
}

export async function callBinoChat(
  text: string,
  history: Array<{ role: "user" | "bino"; text: string }> = [],
  signal?: AbortSignal,
): Promise<string> {
  const { reply } = await callBinoChatWithProposal(text, history, signal);
  return reply;
}

export interface BinoAudioResult {
  reply: string;
  /** Minha voz falando a resposta, quando gerou. */
  voiceAudio?: BinoVoiceAudio;
  voiceFallback?: boolean;
  /** "voz_limite" quando a voz bateu no limite de uso do servidor. */
  voiceFallbackReasonCode?: string;
  /** O que o Bino ouviu, para mostrar na conversa. */
  transcript: string;
  /** Lançamento para o motorista confirmar, quando eu montei um. */
  proposal?: BinoProposal;
  /** Habilidade para o motorista confirmar, quando eu montei uma. */
  skillProposal?: BinoSkillProposal;
  /** Lote de lançamentos para o motorista confirmar, quando eu montei um. */
  batchProposal?: BinoBatchProposal;
  /** Resumo visual da viagem, quando eu montei um. */
  summary?: BinoTripSummary;
}

/**
 * Envia um áudio para o Bino (papel "chat"): a função transcreve,
 * trata a transcrição como a pergunta e devolve a resposta junto com
 * o que ouviu. Mesmo login, mesmo limite diário e mesma privacidade
 * de uma pergunta digitada. Erro vira BinoChatError em pt-BR simples.
 */
export async function callBinoAudio(
  audio: BinoAudioPayload,
  history: Array<{ role: "user" | "bino"; text: string }> = [],
): Promise<BinoAudioResult> {
  const stationLocation = await captureStationLocationAtFlowStart("opaque_media");
  const data = await invokeBino({
    role: "chat",
    audio,
    history,
    ...(stationLocation ? { stationLocation } : {}),
  });
  const transcript = typeof data.transcript === "string" ? data.transcript.trim() : "";

  const voiceAudio = parseBinoVoiceAudio(data.voiceAudio);
  // Voz veio mas não passou na conferência: aviso de fallback, nunca
  // silêncio sem explicação.
  const voice = voiceAudio
    ? { voiceAudio }
    : data.voiceFallback || data.voiceAudio
      ? {
          voiceFallback: true,
          // Só o limite viaja: é o motivo que muda o aviso na tela
          // (não culpar o sinal nem mandar tocar de novo à toa).
          ...(data.voiceFallbackReasonCode === "voz_limite"
            ? { voiceFallbackReasonCode: "voz_limite" }
            : {}),
        }
      : {};
  if (data.decision === "reject" || data.decision === "hold") {
    return {
      reply: data.reason ?? "Não consegui responder isso agora.",
      transcript,
      ...voice,
    };
  }

  const cards = parseBinoReplyCards(data);
  return {
    reply: resolveBinoReplyText(data, cards),
    transcript,
    ...cards,
    ...voice,
  };
}

// Cache da minha voz nesta sessão: frase repetida ("posi, lancei!")
// toca na hora, sem gastar sinal nem cota de novo. Teto pequeno pra
// não segurar memória do celular fraco.
const BINO_VOICE_CACHE_MAX = 12;
// Teto também em tamanho: WAV em base64 é pesado e o celular da
// estrada pode ser fraco — cache não pode virar dezenas de MB.
const BINO_VOICE_CACHE_MAX_CHARS = 8_000_000;
const binoVoiceCache = new Map<string, BinoVoiceAudio>();
let binoVoiceCacheChars = 0;

/**
 * Botão Ouvir: pede minha voz (Gemini) falando esta resposta.
 * Sinal fraco na estrada é o normal, então: cache de frase repetida
 * e uma segunda tentativa automática antes de desistir. Se mesmo
 * assim falhar, erro honesto — quem chama mostra o aviso e o texto
 * continua na tela. Voz genérica do celular nunca entra no meu
 * lugar: quebra a experiência e o Daniel proibiu (2026-12-16).
 */
export async function callBinoVoice(
  text: string,
  signal?: AbortSignal,
): Promise<BinoVoiceAudio> {
  const cached = binoVoiceCache.get(text);
  if (cached) return cached;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const data = await invokeBino({ action: "falar_resposta", text }, signal);
      const voiceAudio = parseBinoVoiceAudio(data.voiceAudio);
      if (!voiceAudio) {
        throw new BinoChatError("Minha voz falhou agora.", "voz_indisponivel");
      }
      while (
        binoVoiceCache.size > 0 &&
        (binoVoiceCache.size >= BINO_VOICE_CACHE_MAX ||
          binoVoiceCacheChars + voiceAudio.dataUrl.length >
            BINO_VOICE_CACHE_MAX_CHARS)
      ) {
        const oldest = binoVoiceCache.keys().next().value;
        if (oldest === undefined) break;
        binoVoiceCacheChars -=
          binoVoiceCache.get(oldest)?.dataUrl.length ?? 0;
        binoVoiceCache.delete(oldest);
      }
      if (voiceAudio.dataUrl.length <= BINO_VOICE_CACHE_MAX_CHARS) {
        binoVoiceCache.set(text, voiceAudio);
        binoVoiceCacheChars += voiceAudio.dataUrl.length;
      }
      return voiceAudio;
    } catch (error) {
      lastError = error;
      if (signal?.aborted) throw error;
      // Limite/configuração não melhora tentando de novo: aviso
      // honesto na hora, sem requisição extra nem espera à toa.
      if (
        error instanceof BinoChatError &&
        error.reasonCode !== undefined &&
        ["limite_diario", "limite_voz", "voz_limite", "voz_configuracao"].includes(
          error.reasonCode,
        )
      ) {
        throw error;
      }
      // Respiro curto entre tentativas: sinal fraco oscila.
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 800));
        if (signal?.aborted) throw error;
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new BinoChatError("Minha voz falhou agora.", "voz_indisponivel");
}

/**
 * Envia uma foto para o Bino (papel "chat"), com legenda opcional:
 * a função manda a foto para o Google analisar e devolve a resposta
 * no mesmo formato de uma pergunta digitada (inclusive cartão de
 * lançamento, quando eu montar um a partir da foto — ex.: nota de
 * diesel). Mesmo login, mesmo limite diário. Erro vira
 * BinoChatError em pt-BR simples (códigos imagem_* traduzidos).
 */
export async function callBinoImage(
  image: BinoImagePayload,
  caption: string | undefined,
  history: Array<{ role: "user" | "bino"; text: string }> = [],
  signal?: AbortSignal,
): Promise<BinoChatResult> {
  if (!isValidBinoImagePayload(image)) {
    throw new BinoChatError(
      "Não consegui olhar essa foto. Tenta mandar de novo, com ela bem nítida.",
      "imagem_invalida",
    );
  }
  const cleanCaption = caption?.trim();
  const stationLocation = await captureStationLocationAtFlowStart(
    cleanCaption && FUELING_CANDIDATE_PATTERN.test(cleanCaption)
      ? "eligible_candidate"
      : "opaque_media",
    signal,
  );
  const data = await invokeBino(
    {
      role: "chat",
      ...(cleanCaption ? { message: cleanCaption } : {}),
      image,
      history,
      ...(stationLocation ? { stationLocation } : {}),
    },
    signal,
  );

  if (data.decision === "reject" || data.decision === "hold") {
    return { reply: data.reason ?? "Não consegui responder isso agora." };
  }

  const cards = parseBinoReplyCards(data);
  return { reply: resolveBinoReplyText(data, cards), ...cards };
}

// ---------------------------------------------------------------------------
// Compressão da foto neste celular, antes de enviar/guardar.
// ---------------------------------------------------------------------------
// Foto de câmera de Android vem com vários MB: mandar assim gasta
// o sinal da estrada, estoura a quota do histórico e não melhora a
// leitura. Reduz o lado maior para ~1280px e salva em JPEG ~0,8,
// descendo qualidade/tamanho até ficar abaixo de 2 MB.

export const BINO_IMAGE_MAX_DIMENSION = 1280;
export const BINO_IMAGE_MAX_BYTES = 1_900_000;
export const BINO_IMAGE_JPEG_QUALITY = 0.8;
// Original absurdo nem tenta decodificar: travaria o celular fraco.
const BINO_IMAGE_MAX_SOURCE_BYTES = 30_000_000;

export function scaledImageDimensions(
  width: number,
  height: number,
  maxDimension: number = BINO_IMAGE_MAX_DIMENSION,
): { width: number; height: number } {
  const safeWidth = Math.max(1, Math.round(width) || 1);
  const safeHeight = Math.max(1, Math.round(height) || 1);
  const longest = Math.max(safeWidth, safeHeight);
  if (longest <= maxDimension) return { width: safeWidth, height: safeHeight };
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(safeWidth * scale)),
    height: Math.max(1, Math.round(safeHeight * scale)),
  };
}

export interface BinoCompressedImage {
  payload: BinoImagePayload;
  /** A mesma foto em data:, para prévia e para guardar na bolha. */
  dataUrl: string;
  width: number;
  height: number;
  bytes: number;
}

async function decodeBinoImage(
  file: Blob,
): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  // createImageBitmap com orientação do EXIF: foto tirada deitada
  // não chega virada. Navegador sem a opção cai no bitmap simples
  // e, sem bitmap, no <img> clássico.
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: "from-image",
      } as ImageBitmapOptions);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      try {
        const bitmap = await createImageBitmap(file);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          close: () => bitmap.close(),
        };
      } catch {
        // Cai para o <img> abaixo (ex.: HEIC que só ele abre).
      }
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("decode"));
      img.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (error_) {
    URL.revokeObjectURL(url);
    throw error_;
  }
}

function canvasToJpegBlob(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("read"));
    reader.onerror = () => reject(new Error("read"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Comprime a foto escolhida/tirada neste celular. Erro vira
 * BinoChatError em pt-BR (nunca texto técnico): formato que o
 * celular não abre, foto grande demais ou leitura que falhou.
 */
export async function compressBinoImage(
  file: Blob,
): Promise<BinoCompressedImage> {
  if (file.type && !file.type.startsWith("image/")) {
    throw new BinoChatError(
      "Isso não parece uma foto. Escolhe uma foto da galeria ou tira uma agora.",
      "imagem_formato_nao_suportado",
    );
  }
  if (file.size > BINO_IMAGE_MAX_SOURCE_BYTES) {
    throw new BinoChatError(
      "Essa foto ficou grande demais pra mim. Manda uma menor ou tira outra.",
      "imagem_muito_grande",
    );
  }
  let decoded: Awaited<ReturnType<typeof decodeBinoImage>>;
  try {
    decoded = await decodeBinoImage(file);
  } catch {
    throw new BinoChatError(
      "Não consegui abrir essa foto neste celular. Tenta uma em JPG ou PNG.",
      "imagem_formato_nao_suportado",
    );
  }
  try {
    if (!decoded.width || !decoded.height) {
      throw new BinoChatError(
        "Não consegui abrir essa foto neste celular. Tenta uma em JPG ou PNG.",
        "imagem_invalida",
      );
    }
    let { width, height } = scaledImageDimensions(decoded.width, decoded.height);
    const qualities = [BINO_IMAGE_JPEG_QUALITY, 0.72, 0.64, 0.56, 0.48];
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) break;
      // Fundo branco: foto com transparência não vira preto no JPEG.
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(decoded.source, 0, 0, width, height);
      const quality = qualities[Math.min(attempt, qualities.length - 1)];
      const blob = await canvasToJpegBlob(canvas, quality);
      if (blob && blob.size <= BINO_IMAGE_MAX_BYTES) {
        const dataUrl = await blobToDataUrl(blob);
        const payload: BinoImagePayload = {
          data: dataUrl.slice(dataUrl.indexOf(",") + 1),
          mimeType: "image/jpeg",
        };
        if (!isValidBinoImagePayload(payload)) break;
        return { payload, dataUrl, width, height, bytes: blob.size };
      }
      // Ainda grande: esgotou a qualidade, encolhe e tenta de novo.
      if (attempt >= qualities.length - 1) {
        if (Math.max(width, height) <= 320) break;
        width = Math.max(1, Math.round(width * 0.75));
        height = Math.max(1, Math.round(height * 0.75));
      }
    }
    throw new BinoChatError(
      "Essa foto ficou grande demais pra mim. Manda uma menor ou tira outra.",
      "imagem_muito_grande",
    );
  } finally {
    decoded.close();
  }
}

// ---------------------------------------------------------------------------
// Confirmar / desfazer o lançamento do cartão.
// ---------------------------------------------------------------------------
// Lançamento NÃO entra em fila offline: sem sinal, o cartão mostra o
// erro e espera o motorista tocar de novo. Dinheiro não se lança
// sozinho depois, sem ele ver.

// Só vale ANTES do envio (celular já sem sinal, nada foi mandado):
// aí sim dá para afirmar que não lançou. Falha depois de enviar é
// resultado desconhecido (BINO_PROPOSAL_UNKNOWN_NOTICE).
export const BINO_PROPOSAL_OFFLINE_NOTICE =
  "Sem sinal agora, então não lancei nada. Confirma de novo quando o sinal voltar.";

/** Idem para a habilidade, antes do envio: nada foi mandado. */
export const BINO_SKILL_OFFLINE_NOTICE =
  "Sem sinal agora, então não abri nada. Confirma de novo quando o sinal voltar.";

/** Idem para fechar viagem, antes do envio: nada foi mandado. */
export const BINO_CLOSE_SKILL_OFFLINE_NOTICE =
  "Sem sinal agora, então não fechei nada. Confirma de novo quando o sinal voltar.";

/** Idem para o lote, antes do envio: nada foi mandado. */
export const BINO_BATCH_OFFLINE_NOTICE =
  "Sem sinal agora, então não lancei nada. Confirma de novo quando o sinal voltar.";

/**
 * Recusas definitivas do servidor: repetir o mesmo lançamento
 * recusaria de novo, então o cartão mostra o motivo em frase
 * própria e não oferece "Tentar de novo".
 */
export const BINO_PROPOSAL_DEFINITIVE_ERRORS: Readonly<Record<string, string>> = {
  viagem_encerrada:
    "Essa viagem já foi encerrada, então não lancei nada nela. Abre uma viagem nova e me pede de novo.",
  viagem_nao_encontrada:
    "Não achei essa viagem na sua conta, então não lancei nada. Abre a viagem e me pede de novo.",
  valor_invalido:
    "Esse valor não serve pra lançar, então não lancei nada. Me fala o valor certinho de novo.",
  categoria_invalida:
    "Essa categoria não existe no app, então não lancei nada. Me pede de novo falando o tipo do gasto.",
  conflito_lancamento:
    "Esse lançamento entrou em conflito, então não lancei nada. Me pede de novo pra eu montar outro cartão.",
  conflito_lote:
    "Esses lançamentos entraram em conflito, então não lancei nada. Me pede de novo pra eu montar outro cartão.",
  cartao_antigo:
    "Esse cartão já saiu de cena, então não fiz nada por ele. Me pede de novo que eu monto um cartão atual.",
  lote_invalido:
    "Esses lançamentos vieram tortos, então não lancei nada. Me pede de novo pra eu montar outro cartão.",
  // Desfazer a abertura de viagem que já tem lançamento: a viagem
  // fica aberta e repetir o desfazer recusa de novo enquanto os
  // lançamentos estiverem lá.
  viagem_com_lancamentos:
    "Essa viagem já tem lançamento, então não desfiz a abertura dela. Se quiser fechar, encerra ela na tela da viagem.",
  // Abrir viagem (habilidade): o servidor confere a repetição
  // idempotente antes dessas recusas, então nenhuma delas é a
  // viagem que este cartão abriu — não abri nada e repetir o
  // mesmo cartão recusaria de novo.
  veiculo_com_viagem_aberta:
    "Esse caminhão já tá com uma viagem aberta, então não abri outra nele. Encerra aquela primeiro e me pede de novo.",
  veiculo_nao_encontrado:
    "Não achei esse caminhão na sua conta, então não abri nada. Confere em Veículos e me pede de novo.",
  conflito_habilidade:
    "Esse pedido entrou em conflito com outra abertura, então não abri nada. Me pede de novo pra eu montar outro cartão.",
  habilidade_invalida:
    "Esse pedido de abertura veio torto, então não abri nada. Me pede de novo pra eu montar outro cartão.",
  // Fechar viagem: recusas definitivas do servidor, sem fechar
  // nada. Repetir o mesmo cartão recusaria de novo; o caminho é
  // pedir cartão novo com o estado atual da viagem.
  planejados_mudaram:
    "Os fretes planejados mudaram desde que montei esse cartão, então não fechei nada. Me pede pra fechar de novo que eu monto outro cartão com a lista atual.",
  km_chegada_menor:
    "Esse km de chegada é menor que o maior km já registrado na viagem, então não fechei nada. Confere o painel e me fala o km certo.",
  viagem_sem_frete:
    "Essa viagem ainda não tem frete lançado, então não fechei nada. Lança o frete primeiro e depois me pede pra fechar.",
  frete_ativo_conflito:
    "Essa viagem está com mais de um frete em andamento, então não fechei nada. Confere os fretes na tela da viagem e me pede de novo.",
  fechamento_desfeito:
    "Esse fechamento já foi desfeito, então não fechei de novo por esse cartão. Me pede pra fechar que eu monto outro cartão.",
  viagem_mudou:
    "A viagem mudou desde que montei esse cartão, então não fechei nada. Me pede pra fechar de novo que eu monto outro cartão com o estado atual.",
  fechamento_sem_snapshot:
    "Não achei o registro desse fechamento pra desfazer. Confere a viagem na tela de viagens, por favor.",
  desfazer_fechamento_conflito:
    "A viagem mudou depois do fechamento, então não desfiz nada pra não bagunçar os números. Confere ela na tela de viagens, por favor.",
  // Comprovante indisponível: o lançamento não entra sem a foto em
  // silêncio. Falha ao vincular depois de lançar não é definitiva
  // (tentar de novo vincula sem lançar em dobro).
  comprovante_indisponivel:
    "Não consegui recuperar a foto guardada desse comprovante, então não lancei nada sem ela. Me manda a foto de novo que eu monto outro cartão.",
  // Compartilhado com o lançamento: a frase muda por tipo em
  // mapBinoProposalError; esta é a da abertura de viagem.
  dados_invalidos:
    "Não consegui abrir essa viagem com esses dados, então não abri nada. Confere o caminhão e me pede de novo.",
};

/**
 * Falha depois do envio sem recusa definitiva do servidor: o
 * lançamento pode ter entrado e a resposta se perdido. O cartão
 * fica sem Cancelar e só oferece tentar de novo. Recusa definitiva
 * e falta de login são respostas do servidor — nada foi lançado.
 */
export function isUncertainBinoProposalError(error_: unknown): boolean {
  if (isDefinitiveBinoProposalError(error_)) return false;
  if (
    error_ instanceof BinoChatError &&
    (error_.reasonCode === "nao_autenticado" ||
      error_.reasonCode === "token_invalido" ||
      // Proposta torta nem chegou a ser enviada.
      error_.reasonCode === "proposta_invalida")
  ) {
    return false;
  }
  return true;
}

export function isDefinitiveBinoProposalError(error_: unknown): boolean {
  return (
    error_ instanceof BinoChatError &&
    error_.reasonCode !== undefined &&
    error_.reasonCode in BINO_PROPOSAL_DEFINITIVE_ERRORS
  );
}

function mapBinoProposalError(
  error_: unknown,
  action: "confirmar" | "desfazer",
  kind: "lancamento" | "viagem" | "fechar_viagem" | "lote" = "lancamento",
): BinoChatError {
  const unknownNotice =
    kind === "fechar_viagem"
      ? BINO_CLOSE_SKILL_UNKNOWN_NOTICE
      : kind === "viagem"
      ? BINO_SKILL_UNKNOWN_NOTICE
      : kind === "lote"
        ? BINO_BATCH_UNKNOWN_NOTICE
        : BINO_PROPOSAL_UNKNOWN_NOTICE;
  const unknownUndoNotice =
    kind === "fechar_viagem"
      ? "Sem sinal agora e não sei se desfiz o fechamento. Tenta de novo quando o sinal voltar — desfazer de novo não quebra nada."
      : kind === "viagem"
      ? "Sem sinal agora e não sei se desfiz a abertura. Tenta de novo quando o sinal voltar — desfazer de novo não quebra nada."
      : kind === "lote"
        ? "Sem sinal agora e não sei se desfiz esses lançamentos. Tenta de novo quando o sinal voltar — desfazer de novo não quebra nada."
        : "Sem sinal agora e não sei se desfiz. Tenta de novo quando o sinal voltar — desfazer de novo não quebra nada.";
  if (error_ instanceof BinoChatError) {
    // Queda de rede no meio da chamada: o invoke traduz para o aviso
    // da fila de perguntas, que aqui seria mentira (nada foi
    // guardado). A idempotencyKey torna o novo toque seguro.
    if (error_.message === BINO_PENDING_NOTICE) {
      // A chamada já tinha sido enviada: o resultado é desconhecido,
      // pode ter gravado/desfeito. Não afirmar o contrário.
      return new BinoChatError(
        action === "confirmar" ? unknownNotice : unknownUndoNotice,
      );
    }
    if (
      error_.reasonCode !== undefined &&
      error_.reasonCode in BINO_PROPOSAL_DEFINITIVE_ERRORS
    ) {
      // dados_invalidos serve pros dois cartões: no lançamento a
      // frase não pode falar de abrir viagem.
      const message =
        error_.reasonCode === "conflito_lancamento" && kind === "lote"
          ? BINO_PROPOSAL_DEFINITIVE_ERRORS.conflito_lote
          : error_.reasonCode === "dados_invalidos" && kind === "lancamento"
          ? "Não consegui salvar esse lançamento com esses dados, então não lancei nada. Confere os dados e me pede de novo."
          : error_.reasonCode === "dados_invalidos" && kind === "lote"
            ? "Não consegui salvar esses lançamentos com esses dados, então não lancei nada. Confere os dados e me pede de novo."
            : error_.reasonCode === "dados_invalidos" && kind === "fechar_viagem"
            ? "Não consegui fechar essa viagem com esses dados, então não fechei nada. Me pede de novo pra eu montar outro cartão."
            : error_.reasonCode === "habilidade_invalida" && kind === "fechar_viagem"
            ? "Esse pedido de fechamento veio torto, então não fechei nada. Me pede de novo pra eu montar outro cartão."
            : error_.reasonCode === "conflito_habilidade" && kind === "fechar_viagem"
            ? "Esse pedido entrou em conflito com outro fechamento, então não fechei nada. Me pede de novo pra eu montar outro cartão."
            : error_.reasonCode === "veiculo_com_viagem_aberta" && kind === "fechar_viagem"
            ? "Esse caminhão já está com outra viagem aberta, então não desfiz o fechamento. Encerra aquela primeiro e tenta de novo."
            : BINO_PROPOSAL_DEFINITIVE_ERRORS[error_.reasonCode];
      return new BinoChatError(message, error_.reasonCode);
    }
    if (
      error_.reasonCode === "nao_autenticado" ||
      error_.reasonCode === "token_invalido"
    ) {
      return new BinoChatError(
        kind === "viagem" || kind === "fechar_viagem"
          ? "Entre na sua conta pra eu mexer nas suas viagens."
          : "Entre na sua conta pra eu mexer nos seus lançamentos.",
        error_.reasonCode,
      );
    }
  }
  return new BinoChatError(
    action === "confirmar"
      ? unknownNotice
      : kind === "fechar_viagem"
        ? "Não sei se desfiz o fechamento agora. Tenta de novo em alguns minutos — desfazer de novo não quebra nada."
        : kind === "viagem"
        ? "Não sei se desfiz a abertura agora. Tenta de novo em alguns minutos — desfazer de novo não quebra nada."
        : kind === "lote"
          ? "Não sei se desfiz esses lançamentos agora. Tenta de novo em alguns minutos — desfazer de novo não quebra nada."
          : "Não sei se desfiz agora. Tenta de novo em alguns minutos — desfazer de novo não quebra nada.",
    error_ instanceof BinoChatError ? error_.reasonCode : undefined,
  );
}

export interface BinoConfirmResult {
  record: BinoSavedRecord;
  /** Já tinha sido lançado antes (mesma idempotencyKey). */
  alreadySaved: boolean;
  /**
   * Comprovante da foto: true vinculado ao lançamento, false quando
   * o lançamento entrou mas a foto guardada não vinculou. Ausente
   * quando o cartão não tinha foto.
   */
  attachmentLinked?: boolean;
}

export interface BinoSkillConfirmResult extends BinoConfirmResult {
  /**
   * Lançamento que estava guardado esperando a viagem abrir: volta
   * como cartão novo, já na viagem nova, para o segundo toque.
   * Nada dele entrou ainda.
   */
  proposal?: BinoProposal;
  batchProposal?: BinoBatchProposal;
  /** Havia lançamento guardado, mas não deu para recuperar. */
  preservedLost?: boolean;
}

/**
 * Confirma o lançamento do cartão. Só é chamado pelo toque do
 * motorista em "Confirmar" — nunca sozinho. Confirmar de novo a
 * mesma proposta não lança em dobro: o servidor reconhece a
 * idempotencyKey e devolve o registro que já existe.
 */

export async function confirmBinoProposal(
  proposal: BinoProposal,
): Promise<BinoConfirmResult> {
  const clean = parseBinoProposal(proposal);
  if (!clean) {
    throw new BinoChatError(
      "Esse lançamento veio torto e eu não lancei nada. Me pede de novo, por favor.",
      "proposta_invalida",
    );
  }
  let data: BinoChatResponse;
  try {
    // Sem captura aqui: o GPS válido já veio congelado na
    // proposta desde o início do fluxo.
    data = await invokeBino({
      action: "confirmar_lancamento",
      proposal: clean,
    });
  } catch (error_) {
    throw mapBinoProposalError(error_, "confirmar");
  }
  const record = parseBinoSavedRecord(data.record);
  if (data.ok !== true || !record) {
    throw new BinoChatError(BINO_PROPOSAL_UNKNOWN_NOTICE);
  }
  return {
    record,
    alreadySaved: data.alreadySaved === true,
    ...(typeof data.attachmentLinked === "boolean"
      ? { attachmentLinked: data.attachmentLinked }
      : {}),
  };
}

/** Registra o cancelamento do cartão na conversa canônica. */
export async function cancelBinoProposal(
  idempotencyKey: string,
  version = 1,
): Promise<void> {
  await invokeBino({ action: "cancelar_proposta", idempotencyKey, version });
}

/** Desfaz um lançamento já confirmado, pelo registro guardado. */
export async function undoBinoRecord(record: BinoSavedRecord): Promise<void> {
  const clean = parseBinoSavedRecord(record);
  if (!clean) {
    throw new BinoChatError(
      "Não achei esse lançamento pra desfazer. Confere ele na viagem, por favor.",
    );
  }
  let data: BinoChatResponse;
  try {
    data = await invokeBino({ action: "desfazer_lancamento", record: clean });
  } catch (error_) {
    // Idempotente também no cliente: registro que já não existe
    // (apagado na viagem) já está desfeito, não é erro preso.
    if (
      error_ instanceof BinoChatError &&
      error_.reasonCode === "registro_nao_encontrado"
    ) {
      return;
    }
    throw mapBinoProposalError(error_, "desfazer");
  }
  if (data.ok !== true) {
    throw new BinoChatError(
      "Não sei se desfiz agora. Tenta de novo em alguns minutos — desfazer de novo não quebra nada.",
    );
  }
}

export interface BinoBatchConfirmResult {
  /** Registros lançados, na mesma ordem dos itens do lote. */
  records: BinoSavedRecord[];
  /** Já tinha sido lançado antes (mesma idempotencyKey do lote). */
  alreadySaved: boolean;
}

/**
 * Confirma o lote inteiro do cartão. Só é chamado pelo toque do
 * motorista em "Confirmar" — nunca sozinho, e nunca item a item:
 * ou entra o lote todo, ou não entra nada. Confirmar de novo o
 * mesmo lote não lança em dobro: o servidor reconhece a
 * idempotencyKey do lote e devolve os registros que já existem.
 * Resposta com quantidade de registros diferente da dos itens
 * não prova o que entrou, então vira resultado desconhecido.
 */
export async function confirmBinoBatch(
  batchProposal: BinoBatchProposal,
): Promise<BinoBatchConfirmResult> {
  const clean = parseBinoBatchProposal(batchProposal);
  if (!clean) {
    throw new BinoChatError(
      "Esses lançamentos vieram tortos e eu não lancei nada. Me pede de novo, por favor.",
      "proposta_invalida",
    );
  }
  let data: BinoChatResponse;
  try {
    data = await invokeBino({
      action: "confirmar_lote",
      batchProposal: clean,
    });
  } catch (error_) {
    throw mapBinoProposalError(error_, "confirmar", "lote");
  }
  const records = parseBinoSavedRecords(data.records, clean.items.length);
  if (data.ok !== true || !records) {
    throw new BinoChatError(BINO_BATCH_UNKNOWN_NOTICE);
  }
  return { records, alreadySaved: data.alreadySaved === true };
}

export interface BinoBatchUndoResult {
  removed: number;
  /** Já estava desfeito (desfazer repetido não quebra nada). */
  alreadyUndone: boolean;
  needsReprocess: boolean;
  tripId?: string;
  vehicleId?: string;
  tripIds?: string[];
  vehicleIds?: string[];
}

/**
 * Desfaz o lote inteiro pelos registros guardados, na ordem em
 * que entraram. Repetir o desfazer é seguro: registro que já não
 * existe já está desfeito, não é erro preso.
 */
export async function undoBinoBatch(
  records: BinoSavedRecord[],
): Promise<BinoBatchUndoResult> {
  const clean =
    Array.isArray(records) &&
    records.length >= BINO_BATCH_MIN_ITEMS &&
    records.length <= BINO_BATCH_MAX_ITEMS
      ? parseBinoSavedRecords(records, records.length)
      : undefined;
  if (!clean) {
    throw new BinoChatError(
      "Não achei esses lançamentos pra desfazer. Confere eles na viagem, por favor.",
    );
  }
  let data: BinoChatResponse;
  try {
    data = await invokeBino({ action: "desfazer_lote", records: clean });
  } catch (error_) {
    if (
      error_ instanceof BinoChatError &&
      error_.reasonCode === "registro_nao_encontrado"
    ) {
      return { removed: 0, alreadyUndone: true, needsReprocess: false };
    }
    throw mapBinoProposalError(error_, "desfazer", "lote");
  }
  const removed = data.removed;
  if (
    data.ok !== true ||
    typeof removed !== "number" ||
    !Number.isInteger(removed) ||
    removed < 0 ||
    removed > clean.length
  ) {
    throw new BinoChatError(
      "Não sei se desfiz esses lançamentos agora. Tenta de novo em alguns minutos — desfazer de novo não quebra nada.",
    );
  }
  const uuid = (value: unknown) =>
    typeof value === "string" && BINO_PROPOSAL_UUID_PATTERN.test(value)
      ? value.toLowerCase()
      : undefined;
  const uuidList = (value: unknown) =>
    Array.isArray(value)
      ? value.flatMap((entry) => {
        const parsed = uuid(entry);
        return parsed ? [parsed] : [];
      })
      : [];
  return {
    removed,
    alreadyUndone: data.alreadyUndone === true,
    needsReprocess: data.needsReprocess === true,
    ...(uuid(data.tripId) ? { tripId: uuid(data.tripId) } : {}),
    ...(uuid(data.vehicleId) ? { vehicleId: uuid(data.vehicleId) } : {}),
    ...(uuidList(data.tripIds).length > 1
      ? { tripIds: uuidList(data.tripIds) }
      : {}),
    ...(uuidList(data.vehicleIds).length > 1
      ? { vehicleIds: uuidList(data.vehicleIds) }
      : {}),
  };
}

/**
 * Confirma a habilidade do cartão (abrir viagem). Só é chamada
 * pelo toque do motorista em "Confirmar" — nunca sozinha.
 * Confirmar de novo a mesma habilidade não abre em dobro: o
 * servidor reconhece a idempotencyKey e devolve a viagem que já
 * existe.
 */
export async function confirmBinoSkill(
  skillProposal: BinoSkillProposal,
): Promise<BinoSkillConfirmResult> {
  const clean = parseBinoSkillProposal(skillProposal);
  if (!clean) {
    throw new BinoChatError(
      skillProposal?.name === "fechar_viagem"
        ? "Esse fechamento de viagem veio torto e eu não fechei nada. Me pede de novo, por favor."
        : "Essa abertura de viagem veio torta e eu não abri nada. Me pede de novo, por favor.",
      "proposta_invalida",
    );
  }
  const kind = clean.name === "fechar_viagem" ? "fechar_viagem" : "viagem";
  let data: BinoChatResponse;
  try {
    data = await invokeBino({
      action: "confirmar_habilidade",
      skillProposal: clean,
    });
  } catch (error_) {
    throw mapBinoProposalError(error_, "confirmar", kind);
  }
  const record = parseBinoSavedRecord(data.record);
  if (data.ok !== true || !record || record.table !== "trips") {
    throw new BinoChatError(
      clean.name === "fechar_viagem"
        ? BINO_CLOSE_SKILL_UNKNOWN_NOTICE
        : BINO_SKILL_UNKNOWN_NOTICE,
    );
  }
  const proposal = parseBinoProposal(data.proposal);
  const batchProposal = proposal
    ? undefined
    : parseBinoBatchProposal(data.batchProposal);
  return {
    record,
    alreadySaved: data.alreadySaved === true,
    ...(proposal ? { proposal } : {}),
    ...(batchProposal ? { batchProposal } : {}),
    ...(data.preservedLost === true ? { preservedLost: true } : {}),
  };
}

/**
 * Desfaz a abertura da viagem, pelo registro guardado. Viagem que
 * já tem lançamento recusa de forma definitiva
 * (`viagem_com_lancamentos`): a viagem fica aberta e o cartão
 * mostra o motivo em frase simples.
 */
export async function undoBinoSkill(
  record: BinoSavedRecord,
  skillName: BinoSkillProposal["name"] = "abrir_viagem",
): Promise<void> {
  const clean = parseBinoSavedRecord(record);
  const closing = skillName === "fechar_viagem";
  if (!clean || clean.table !== "trips") {
    throw new BinoChatError(
      closing
        ? "Não achei esse fechamento pra desfazer. Confere a viagem na tela de viagens, por favor."
        : "Não achei essa viagem pra desfazer a abertura. Confere ela na tela de viagens, por favor.",
    );
  }
  let data: BinoChatResponse;
  try {
    data = await invokeBino({
      action: "desfazer_habilidade",
      record: clean,
      skill: skillName,
    });
  } catch (error_) {
    // Idempotente também no cliente: viagem que já não existe já
    // está desfeita, não é erro preso. No fechamento, snapshot
    // ausente é recusa definitiva com frase própria.
    if (
      !closing &&
      error_ instanceof BinoChatError &&
      error_.reasonCode === "registro_nao_encontrado"
    ) {
      return;
    }
    throw mapBinoProposalError(
      error_,
      "desfazer",
      closing ? "fechar_viagem" : "viagem",
    );
  }
  if (data.ok !== true) {
    throw new BinoChatError(
      closing
        ? "Não sei se desfiz o fechamento agora. Tenta de novo em alguns minutos — desfazer de novo não quebra nada."
        : "Não sei se desfiz a abertura agora. Tenta de novo em alguns minutos — desfazer de novo não quebra nada.",
    );
  }
}

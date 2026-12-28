// Porteiro do Motor 1 (PR 4.1): decide, por código e sem modelo, se o
// turno é financeiro (orquestrador atual, com contexto vivo e cartão)
// ou técnico (biblioteca bino_kb_docs, sem contexto financeiro).
//
// Trava financeira absoluta: qualquer sinal de dinheiro, lançamento,
// proposta ou estado pendente mantém o turno na rota financeira. A
// rota técnica só abre com sinal técnico claro E nenhum veto — na
// dúvida, financeira. Multa e piso mínimo sem intenção de lançamento
// são dúvida técnica; dúvida sobre o dinheiro do motorista é
// financeira. O porteiro roda depois da transcrição do áudio, então
// texto e áudio chegam aqui do mesmo jeito. Foto nunca é técnica:
// comprovante é lançamento.

export type BinoRoute = "financeira" | "tecnica";

export interface RouteBinoTurnInput {
  /** Texto do turno, já transcrito quando veio de áudio. */
  text: string;
  hasImage: boolean;
  /** Proposta pendente aguardando confirmação no cartão. */
  hasPendingAction: boolean;
  /** Lançamento preservado esperando a viagem abrir. */
  hasPreservedLaunch: boolean;
  /** Coleta em andamento: última fala do Bino foi pergunta de slot. */
  collectingSlot: boolean;
  /** Abrir/fechar viagem reconhecido pelos detectores do fluxo atual. */
  hasOperationalIntent?: boolean;
  /** Lançamento reconhecido pelo detector financeiro existente. */
  hasLaunchIntent?: boolean;
}

export interface BinoRouteDecision {
  route: BinoRoute;
  /** Motivo curto para telemetria/log, sem texto do motorista. */
  reason: string;
}

export function normalizeRouteText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// Confirmação, cancelamento e desfazer são sempre determinísticos do
// fluxo financeiro, mesmo sem proposta pendente conhecida aqui.
const CONFIRM_CANCEL_UNDO =
  /\b(confirma|confirmar|confirmado|cancela|cancelar|cancelado|desfaz|desfazer|desfeito|apaga esse|apagar esse|exclui esse|remove esse)\b/;

// Intenção de lançamento: verbo de registrar com objeto ou valor, ou
// fato consumado de gasto/abastecimento/frete.
const LAUNCH_VERB =
  /\b(lanca|lance|lancar|registra|registre|registrar|anota|anote|anotar|adiciona|adicione|adicionar|coloca|coloque|colocar|bota|bote|botar|poe|abastece|abastecer|abastecendo|abasteceu)\b/;
const LAUNCH_OBJECT =
  /\b(despesa|gasto|frete|diesel|combustivel|abastec\w*|pedagio|alimentacao|almoco|janta|cafe|comida|lanche|hospedagem|hotel|pernoite|estacionamento|multa|manutencao|oficina|pneu|oleo|revisao|arla)\b/;
const CONSUMED_FACT =
  /\b(abasteci|paguei|gastei|comprei|recebi|ganhei|faturei|troquei o oleo|fiz a revisao)\b/;

// Valor pessoal: número em reais ou valor ligado ao motorista.
const PERSONAL_VALUE =
  /(r\$\s*\d|\b\d+(?:[.,]\d+)?\s*(reais|real|conto|contos|pila|pilas)\b)/;

// Dúvida financeira: o dinheiro, a viagem ou a conta do motorista.
const FINANCIAL_QUESTION =
  /\b(saldo|comissao|sobrou|sobra|ganho|ganhei|lucro|prejuizo|acerto|adiantamento|quanto gastei|quanto custou|quanto ficou|media do meu|meu consumo|vale a pena|simula|simular|simulacao|calcula o frete|resumo da viagem|minha viagem|abre uma viagem|abrir viagem|fecha a viagem|fechar viagem|encerra a viagem|ultimos lancamentos|meus lancamentos|minhas despesas|meu frete|esse frete de|frete de \d)\b/;

// Comando do próprio chat e atendimento continuam no fluxo atual.
const CHAT_COMMAND =
  /\b(apaga a conversa|limpa a conversa|apagar conversa|atendimento|falar com humano|suporte)\b/;

// Sinal técnico: mecânica, legislação e operação do caminhão, sem
// dinheiro pessoal envolvido.
const TECHNICAL_SIGNAL =
  /\b(torque|codigo de falha|falha no painel|luz (do|da|de) \w+ (acesa|no painel)|painel|arla|tacografo|disco do tacografo|lei do descanso|descanso obrigatorio|jornada|piso minimo|tabela de frete|multa|pontos na cnh|recurso de multa|infracao|cnh|exame toxicologico|rntrc|antt|eixo suspenso|isencao de pedagio|freio|lona|tambor|cuica|pneu|calibragem|pressao do pneu|oleo do motor|troca de oleo|filtro|correia|embreagem|cambio|diferencial|turbina|intercooler|radiador|alternador|bateria|motor de partida|suspensao|amortecedor|feixe de mola|quinta roda|engate|carreta|bitrem|rodotrem|truck|toco|tara|lotacao|capacidade de carga|peso bruto|pb tc|pbt|comprimento maximo|altura maxima|horario de restricao|rodizio|area de escape|serra|freio motor|retarder|piloto automatico|consumo medio de um|media de consumo de um)\b/;

export function routeBinoTurn(input: RouteBinoTurnInput): BinoRouteDecision {
  const text = normalizeRouteText(input.text);

  // Estado pendente veta antes de qualquer leitura do texto: turno
  // técnico no meio de cartão, preservado ou coleta quebraria o fluxo
  // de dinheiro. Foto é comprovante, nunca dúvida técnica.
  if (input.hasImage) return { route: "financeira", reason: "foto" };
  if (input.hasPendingAction) {
    return { route: "financeira", reason: "proposta_pendente" };
  }
  if (input.hasPreservedLaunch) {
    return { route: "financeira", reason: "lancamento_preservado" };
  }
  if (input.collectingSlot) {
    return { route: "financeira", reason: "coleta_em_andamento" };
  }
  if (input.hasLaunchIntent) {
    return { route: "financeira", reason: "intencao_lancamento" };
  }
  if (input.hasOperationalIntent) {
    return { route: "financeira", reason: "intencao_operacional" };
  }

  if (CONFIRM_CANCEL_UNDO.test(text)) {
    return { route: "financeira", reason: "confirmar_cancelar_desfazer" };
  }
  if (CHAT_COMMAND.test(text)) {
    return { route: "financeira", reason: "comando_chat" };
  }
  if (FINANCIAL_QUESTION.test(text)) {
    return { route: "financeira", reason: "duvida_financeira" };
  }
  if (
    (LAUNCH_VERB.test(text) &&
      (LAUNCH_OBJECT.test(text) || PERSONAL_VALUE.test(text))) ||
    (CONSUMED_FACT.test(text) &&
      (LAUNCH_OBJECT.test(text) || PERSONAL_VALUE.test(text)))
  ) {
    return { route: "financeira", reason: "intencao_lancamento" };
  }
  // Valor pessoal é dinheiro do motorista mesmo com termo técnico:
  // "troquei o pneu, 800 reais" é lançamento, não dúvida mecânica.
  if (PERSONAL_VALUE.test(text)) {
    return { route: "financeira", reason: "valor_pessoal" };
  }

  if (TECHNICAL_SIGNAL.test(text)) {
    return { route: "tecnica", reason: "sinal_tecnico" };
  }
  // Sem sinal técnico claro, o turno segue no orquestrador atual:
  // conversa comum nunca cai numa rota nova por acidente.
  return { route: "financeira", reason: "sem_sinal_tecnico" };
}

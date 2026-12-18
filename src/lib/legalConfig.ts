/**
 * Configuração central da fase legal (Termos/Privacidade/Cookies v1.2).
 *
 * BILLING_ENABLED = false: pré-lançamento gratuito. As páginas legais
 * exibem os blocos [FASE ATUAL — PRÉ-LANÇAMENTO] e ocultam os blocos
 * [FASE COMERCIAL — ATIVAR COM CNPJ] (script espelho no HTML estático).
 *
 * Quando os planos pagos abrirem (CNPJ/contador): preencher Razão Social,
 * CNPJ e endereço comercial abaixo, trocar BILLING_ENABLED para true aqui
 * e no script das 3 páginas estáticas (termos/privacidade/cookies), e subir a versão legal.
 *
 * Responsável definido pelo Daniel em 2026-12-18. Não inventar CNPJ
 * nem endereço residencial. V1.2 aprovada por Desiree de Souza Borba, OAB/RS 97.724 (informado pelo Daniel em 2026-12-18).
 */
export const BILLING_ENABLED = false;

export const LEGAL_VERSION = "1.2";

export const LEGAL_RESPONSAVEL = "Daniel Inácio de Lima";
export const LEGAL_RAZAO_SOCIAL = "[RAZÃO SOCIAL]";
export const LEGAL_CNPJ = "[CNPJ]";
export const LEGAL_ENDERECO_COMERCIAL = "[ENDEREÇO COMERCIAL / CIDADE-UF]";

/** Micro-avisos de tela da Seção 4 dos textos legais v1.2 (verbatim). */
export const LEGAL_MICRO = {
  cadastroCheckbox:
    "Li e concordo com os Termos de Uso e a Política de Privacidade (v1.2). Entendo que a fila é gratuita, sem data fixa de liberação, e autorizo receber o aviso de abertura do meu lote no e-mail cadastrado (e WhatsApp, quando disponível).",
  cadastroNovidades:
    "Quero receber novidades e avisos do Space-Truck (posso cancelar quando quiser).",
  posCadastro:
    "Fila 100% grátis, por ordem de chegada e sem fura-fila. Indicou 3 parceiros que confirmarem a conta pelo seu link? Você libera 1 mês grátis do plano Command quando seu acesso abrir — uma vez por conta, sem cartão e sem cobrança automática depois.",
  binoMidiaTitulo: "Antes de mandar foto ou áudio pro Bino",
  binoMidiaTexto:
    "O arquivo vai como você enviou para nossa IA ler e montar o lançamento — e você sempre confere antes de salvar. Evite mandar fotos de documentos pessoais (RG, CNH ou cartão) que não precisem estar no lançamento.",
  binoMidiaBotao: "Entendi, continuar",
  calculadoraRodape:
    "Cálculo feito direto no seu aparelho: os valores digitados não vão para nossos servidores. Resultado apenas para apoio na sua gestão.",
  contratacaoResumo:
    "Cancele fácil no app quando quiser. Direito de arrependimento com reembolso total em até 7 dias corridos.",
} as const;

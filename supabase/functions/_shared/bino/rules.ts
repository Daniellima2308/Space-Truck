// Regras determinísticas e sanitização compartilhadas do Bino.
// Rodam antes de qualquer provedor e nunca dependem do modelo.

export type RuleDecisionKind = "allow" | "hold" | "reject";

export interface RuleDecision {
  decision: RuleDecisionKind;
  /** Motivo curto em pt-BR (null quando liberado). */
  reason: string | null;
  /** Categoria: "politica" | "golpe" | "ofensa" | "briga" | "dados_sensiveis" | null. */
  category: string | null;
}

// ---------------------------------------------------------------------------
// Camada de regras pt-BR (grátis, antes de qualquer IA) — função pura
// ---------------------------------------------------------------------------
// Confiança baixa nunca apaga sozinha: vira "hold" (vai para revisão humana).
// Só o golpe claro e a ofensa explícita viram "reject" direto.

export function normalizeForRules(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const POLITICS_PATTERNS: RegExp[] = [
  // Partidos (siglas). "novo" e "rede" foram deixados de fora de propósito:
  // são palavras comuns ("caminhão novo", "rede de postos") e dariam falso positivo.
  /\b(pt|psdb|psol|pl|mdb|pdt|psb|pp|psd|pcdob|uniao brasil|republicanos)\b/,
  /\beleic(ao|oes)\b/,
  /\bcandidat[oa]s?\b/,
  /\bvot(e|em|ar|em em)\b/,
  /\b(lula|bolsonaro)\b/,
];

const SCAM_REJECT_PATTERNS: RegExp[] = [
  /ganhe dinheiro facil/,
  /dinheiro facil/,
  /pix.{0,30}(dobr|multiplic|triplic|retorno garantido|lucro garantido)/,
  /(dobr|multiplic|triplic).{0,20}pix/,
  /r\$\s?\d+.{0,20}vira r\$\s?\d+/,
  // "deposita o sinal na minha conta" também é golpe: pode ter palavra no meio.
  /deposita?\s+.{0,25}?(na\s+|no\s+|via\s+|pelo\s+|por\s+)?(minha\s+|essa\s+|a\s+)?(conta|pix|chave)/,
  /adiantamento.{0,30}pix/,
  /clique (no|nesse|neste) link.{0,40}(ganh|pix|dinheiro|premio)/,
];

const SCAM_HOLD_PATTERNS: RegExp[] = [
  // Link de WhatsApp/Telegram: pode ser contato legítimo de frete, então
  // não rejeita sozinho — vai para revisão.
  /(wa\.me|api\.whatsapp|chat\.whatsapp|t\.me|telegram\.me)/,
  /\bwhatsapp\b.{0,25}(link|grupo|me chama|chama la)/,
  /\btelegram\b.{0,25}(link|grupo|me chama|chama la)/,
];

// Ofensa explícita (lista enxuta, só termos óbvios). Rejeita direto.
const OFFENSIVE_TERMS: RegExp[] = [
  /\bviad[oa]s?\b/,
  /\bbicha\b/,
  /\bsapatao\b/,
  /\btraveco\b/,
  /\bretardad[oa]s?\b/,
  /\bmongol\b/,
  /\baleijad[oa]s?\b/,
];

// Briga / xingamento: não apaga sozinho, vai para revisão.
const FIGHT_PATTERNS: RegExp[] = [
  /filho da puta/,
  /vai tomar no cu/,
  /vai se foder/,
  /\b(seu|sua)\s+(idiota|otario|imbecil|merda|burro|retardado)\b/,
  /\bcala a boca\b/,
];

export function applyRules(text: string): RuleDecision {
  const normalized = normalizeForRules(text);

  for (const pattern of SCAM_REJECT_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        decision: "reject",
        reason: "Parece golpe: oferta de dinheiro fácil ou pedido de depósito.",
        category: "golpe",
      };
    }
  }

  for (const pattern of OFFENSIVE_TERMS) {
    if (pattern.test(normalized)) {
      return {
        decision: "reject",
        reason: "Linguagem ofensiva ou preconceituosa não é permitida.",
        category: "ofensa",
      };
    }
  }

  for (const pattern of POLITICS_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        decision: "hold",
        reason: "Assunto político vai para revisão antes de publicar.",
        category: "politica",
      };
    }
  }

  for (const pattern of FIGHT_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        decision: "hold",
        reason: "Linguagem de briga ou xingamento vai para revisão.",
        category: "briga",
      };
    }
  }

  for (const pattern of SCAM_HOLD_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        decision: "hold",
        reason: "Link externo precisa de revisão antes de publicar.",
        category: "golpe",
      };
    }
  }

  if (hasSensitiveData(text)) {
    return {
      decision: "hold",
      reason:
        "O texto tem dados pessoais (CPF, placa, telefone ou e-mail). Tire esses dados e envie de novo.",
      category: "dados_sensiveis",
    };
  }

  return { decision: "allow", reason: null, category: null };
}

// ---------------------------------------------------------------------------
// Privacidade — sanitização antes de ir para a IA (função pura)
// ---------------------------------------------------------------------------
// Remove/mascara identificadores. Nunca inclua esses dados no prompt e nunca
// coloque dado de outro usuário no prompt (Fase 1 não busca dado nenhum).

const CPF_FORMATADO = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
// CNPJ do posto e chave NFC-e: identidade do posto é metadado do
// abastecimento, nunca contexto do modelo, histórico ou log. A
// extração determinística acontece antes da sanitização.
const CNPJ_FORMATADO = /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g;
const CNPJ_ROTULADO = /\bcnpj\b[^\d]{0,12}\d{14}\b/gi;
const CNPJ_SO_DIGITOS = /(?<!\d)\d{14}(?!\d)/g;
const CHAVE_NFCE = /\b\d{44}\b/g;
const CHAVE_NFCE_BLOCOS = /\b(?:\d{4} ){10}\d{4}\b/g;
const PLACA_MERCOSUL = /\b[A-Za-z]{3}-?\d[A-Za-z]\d{2}\b/g;
const PLACA_ANTIGA = /\b[A-Za-z]{3}-?\d{4}\b/g;
// Placa falada com espaço ("ABC 1234", "ABC 1D23"): só mascara com
// letras maiúsculas ou contexto explícito de placa, senão palavra
// comum seguida de valor ("por 1500") viraria placa.
const PLACA_ESPACO = /\b[A-Za-z]{3}\s(?:\d{4}|\d[A-Za-z]\d{2})\b/g;
function isSpacedPlate(match: string, offset: number, full: string): boolean {
  const before = full.slice(Math.max(0, offset - 48), offset);
  if (
    /placa(?:\s+(?:do|da|de|no|na|meu|minha|caminh[aã]o|carro|ve[ií]culo|[oô]nibus|moto|é|e))*\s*:?\s*$/i.test(
      before,
    )
  ) {
    return true;
  }
  // Maiúsculas só contam em texto misto: quem digita tudo em caixa
  // alta ("FRETE POR 3500", "ANO 2020") não está ditando placa.
  return /^[A-Z]{3}\s/.test(match) && /[a-zà-ÿ]/.test(full);
}
// Placa ditada letra por letra ("A B C 1 D 2 3", também com
// pontos: "A. B. C. 1. D. 2. 3") na transcrição.
const PLACA_SOLETRADA =
  /\b[A-Za-z](?:[ ,.-]+[A-Za-z]){2}[ ,.-]+\d(?:[ ,.-]+[A-Za-z][ ,.-]+\d[ ,.-]+\d|[ ,.-]+\d[ ,.-]+\d[ ,.-]+\d)\b/g;
// Separadores misturados ("A.B.C.1D23", "ABC.1D.23", "A. B. C. 1D23"):
// pontuação entre caracteres, ou letras separadas por espaço. Palavra
// colada seguida de espaço e valor ("por 3000") nunca é placa.
const PLACA_MISTA = new RegExp(
  [
    /\b[A-Za-z](?:[.,-]\s*[A-Za-z]|[A-Za-z]){2}(?:[.,-]\s*)?\d(?:(?:[.,-]\s*[A-Za-z]|[A-Za-z])(?:[.,-]\s*\d|\d){2}|(?:[.,-]\s*\d|\d){3})\b/
      .source,
    /\b[A-Za-z](?:\s+[A-Za-z]){2}\s+\d(?:\s*[A-Za-z]\s*\d\s*\d|\s*\d\s*\d\s*\d)\b/
      .source,
  ].join("|"),
  "g",
);
// Data abreviada ("dez.2026") casa com o padrão de placa mista,
// mas é mês/ano, não placa — salvo contexto explícito de placa
// ("placa dez.2026"), aí mascara mesmo.
const DATA_ABREVIADA =
  /^(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\.(19|20)\d{2}$/i;
function isAbbreviatedDateNotPlate(
  match: string,
  offset: number,
  full: string,
): boolean {
  if (!DATA_ABREVIADA.test(match)) return false;
  const before = full.slice(Math.max(0, offset - 48), offset);
  // Contexto explícito de placa, mesmo com palavras no meio
  // ("A placa é: DEZ.2026", "Minha placa do caminhão é DEZ.2026"):
  // aí é placa, não data — mascara. Data comum sem "placa" antes
  // continua preservada.
  return !/placa(?:\s+(?:do|da|de|no|na|meu|minha|caminh[aã]o|carro|ve[ií]culo|é|e))*\s*:?\s*$/i.test(
    before,
  );
}
const TELEFONE_COM_DDD =
  /\(?\d{2}\)?[\s-]?9?\d{4}-?\d{4}\b/g;
const TELEFONE_CELULAR_SEM_FORMATACAO = /\b\d{2}9\d{8}\b/g;
const CPF_SO_DIGITOS = /\b\d{11}\b/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const CONTA_BANCARIA = new RegExp(
  [
    /\b(ag[eê]ncia|ag\.?)\s*:?\s*\d{3,5}[\s-]*(conta|cc|c\/c)?\s*:?\s*\d{3,}(-?\d+)?/.source,
    /\bconta\s+(corrente|poupan[cç]a)\s*:?\s*\d{3,}/.source,
    /\bconta\s*:?\s*\d{5,}[- ]?\d\b/.source,
  ].join("|"),
  "gi",
);

export function hasSensitiveData(text: string): boolean {
  // Os padrões têm flag /g e são reutilizados: zerar lastIndex antes de
  // cada teste, senão o resultado alterna entre chamadas.
  const patterns = [
    CPF_FORMATADO,
    PLACA_MERCOSUL,
    PLACA_ANTIGA,
    PLACA_SOLETRADA,
    PLACA_MISTA,
    PLACA_ESPACO,
    TELEFONE_COM_DDD,
    TELEFONE_CELULAR_SEM_FORMATACAO,
    CPF_SO_DIGITOS,
    EMAIL,
    CONTA_BANCARIA,
  ];
  return patterns.some((pattern) => {
    pattern.lastIndex = 0;
    if (pattern === PLACA_ESPACO) {
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        if (isSpacedPlate(match[0], match.index, text)) return true;
      }
      return false;
    }
    if (pattern === PLACA_MISTA) {
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        if (!isAbbreviatedDateNotPlate(match[0], match.index, text)) {
          return true;
        }
      }
      return false;
    }
    return pattern.test(text);
  });
}

export interface SanitizeResult {
  text: string;
  /** O que foi removido/mascarado (só os tipos, nunca os valores). */
  removed: string[];
}

export function sanitizeText(text: string): SanitizeResult {
  const removed: string[] = [];
  let clean = text;

  const mask = (pattern: RegExp, label: string, replacement: string) => {
    // Reseta lastIndex: os padrões com /g são reutilizados entre chamadas.
    pattern.lastIndex = 0;
    if (pattern.test(clean)) {
      removed.push(label);
      pattern.lastIndex = 0;
      clean = clean.replace(pattern, replacement);
    }
  };

  // Ordem importa: o CPF só com dígitos (11 dígitos) precisa ser mascarado
  // ANTES do telefone, porque o padrão de telefone casa com 10 dos 11 dígitos
  // e deixaria um dígito do CPF vazar. Um telefone sem formatação de 11
  // dígitos pode sair com o rótulo "CPF" — ele continua mascarado, que é o
  // que importa para a privacidade.
  mask(EMAIL, "e-mail", "[e-mail removido]");
  mask(CHAVE_NFCE_BLOCOS, "chave NFC-e", "[chave removida]");
  mask(CHAVE_NFCE, "chave NFC-e", "[chave removida]");
  mask(CNPJ_FORMATADO, "CNPJ", "[CNPJ removido]");
  mask(CNPJ_ROTULADO, "CNPJ", "CNPJ [CNPJ removido]");
  mask(CNPJ_SO_DIGITOS, "CNPJ", "[CNPJ removido]");
  mask(CPF_FORMATADO, "CPF", "[CPF removido]");
  mask(CPF_SO_DIGITOS, "CPF", "[CPF removido]");
  mask(PLACA_MERCOSUL, "placa", "[placa removida]");
  mask(PLACA_ANTIGA, "placa", "[placa removida]");
  mask(PLACA_SOLETRADA, "placa", "[placa removida]");
  PLACA_MISTA.lastIndex = 0;
  clean = clean.replace(PLACA_MISTA, (match, ...args) => {
    const offset = args[args.length - 2] as number;
    const full = args[args.length - 1] as string;
    if (isAbbreviatedDateNotPlate(match, offset, full)) return match;
    if (!removed.includes("placa")) removed.push("placa");
    return "[placa removida]";
  });
  PLACA_ESPACO.lastIndex = 0;
  clean = clean.replace(PLACA_ESPACO, (match, ...args) => {
    const offset = args[args.length - 2] as number;
    const full = args[args.length - 1] as string;
    if (!isSpacedPlate(match, offset, full)) return match;
    if (!removed.includes("placa")) removed.push("placa");
    return "[placa removida]";
  });
  mask(TELEFONE_COM_DDD, "telefone", "[telefone removido]");
  mask(TELEFONE_CELULAR_SEM_FORMATACAO, "telefone", "[telefone removido]");
  mask(CONTA_BANCARIA, "conta bancária", "[conta bancária removida]");

  return { text: clean, removed: [...new Set(removed)] };
}

// ---------------------------------------------------------------------------
// Rate limit por usuário por dia (mapa em memória, reset diário)
// ---------------------------------------------------------------------------
// BEST-EFFORT POR INSTÂNCIA: cada instância da Edge Function tem seu próprio
// mapa, e o contador zera se a instância reiniciar. O limite persistente em
// tabela (ai_usage) vem numa migração da Fase 2 — não criar migration aqui.


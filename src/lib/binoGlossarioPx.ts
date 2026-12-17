// Bino — glossário do PX e da estrada.
//
// O Bino fala que nem amigo no rádio: posi, QAP, QTH, tubarão… Quem
// já vive no trecho entende de primeira, quem tá chegando agora não
// pode ficar boiando. Este módulo conhece os termos reais do PX
// (código Q e gírias da faixa dos 11 metros) e separa o texto da
// mensagem em pedaços, marcando onde tem termo do glossário. A tela
// desenha esses termos em azul clicável e mostra o significado no
// toque — sem o Bino precisar parar a conversa pra explicar.
//
// Só entra termo real, com significado conferido. Palavra comum do
// português que também é gíria (tipo "cristal") só casa quando o
// contexto da frase é de PX/estrada? Não: casa sempre, porque nas
// mensagens do Bino "cristal" é a esposa do colega, não o vidro —
// e o significado aparece só se a pessoa tocar.

export interface BinoGlossarioTermo {
  /** Como o termo é conhecido (forma canônica pra mostrar). */
  termo: string;
  /** Significado curto, em linguagem simples. */
  significado: string;
  /** Grafias que também casam (plural, sem acento, etc.). */
  variantes?: string[];
}

export const BINO_GLOSSARIO_PX: BinoGlossarioTermo[] = [
  // Código Q — o esqueleto da conversa no rádio.
  { termo: "QAP", significado: "na escuta, ouvindo o rádio" },
  { termo: "QRA", significado: "nome ou apelido de quem tá falando" },
  { termo: "QRG", significado: "frequência ou canal do rádio" },
  { termo: "QRL", significado: "ocupado, não interrompe agora" },
  { termo: "QRM", significado: "interferência de outra estação no canal" },
  { termo: "QRN", significado: "interferência de estática, chiado no rádio" },
  { termo: "QRT", significado: "parar de transmitir, desligar o rádio" },
  { termo: "QRV", significado: "pronto, à disposição pra falar" },
  { termo: "QSL", significado: "entendido, confirmado" },
  { termo: "QSY", significado: "mudar de canal ou frequência" },
  { termo: "QTH", significado: "localização, onde a pessoa tá" },
  { termo: "QTH de sossego", significado: "casa, o lar do colega" },
  { termo: "QTR", significado: "horas, que horas são" },
  // Gírias do PX e da estrada.
  { termo: "posi", significado: "positivo: sim, entendido, combinado" },
  { termo: "câmbio", significado: "passo a vez de falar pra ti", variantes: ["cambio"] },
  { termo: "câmbio espada", significado: "fala muito longa no rádio", variantes: ["cambio espada"] },
  { termo: "na escuta", significado: "ouvindo o rádio, atento" },
  { termo: "copia aí", significado: "tá ouvindo? tá entendendo aí?", variantes: ["copia ai", "copiou aí", "copiou ai"] },
  { termo: "roger", significado: "entendido, câmbio" },
  { termo: "tubarão", significado: "estação forte, sinal chegando alto", variantes: ["tubarões", "tubarao"] },
  { termo: "lambari", significado: "estação fraca, sinal baixinho", variantes: ["lambaris"] },
  { termo: "cristal", significado: "esposa do colega", variantes: ["cristais"] },
  { termo: "perneta", significado: "colega, parceiro de estrada", variantes: ["pernetas"] },
  { termo: "macanudo", significado: "colega, camarada", variantes: ["macanudos"] },
  { termo: "carga pesada", significado: "caminhão" },
  { termo: "pé de borracha", significado: "carro de passeio", variantes: ["pe de borracha"] },
  { termo: "barra móvel", significado: "carro, automóvel", variantes: ["barra movel"] },
  { termo: "unidade móvel", significado: "veículo", variantes: ["unidade movel"] },
  { termo: "modular", significado: "falar, transmitir no rádio", variantes: ["modulando"] },
  { termo: "PX Maior", significado: "Deus" },
  { termo: "reco-reco nas costelas", significado: "abraço", variantes: ["reco reco nas costelas"] },
  { termo: "TKS", significado: "obrigado" },
  { termo: "boleia", significado: "cabine do caminhão, onde o motorista vai" },
  { termo: "cavalo", significado: "cavalo mecânico, a parte que puxa a carreta" },
];

export interface BinoTextoParte {
  texto: string;
  /** Presente quando o pedaço é um termo do glossário. */
  glossario?: BinoGlossarioTermo;
}

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Termos mais longos primeiro: "QTH de sossego" casa antes de "QTH",
// "câmbio espada" antes de "câmbio". Código Q só casa em caixa alta
// (é como se escreve no PX) pra não marcar palavra comum por engano;
// gíria casa em qualquer caixa.
const PADROES: Array<{ regex: RegExp; termo: BinoGlossarioTermo }> =
  [...BINO_GLOSSARIO_PX]
    .sort((a, b) => b.termo.length - a.termo.length)
    .map((termo) => {
      const grafias = [termo.termo, ...(termo.variantes ?? [])]
        .sort((a, b) => b.length - a.length)
        .map(escaparRegex)
        .join("|");
      const ehCodigoQ = /^Q[A-Z]{2}/.test(termo.termo);
      return {
        termo,
        regex: new RegExp(
          `(?<![\\p{L}\\p{N}])(?:${grafias})(?![\\p{L}\\p{N}])`,
          ehCodigoQ ? "gu" : "giu",
        ),
      };
    });

/**
 * Separa um trecho de texto em pedaços, marcando os termos do
 * glossário PX. Sem termo nenhum, devolve o texto inteiro num pedaço
 * só. Nunca perde nem inventa caractere: juntar os pedaços devolve
 * o texto original.
 */
export function separarTermosPx(texto: string): BinoTextoParte[] {
  const achados: Array<{ inicio: number; fim: number; termo: BinoGlossarioTermo }> = [];
  for (const { regex, termo } of PADROES) {
    regex.lastIndex = 0;
    for (const match of texto.matchAll(regex)) {
      const inicio = match.index ?? 0;
      const fim = inicio + match[0].length;
      const sobrepoe = achados.some(
        (a) => inicio < a.fim && fim > a.inicio,
      );
      // "câmbio" de finanças (taxa de câmbio, câmbio do dólar) não é
      // gíria de PX: em assunto de dinheiro o azul explicaria errado.
      const financeiro =
        termo.termo === "câmbio" &&
        /(taxa de|dólar|dolar|euro|moeda)/i.test(
          texto.slice(Math.max(0, inicio - 24), fim + 24),
        );
      if (!sobrepoe && !financeiro) achados.push({ inicio, fim, termo });
    }
  }
  if (achados.length === 0) return [{ texto }];
  achados.sort((a, b) => a.inicio - b.inicio);
  const partes: BinoTextoParte[] = [];
  let cursor = 0;
  for (const achado of achados) {
    if (achado.inicio > cursor) {
      partes.push({ texto: texto.slice(cursor, achado.inicio) });
    }
    partes.push({
      texto: texto.slice(achado.inicio, achado.fim),
      glossario: achado.termo,
    });
    cursor = achado.fim;
  }
  if (cursor < texto.length) partes.push({ texto: texto.slice(cursor) });
  return partes;
}

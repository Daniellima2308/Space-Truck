// Ponte da simulação da home pública pro app (Bloco B, rodada 3).
// A home grava em sessionStorage, só com números editados e
// consentimento explícito, um objeto versionado. Nunca vai na URL.
// O app lê no primeiro acesso aprovado, oferece criar a viagem com
// confirmação e apaga a chave. Expira em 7 dias.

export const SIMULACAO_PONTE_KEY = "space-truck:simulacao-ponte:v1";
export const SIMULACAO_PONTE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type SimulacaoPonte = {
  v: 1;
  carga: number;
  diesel: number;
  pedagio: number;
  comissaoPct: number;
  despesas: number;
  km: number;
  ts: number;
};

function numeroValido(valor: unknown, maximo: number): valor is number {
  return typeof valor === "number" && Number.isFinite(valor) && valor >= 0 && valor <= maximo;
}

export function parseSimulacaoPonte(
  bruto: string | null,
  agora: number = Date.now(),
): SimulacaoPonte | null {
  if (!bruto) return null;
  let dados: unknown;
  try {
    dados = JSON.parse(bruto);
  } catch {
    return null;
  }
  if (!dados || typeof dados !== "object") return null;
  const d = dados as Record<string, unknown>;
  if (d.v !== 1) return null;
  if (
    !numeroValido(d.carga, 10_000_000) ||
    !numeroValido(d.diesel, 10_000_000) ||
    !numeroValido(d.pedagio, 10_000_000) ||
    !numeroValido(d.comissaoPct, 99) ||
    !numeroValido(d.despesas, 10_000_000) ||
    !numeroValido(d.km, 1_000_000) ||
    !numeroValido(d.ts, Number.MAX_SAFE_INTEGER)
  ) {
    return null;
  }
  // Expirado ou com relógio muito à frente: ignora.
  if (agora - d.ts > SIMULACAO_PONTE_TTL_MS || d.ts - agora > 24 * 60 * 60 * 1000) {
    return null;
  }
  return {
    v: 1,
    carga: d.carga,
    diesel: d.diesel,
    pedagio: d.pedagio,
    comissaoPct: d.comissaoPct,
    despesas: d.despesas,
    km: d.km,
    ts: d.ts,
  };
}

export function lerSimulacaoPonte(): SimulacaoPonte | null {
  try {
    const bruto = window.sessionStorage.getItem(SIMULACAO_PONTE_KEY);
    const ponte = parseSimulacaoPonte(bruto);
    if (bruto && !ponte) apagarSimulacaoPonte();
    return ponte;
  } catch {
    return null;
  }
}

export function apagarSimulacaoPonte(): void {
  try {
    window.sessionStorage.removeItem(SIMULACAO_PONTE_KEY);
  } catch {
    // Sem sessionStorage o app funciona igual, só sem a ponte.
  }
}

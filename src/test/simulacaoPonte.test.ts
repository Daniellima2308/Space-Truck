import { describe, expect, it } from "vitest";
import {
  parseSimulacaoPonte,
  SIMULACAO_PONTE_TTL_MS,
} from "@/lib/simulacaoPonte";

const agora = 1_800_000_000_000;
const valida = {
  v: 1,
  carga: 5400,
  diesel: 1940,
  pedagio: 340,
  comissaoPct: 17,
  despesas: 805,
  km: 1245,
  ts: agora,
};

describe("ponte da simulacao", () => {
  it("aceita objeto versionado valido", () => {
    expect(parseSimulacaoPonte(JSON.stringify(valida), agora)).toEqual(valida);
  });

  it("ignora expirado depois de 7 dias", () => {
    const velha = { ...valida, ts: agora - SIMULACAO_PONTE_TTL_MS - 1 };
    expect(parseSimulacaoPonte(JSON.stringify(velha), agora)).toBeNull();
  });

  it("ignora versao errada, lixo e numero fora da faixa", () => {
    expect(parseSimulacaoPonte(JSON.stringify({ ...valida, v: 2 }), agora)).toBeNull();
    expect(parseSimulacaoPonte("nao e json", agora)).toBeNull();
    expect(parseSimulacaoPonte(null, agora)).toBeNull();
    expect(parseSimulacaoPonte(JSON.stringify({ ...valida, comissaoPct: 150 }), agora)).toBeNull();
    expect(parseSimulacaoPonte(JSON.stringify({ ...valida, carga: -1 }), agora)).toBeNull();
  });
});

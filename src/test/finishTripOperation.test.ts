import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearFinishTripOperationId,
  getFinishTripOperationId,
  type FinishTripOperationSnapshot,
} from "@/lib/finishTripOperation";

const snapshot = (): FinishTripOperationSnapshot => ({
  finishedAt: "2026-12-09T00:00:00.000Z",
  finalTripDistance: 350,
  tripRevision: 0,
  vehicleRevision: 0,
  vehicleKm: 1000,
  tripDistance: 350,
  startKm: 1000,
  maxKm: 1000,
  arrivalKm: 1350,
  activeFreightId: "freight-1",
  plannedFreightIds: ["freight-3", "freight-2"],
});

describe("idempotência persistente do encerramento de viagem", () => {
  beforeEach(() => localStorage.clear());

  it("reutiliza a mesma chave para o mesmo payload após nova invocação", () => {
    const first = getFinishTripOperationId("user-1", "trip-1", snapshot());
    const retry = getFinishTripOperationId("user-1", "trip-1", snapshot());

    expect(first).toMatch(/^[0-9a-f-]{36}$/i);
    expect(retry).toBe(first);
  });

  it("gera UUID v4 quando crypto.randomUUID não está disponível", () => {
    const originalCrypto = globalThis.crypto;
    vi.stubGlobal("crypto", {
      getRandomValues: (bytes: Uint8Array) => {
        bytes.fill(0);
        return bytes;
      },
    });

    try {
      expect(getFinishTripOperationId("user-1", "trip-1", snapshot()))
        .toBe("00000000-0000-4000-8000-000000000000");
    } finally {
      vi.stubGlobal("crypto", originalCrypto);
    }
  });

  it("ordena IDs de trechos antes de calcular o fingerprint", () => {
    const first = getFinishTripOperationId("user-1", "trip-1", snapshot());
    const reordered = getFinishTripOperationId("user-1", "trip-1", {
      ...snapshot(),
      plannedFreightIds: ["freight-2", "freight-3"],
    });

    expect(reordered).toBe(first);
  });

  it("não reutiliza uma chave quando o payload muda após tentativa inconclusiva", () => {
    getFinishTripOperationId("user-1", "trip-1", snapshot());

    expect(() => getFinishTripOperationId("user-1", "trip-1", {
      ...snapshot(),
      arrivalKm: 1400,
    })).toThrow(/dados diferentes/i);
  });

  it("não reutiliza a chave quando o horário ou a distância final mudam", () => {
    const first = getFinishTripOperationId("user-1", "trip-1", snapshot());

    expect(() => getFinishTripOperationId("user-1", "trip-1", {
      ...snapshot(),
      finishedAt: "2026-12-09T00:01:00.000Z",
    })).toThrow(/dados diferentes/i);

    clearFinishTripOperationId("user-1", "trip-1", first);
    getFinishTripOperationId("user-1", "trip-1", snapshot());
    expect(() => getFinishTripOperationId("user-1", "trip-1", {
      ...snapshot(),
      finalTripDistance: 351,
    })).toThrow(/dados diferentes/i);
  });

  it("rejeita usuário ou viagem ausentes", () => {
    expect(() => getFinishTripOperationId("", "trip-1", snapshot())).toThrow(/identificar/i);
    expect(() => getFinishTripOperationId("user-1", "", snapshot())).toThrow(/identificar/i);
  });

  it("não sobrescreve JSON de tentativa ilegível ou inválida", () => {
    const key = "space-truck:finish-trip-operation:v1:user-1:trip-1";
    localStorage.setItem(key, "{");
    expect(() => getFinishTripOperationId("user-1", "trip-1", snapshot())).toThrow(/ilegível/i);
    localStorage.setItem(key, JSON.stringify({ operationId: 42, fingerprint: "x" }));
    expect(() => getFinishTripOperationId("user-1", "trip-1", snapshot())).toThrow(/inválida/i);
  });

  it("trata falhas de leitura e gravação do armazenamento local sem perder a tentativa", () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage unavailable");
    });
    expect(() => getFinishTripOperationId("user-1", "trip-1", snapshot())).toThrow(/preservar/i);
    getItem.mockRestore();

    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });
    expect(() => getFinishTripOperationId("user-1", "trip-1", snapshot())).toThrow(/preservar/i);
    setItem.mockRestore();
  });

  it("mantém estado ilegível ao tentar limpar uma operação", () => {
    const key = "space-truck:finish-trip-operation:v1:user-1:trip-1";
    localStorage.setItem(key, "{");
    expect(() => clearFinishTripOperationId("user-1", "trip-1", "operation")).not.toThrow();
    expect(localStorage.getItem(key)).toBe("{");
  });

  it("isola a chave por usuário e viagem", () => {
    const first = getFinishTripOperationId("user-1", "trip-1", snapshot());
    const otherUser = getFinishTripOperationId("user-2", "trip-1", snapshot());
    const otherTrip = getFinishTripOperationId("user-1", "trip-2", snapshot());

    expect(new Set([first, otherUser, otherTrip]).size).toBe(3);
  });

  it("limpa somente a chave confirmada pelo servidor", () => {
    const first = getFinishTripOperationId("user-1", "trip-1", snapshot());

    clearFinishTripOperationId("user-1", "trip-1", "outro-operation-id");
    expect(getFinishTripOperationId("user-1", "trip-1", snapshot())).toBe(first);

    clearFinishTripOperationId("user-1", "trip-1", first);
    const next = getFinishTripOperationId("user-1", "trip-1", snapshot());
    expect(next).not.toBe(first);
  });

  it("não falha ao limpar uma tentativa que já não existe", () => {
    expect(() => clearFinishTripOperationId("user-1", "trip-1", "missing")).not.toThrow();
  });
});

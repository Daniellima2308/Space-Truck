import { describe, expect, it, beforeEach } from "vitest";
import {
  BINO_GREETING_FIRST,
  BINO_GREETING_OFFLINE,
  BINO_GREETING_RETURNING,
  clearPendingBinoMessages,
  getBinoGreeting,
  hasUsedBinoBefore,
  mapBinoChatError,
  markBinoAsUsed,
  queueBinoMessage,
  readBinoHistory,
  readPendingBinoMessages,
  saveBinoHistory,
  type BinoChatMessage,
} from "@/lib/binoChat";

describe("saudação do Bino", () => {
  it("cumprimenta pela primeira vez, sem a palavra dinheiro solta", () => {
    const greeting = getBinoGreeting({ online: true, hasChattedBefore: false });
    expect(greeting).toBe(BINO_GREETING_FIRST);
    expect(greeting).toContain("tuas contas");
    expect(greeting).not.toMatch(/\bdinheiro\b/);
  });

  it("cumprimenta quem volta e avisa quando está offline", () => {
    expect(getBinoGreeting({ online: true, hasChattedBefore: true })).toBe(
      BINO_GREETING_RETURNING,
    );
    expect(getBinoGreeting({ online: false, hasChattedBefore: true })).toBe(
      BINO_GREETING_OFFLINE,
    );
  });
});

describe("erros do chat do Bino", () => {
  it("traduz os códigos da função para frases simples, sem texto técnico", () => {
    expect(mapBinoChatError("nao_autenticado")).toBe("Faça login para usar o Bino.");
    expect(mapBinoChatError("limite_diario")).toContain("limite de hoje");
    expect(mapBinoChatError("ia_indisponivel")).toContain("indisponível no momento");
    expect(mapBinoChatError(undefined, "Failed to fetch")).toContain("Sem sinal");
    expect(mapBinoChatError("erro_qualquer")).toContain("Não consegui falar com o Bino");
    expect(mapBinoChatError("limite_diario")).not.toContain("429");
  });
});

describe("fila offline e histórico do Bino", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("guarda a pergunta na fila daquele usuário e isola as contas", () => {
    queueBinoMessage("conta-a", "Tem blitz na BR-101?");
    queueBinoMessage("conta-a", "Quanto sobra desse frete?");
    expect(readPendingBinoMessages("conta-a")).toEqual([
      "Tem blitz na BR-101?",
      "Quanto sobra desse frete?",
    ]);
    expect(readPendingBinoMessages("conta-b")).toEqual([]);
    clearPendingBinoMessages("conta-a");
    expect(readPendingBinoMessages("conta-a")).toEqual([]);
  });

  it("guarda o histórico por usuário e lembra quem já usou o Bino", () => {
    const messages: BinoChatMessage[] = [
      { id: "1", role: "bino", text: "Fala!", createdAt: "2026-12-10T00:00:00.000Z" },
      { id: "2", role: "user", text: "Oi", createdAt: "2026-12-10T00:01:00.000Z" },
    ];
    saveBinoHistory("conta-a", messages);
    expect(readBinoHistory("conta-a")).toEqual(messages);
    expect(readBinoHistory("conta-b")).toEqual([]);
    expect(hasUsedBinoBefore("conta-a")).toBe(false);
    markBinoAsUsed("conta-a");
    expect(hasUsedBinoBefore("conta-a")).toBe(true);
    expect(hasUsedBinoBefore("conta-b")).toBe(false);
  });
});

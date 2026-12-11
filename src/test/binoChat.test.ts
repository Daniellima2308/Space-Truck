import { describe, expect, it, beforeEach } from "vitest";
import {
  BINO_GREETING_FIRST,
  BINO_GREETING_OFFLINE,
  BINO_GREETING_RETURNING,
  clearAllBinoConversations,
  clearPendingBinoMessages,
  createBinoConversation,
  deleteBinoConversation,
  getBinoGreeting,
  hasUsedBinoBefore,
  historyForBino,
  listBinoConversations,
  mapBinoChatError,
  markBinoAsUsed,
  queueBinoMessage,
  queueBinoMessageForChat,
  readBinoHistory,
  readPendingBinoMessages,
  readPendingBinoMessagesForChat,
  renameBinoConversation,
  saveBinoConversations,
  saveBinoHistory,
  searchBinoConversations,
  titleFromMessage,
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

describe("várias conversas do Bino", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("cria o título da primeira pergunta e guarda por usuário", () => {
    expect(titleFromMessage("Tem blitz na BR-101?")).toBe("Tem blitz na BR-101?");
    expect(titleFromMessage("   ")).toBe("Conversa nova");
    expect(titleFromMessage("a".repeat(50))).toBe(`${"a".repeat(40)}…`);

    const chat = createBinoConversation({
      id: "m1",
      role: "user",
      text: "Esse frete vale a pena?",
      createdAt: "2026-12-11T00:00:00.000Z",
    });
    expect(chat.title).toBe("Esse frete vale a pena?");
    saveBinoConversations("conta-a", [chat]);
    expect(listBinoConversations("conta-a")).toEqual([chat]);
    expect(listBinoConversations("conta-b")).toEqual([]);
  });

  it("pesquisa por palavra no título e no conteúdo, sem acento", () => {
    const chatA = createBinoConversation({
      id: "m1",
      role: "user",
      text: "Tem blitz na BR-101?",
      createdAt: "2026-12-11T00:00:00.000Z",
    });
    const chatB = createBinoConversation({
      id: "m2",
      role: "user",
      text: "Quanto sobra desse frete?",
      createdAt: "2026-12-11T00:01:00.000Z",
    });
    saveBinoConversations("conta-a", [chatA, chatB]);
    expect(searchBinoConversations("conta-a", "blitz")).toEqual([chatA]);
    expect(searchBinoConversations("conta-a", "FRETE")).toEqual([chatB]);
    expect(searchBinoConversations("conta-a", "")).toHaveLength(2);
    expect(searchBinoConversations("conta-a", "pedágio")).toEqual([]);
  });

  it("renomeia e exclui uma conversa sem tocar nas outras", () => {
    const chatA = createBinoConversation({
      id: "m1",
      role: "user",
      text: "Tem blitz?",
      createdAt: "2026-12-11T00:00:00.000Z",
    });
    const chatB = createBinoConversation({
      id: "m2",
      role: "user",
      text: "Frete bom?",
      createdAt: "2026-12-11T00:01:00.000Z",
    });
    saveBinoConversations("conta-a", [chatA, chatB]);
    renameBinoConversation("conta-a", chatA.id, "Blitz na 101");
    expect(listBinoConversations("conta-a")[0].title).toBe("Blitz na 101");
    renameBinoConversation("conta-a", chatA.id, "   ");
    expect(listBinoConversations("conta-a")[0].title).toBe("Blitz na 101");
    deleteBinoConversation("conta-a", chatA.id);
    expect(listBinoConversations("conta-a")).toEqual([chatB]);
  });

  it("migra o histórico antigo para uma conversa e apaga tudo nas configurações", () => {
    const messages: BinoChatMessage[] = [
      { id: "1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-10T00:00:00.000Z" },
    ];
    saveBinoHistory("conta-a", messages);
    const migrated = listBinoConversations("conta-a");
    expect(migrated).toHaveLength(1);
    expect(migrated[0].title).toBe("Tem blitz na BR-101?");
    expect(migrated[0].messages).toEqual(messages);
    clearAllBinoConversations("conta-a");
    // Depois de apagar, a migração não recria nada: o histórico foi embora.
    expect(listBinoConversations("conta-a")).toEqual([]);
    expect(readBinoHistory("conta-a")).toEqual([]);
  });

  it("o histórico enviado ao Bino lembra a conversa, sem a pergunta pendente", () => {
    const messages: BinoChatMessage[] = [
      { id: "1", role: "user", text: "Meu caminhão é um Volvo FH", createdAt: "2026-12-11T00:00:00.000Z" },
      { id: "2", role: "bino", text: "Anotado, Volvo FH.", createdAt: "2026-12-11T00:01:00.000Z" },
      { id: "3", role: "user", text: "Tem blitz?", createdAt: "2026-12-11T00:02:00.000Z", pending: true },
    ];
    expect(historyForBino(messages)).toEqual([
      { role: "user", text: "Meu caminhão é um Volvo FH" },
      { role: "bino", text: "Anotado, Volvo FH." },
    ]);
  });

  it("a fila offline guarda a pergunta na conversa certa", () => {
    queueBinoMessageForChat("conta-a", "chat-1", "Tem blitz na BR-101?");
    queueBinoMessageForChat("conta-a", "chat-2", "Quanto sobra?");
    expect(readPendingBinoMessagesForChat("conta-a", "chat-1")).toEqual([
      "Tem blitz na BR-101?",
    ]);
    expect(readPendingBinoMessagesForChat("conta-a", "chat-2")).toEqual([
      "Quanto sobra?",
    ]);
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

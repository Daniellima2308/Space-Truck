import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  BINO_GREETING_FIRST,
  BINO_GREETING_OFFLINE,
  BINO_GREETING_RETURNING,
  BinoChatError,
  callBinoAudio,
  callBinoVoice,
  parseBinoVoiceAudio,
  playBinoPxBeep,
  BINO_PX_BEEP_FREQUENCY_HZ,
  callBinoChat,
  binoImagePayloadFromDataUrl,
  callBinoImage,
  compressBinoImage,
  isValidBinoImagePayload,
  scaledImageDimensions,
  calculateBinoBatchTotals,
  callBinoChatWithProposal,
  confirmBinoBatch,
  confirmBinoProposal,
  confirmBinoSkill,
  cancelBinoProposal,
  editBinoBatchItem,
  clearAllBinoConversations,
  clearPendingBinoMessages,
  clearPendingBinoMessagesForChat,
  createBinoConversation,
  deleteBinoConversation,
  displayBinoTitle,
  formatBinoListDate,
  formatBinoWhen,
  isBinoGreetingOnly,
  drawBinoSuggestions,
  BINO_SUGGESTIONS,
  formatBinoDate,
  formatBinoTime,
  getBinoGreeting,
  hasUsedBinoBefore,
  historyForBino,
  isDefinitiveBinoProposalError,
  isUncertainBinoProposalError,
  listBinoConversations,
  listPendingBinoMessages,
  mapBinoChatError,
  markPendingBinoMessageManualOnly,
  markBinoAsUsed,
  queueBinoMessage,
  parseBinoBatchProposal,
  parseBinoBatchValueText,
  parseBinoProposal,
  parseBinoSkillProposal,
  parseBinoTripSummary,
  queueBinoMessageForChat,
  readBinoHistory,
  readPendingBinoMessages,
  readPendingBinoMessagesForChat,
  removePendingBinoMessage,
  renameBinoConversation,
  saveBinoConversations,
  saveBinoHistory,
  searchBinoConversations,
  titleFromMessage,
  undoBinoBatch,
  undoBinoRecord,
  undoBinoSkill,
  type BinoBatchProposal,
  type BinoChatMessage,
  type BinoProposal,
  type BinoSkillProposal,
  type BinoTripSummary,
} from "@/lib/binoChat";

const invokeMock = vi.hoisted(() => vi.fn());

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: invokeMock } },
}));

describe("saudação do Bino", () => {
  it("cumprimenta pela primeira vez, sem a palavra dinheiro solta", () => {
    const greeting = getBinoGreeting({ online: true, hasChattedBefore: false });
    expect(greeting).toBe(BINO_GREETING_FIRST);
    expect(greeting).toContain("suas contas");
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
    expect(mapBinoChatError("nao_autenticado")).toBe("Entre na sua conta pra falar comigo.");
    expect(mapBinoChatError("limite_diario")).toContain("já falou bastante comigo hoje");
    expect(mapBinoChatError("ia_indisponivel")).toContain("indisponível no momento");
    expect(mapBinoChatError(undefined, "Failed to fetch")).toContain("Sem sinal");
    expect(mapBinoChatError("erro_qualquer")).toContain("Não consegui te responder");
    expect(mapBinoChatError("audio_sem_fala")).toContain("Não ouvi fala");
    expect(mapBinoChatError("audio_muito_longo")).toContain("longo demais");
    expect(mapBinoChatError("audio_invalido")).toContain("Não consegui entender");
    expect(mapBinoChatError("audio_indisponivel")).toContain("Não consegui ouvir");
    expect(mapBinoChatError("audio_configuracao")).toContain("Tenta digitar a pergunta");
    expect(mapBinoChatError("limite_diario")).not.toContain("429");
    expect(mapBinoChatError("imagem_invalida")).toContain("Não consegui olhar essa foto");
    expect(mapBinoChatError("imagem_muito_grande")).toContain("grande demais pra mim");
    expect(mapBinoChatError("imagem_formato_nao_suportado")).toContain("JPG ou PNG");
    expect(mapBinoChatError("imagem_indisponivel")).toContain("Não consegui olhar sua foto agora");
    expect(mapBinoChatError("imagem_configuracao")).toContain("problema meu aqui");
    expect(mapBinoChatError("imagem_so_no_chat")).toContain("aqui na nossa conversa");
    expect(mapBinoChatError("imagem_qualquer_coisa")).toContain("Não consegui olhar essa foto");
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

  it("conversa com pergunta na fila não cai no corte das 50 conversas", () => {
    // A conversa mais antiga tem pergunta guardada sem sinal: se ela
    // caísse no corte, a drenagem descartaria a pergunta como
    // conversa apagada e ela se perderia.
    const chats = Array.from({ length: 51 }, (_, index) => ({
      id: `chat-${index}`,
      title: `Conversa ${index}`,
      createdAt: "2026-12-11T00:00:00.000Z",
      updatedAt: new Date(Date.UTC(2026, 11, 11, 0, index)).toISOString(),
      messages: [
        {
          id: `m-${index}`,
          role: "user" as const,
          text: `Pergunta ${index}`,
          createdAt: "2026-12-11T00:00:00.000Z",
        },
      ],
    }));
    queueBinoMessageForChat("conta-a", "chat-0", "Pergunta 0", undefined, "m-0");
    saveBinoConversations("conta-a", chats);
    const saved = listBinoConversations("conta-a");
    // A com fila fica fora do corte: 50 sem fila + ela = 51, e
    // nenhuma conversa nova some por causa da pendente antiga.
    expect(saved).toHaveLength(51);
    expect(saved.some((chat) => chat.id === "chat-0")).toBe(true);
    expect(saved.some((chat) => chat.id === "chat-1")).toBe(true);
    expect(listPendingBinoMessages("conta-a")).toHaveLength(1);
  });

  it("51 conversas pendentes e uma nova: nenhuma some no corte", () => {
    const chats = Array.from({ length: 52 }, (_, index) => ({
      id: `chat-${index}`,
      title: `Conversa ${index}`,
      createdAt: "2026-12-11T00:00:00.000Z",
      updatedAt: new Date(Date.UTC(2026, 11, 11, 0, index)).toISOString(),
      messages: [
        {
          id: `m-${index}`,
          role: "user" as const,
          text: `Pergunta ${index}`,
          createdAt: "2026-12-11T00:00:00.000Z",
        },
      ],
    }));
    // 51 mais antigas com fila; a mais nova (chat-51) sem fila.
    for (let index = 0; index < 51; index += 1) {
      queueBinoMessageForChat(
        "conta-a",
        `chat-${index}`,
        `Pergunta ${index}`,
        undefined,
        `m-${index}`,
      );
    }
    saveBinoConversations("conta-a", chats);
    const saved = listBinoConversations("conta-a");
    expect(saved).toHaveLength(52);
    expect(saved.some((chat) => chat.id === "chat-0")).toBe(true);
    expect(saved.some((chat) => chat.id === "chat-51")).toBe(true);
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

  it("a busca é por palavra: uma frase inteira não some com a lista", () => {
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
    // Frase que ninguém escreveu igualzinha, mas com palavras que existem.
    expect(searchBinoConversations("conta-a", "tem blitz na br")).toEqual([chatA]);
    // Cada palavra precisa aparecer: "blitz" está na A, "frete" na B, nenhuma tem as duas.
    expect(searchBinoConversations("conta-a", "blitz frete")).toEqual([]);
  });

  it("conversa sem título mostra o primeiro assunto, não outra 'Conversa nova'", () => {
    const chat = createBinoConversation({
      id: "m1",
      role: "bino",
      text: "Opa, e aí? Sou o Bino.",
      createdAt: "2026-12-11T00:00:00.000Z",
    });
    expect(chat.title).toBe("Conversa nova");
    // Data fixa na conversa: sem isso o teste só passava no dia 11/12.
    expect(
      displayBinoTitle({ ...chat, createdAt: new Date(2026, 11, 11, 12).toISOString() }),
    ).toBe("Conversa de 11/12, 12:00");
    const withSubject: typeof chat = {
      ...chat,
      messages: [
        ...chat.messages,
        { id: "m2", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:01:00.000Z" },
      ],
    };
    expect(displayBinoTitle(withSubject)).toBe("Tem blitz na BR-101?");
    expect(formatBinoDate(new Date(2026, 11, 11, 12).toISOString())).toBe("11/12");
  });

  it("saudação sozinha não vira título; assunto real vence", () => {
    expect(isBinoGreetingOnly("Opa eai")).toBe(true);
    expect(isBinoGreetingOnly("Blz")).toBe(true);
    expect(isBinoGreetingOnly("Opa, tem blitz?")).toBe(false);
    expect(isBinoGreetingOnly("300")).toBe(false);
    const chat = createBinoConversation();
    const withGreeting = {
      ...chat,
      title: "Opa eai",
      messages: [
        { id: "m1", role: "user" as const, text: "Opa eai", createdAt: "2026-12-11T00:00:00.000Z" },
        { id: "m2", role: "user" as const, text: "Lança 300 de diesel", createdAt: "2026-12-11T00:01:00.000Z" },
      ],
    };
    expect(displayBinoTitle(withGreeting)).toBe("Lança 300 de diesel");
    expect(formatBinoWhen(new Date(2026, 11, 15, 14, 32).toISOString(), new Date(2026, 11, 15, 18))).toBe("Hoje, 14:32");
    expect(formatBinoListDate(new Date(2026, 11, 15, 14, 32).toISOString(), new Date(2026, 11, 15, 18))).toBe("14:32");
    expect(formatBinoListDate(new Date(2026, 11, 14, 14, 32).toISOString(), new Date(2026, 11, 15, 18))).toBe("Ontem");
    expect(formatBinoListDate(new Date(2026, 11, 11, 14, 32).toISOString(), new Date(2026, 11, 15, 18))).toBe("11/12");
  });

  it("data ou hora inválida não quebra o título nem a lista", () => {
    expect(formatBinoDate("não-é-data")).toBe("");
    expect(formatBinoTime("não-é-data")).toBe("");
    expect(formatBinoTime("2026-12-11T00:00:00.000Z")).toMatch(/^\d{2}:\d{2}$/);
  });

  it("sorteia 3 sugestões sem repetir as 3 anteriores", () => {
    expect(BINO_SUGGESTIONS.length).toBeGreaterThanOrEqual(18);
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      const first = drawBinoSuggestions();
      expect(first.map((suggestion) => suggestion.label)).toEqual(
        BINO_SUGGESTIONS.slice(0, 3).map((suggestion) => suggestion.label),
      );
      const second = drawBinoSuggestions(first.map((suggestion) => suggestion.label));
      expect(second.map((suggestion) => suggestion.label)).toEqual(
        BINO_SUGGESTIONS.slice(3, 6).map((suggestion) => suggestion.label),
      );
      const labels = [...first, ...second].map((suggestion) => suggestion.label);
      expect(new Set(labels).size).toBe(6);
    } finally {
      random.mockRestore();
    }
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
    // Busca por id: a lista é ordenada por atualização, e renomear muda a
    // hora — a posição pode variar quando tudo acontece no mesmo milissegundo.
    const renamed = () =>
      listBinoConversations("conta-a").find((chat) => chat.id === chatA.id);
    expect(renamed()?.title).toBe("Blitz na 101");
    renameBinoConversation("conta-a", chatA.id, "   ");
    expect(renamed()?.title).toBe("Blitz na 101");
    deleteBinoConversation("conta-a", chatA.id);
    expect(listBinoConversations("conta-a")).toEqual([chatB]);
  });

  it("sem espaço, descarta só o áudio e salva o texto, avisando quem chamou", () => {
    const chat = createBinoConversation({
      id: "m1",
      role: "user",
      text: "[Áudio]",
      audioUrl: "data:audio/webm;base64,AAAA",
      audioDurationSeconds: 12,
      createdAt: "2026-12-11T00:00:00.000Z",
    });
    const originalSetItem = Storage.prototype.setItem;
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation((key: string, value: string) => {
        // Simula a cota do celular estourando por causa do áudio em base64.
        if (value.includes("data:audio")) throw new Error("QuotaExceededError");
        return originalSetItem.call(localStorage, key, value);
      });
    try {
      expect(saveBinoConversations("conta-a", [chat])).toEqual({
        ok: true,
        audioDropped: true,
        imageDropped: false,
      });
      const saved = listBinoConversations("conta-a");
      expect(saved).toHaveLength(1);
      expect(saved[0].messages[0].text).toBe("[Áudio]");
      expect(saved[0].messages[0].audioUrl).toBeUndefined();
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it("sem espaço nem para o texto, avisa que não salvou nada", () => {
    const chat = createBinoConversation({
      id: "m1",
      role: "user",
      text: "Tem blitz?",
      audioUrl: "data:audio/webm;base64,AAAA",
      createdAt: "2026-12-11T00:00:00.000Z",
    });
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });
    try {
      expect(saveBinoConversations("conta-a", [chat])).toEqual({
        ok: false,
        audioDropped: true,
        imageDropped: false,
      });
      expect(listBinoConversations("conta-a")).toEqual([]);
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it("com espaço, o áudio curto continua salvo junto com o texto", () => {
    const chat = createBinoConversation({
      id: "m1",
      role: "user",
      text: "[Áudio]",
      audioUrl: "data:audio/webm;base64,AAAA",
      audioDurationSeconds: 12,
      createdAt: "2026-12-11T00:00:00.000Z",
    });
    expect(saveBinoConversations("conta-a", [chat])).toEqual({
      ok: true,
      audioDropped: false,
      imageDropped: false,
    });
    expect(listBinoConversations("conta-a")[0].messages[0].audioUrl).toBe(
      "data:audio/webm;base64,AAAA",
    );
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

  it("limite diário fica gravado como só-manual na fila", () => {
    queueBinoMessageForChat("conta-a", "chat-1", "Pergunta", undefined, "m-1");
    const [item] = listPendingBinoMessages("conta-a");
    expect(markPendingBinoMessageManualOnly("conta-a", item)).toBe(true);
    expect(listPendingBinoMessages("conta-a")[0].manualOnly).toBe(true);
  });

  it("limpa só a fila da conversa apagada e lista as pendentes", () => {
    queueBinoMessageForChat("conta-a", "chat-1", "Tem blitz na BR-101?");
    queueBinoMessageForChat("conta-a", "chat-2", "Quanto sobra?");
    // Item sujo no armazenamento não entra na lista de pendentes.
    const raw = JSON.parse(
      localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
    ) as unknown[];
    raw.push("texto solto");
    localStorage.setItem("bino-chat-pendentes-v2:conta-a", JSON.stringify(raw));

    const listed = listPendingBinoMessages("conta-a");
    expect(listed).toEqual([
      {
        conversationId: "chat-1",
        text: "Tem blitz na BR-101?",
        queueId: expect.any(String),
      },
      {
        conversationId: "chat-2",
        text: "Quanto sobra?",
        queueId: expect.any(String),
      },
    ]);
    // Identidade legada é estável entre leituras.
    expect(listPendingBinoMessages("conta-a").map((item) => item.queueId)).toEqual(
      listed.map((item) => item.queueId),
    );
    clearPendingBinoMessagesForChat("conta-a", "chat-1");
    expect(readPendingBinoMessagesForChat("conta-a", "chat-1")).toEqual([]);
    expect(readPendingBinoMessagesForChat("conta-a", "chat-2")).toEqual([
      "Quanto sobra?",
    ]);
  });

  it("histórico corrompido no celular não quebra a leitura", () => {
    localStorage.setItem("bino-chats:v1:conta-a", "{json quebrado");
    expect(listBinoConversations("conta-a")).toEqual([]);
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify({ nao: "lista" }));
    expect(listBinoConversations("conta-a")).toEqual([]);
  });

  it("armazenamento indisponível não quebra a saudação", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("acesso negado");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("sem espaço");
    });
    expect(hasUsedBinoBefore("conta-a")).toBe(false);
    expect(() => markBinoAsUsed("conta-a")).not.toThrow();
    vi.restoreAllMocks();
  });
});

describe("chamada ao Bino (função bino)", () => {
  beforeEach(() => {
    localStorage.clear();
    invokeMock.mockReset();
  });

  it("devolve a resposta da função, sem espaço sobrando", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: true, reply: "  Pode deixar, parceiro.  " },
      error: null,
    });
    await expect(callBinoChat("Esse frete vale a pena?", [])).resolves.toBe(
      "Pode deixar, parceiro.",
    );
    expect(invokeMock).toHaveBeenCalledWith("bino", {
      body: { role: "chat", text: "Esse frete vale a pena?", history: [] },
    });
  });

  it("quando a regra segura o texto, devolve o motivo em português", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: true, decision: "hold", reason: "Isso vai para revisão." },
      error: null,
    });
    await expect(callBinoChat("Aprova meu anúncio?", [])).resolves.toBe(
      "Isso vai para revisão.",
    );
    invokeMock.mockResolvedValue({
      data: { ok: true, decision: "reject" },
      error: null,
    });
    await expect(callBinoChat("Pix dobrado é legítimo?", [])).resolves.toBe(
      "Não consegui responder isso agora.",
    );
  });

  it("quando a função devolve erro, vira frase simples com o código guardado", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: false, reason: "Limite do dia.", reasonCode: "limite_diario" },
      error: null,
    });
    await expect(callBinoChat("Oi", [])).rejects.toMatchObject({
      name: "BinoChatError",
      message: "Você já falou bastante comigo hoje. Amanhã a gente continua.",
      reasonCode: "limite_diario",
    });
    expect(new BinoChatError("teste", "codigo")).toMatchObject({
      name: "BinoChatError",
      reasonCode: "codigo",
    });
  });

  it("resposta vazia da função vira erro simples", async () => {
    invokeMock.mockResolvedValue({ data: { ok: true, reply: "   " }, error: null });
    await expect(callBinoChat("Oi", [])).rejects.toMatchObject({
      name: "BinoChatError",
      message: "Não consegui te responder agora. Tenta de novo em alguns minutos.",
    });
  });

  it("falha de rede com código no contexto usa o código para traduzir", async () => {
    const authError = Object.assign(
      new Error("Edge Function returned a non-2xx status code"),
      { context: { json: () => Promise.resolve({ reasonCode: "limite_diario" }) } },
    );
    invokeMock.mockResolvedValue({ data: null, error: authError });
    await expect(callBinoChat("Oi", [])).rejects.toMatchObject({
      message: "Você já falou bastante comigo hoje. Amanhã a gente continua.",
      reasonCode: "limite_diario",
    });
  });

  it("falha sem código no contexto vira erro simples sem código", async () => {
    const networkError = Object.assign(new Error("Failed to fetch"), {
      context: { json: () => Promise.reject(new Error("sem corpo")) },
    });
    invokeMock.mockResolvedValue({ data: null, error: networkError });
    await expect(callBinoChat("Oi", [])).rejects.toMatchObject({
      message: expect.stringContaining("Sem sinal"),
      reasonCode: undefined,
    });
    invokeMock.mockRejectedValue(new Error("caiu a conexão"));
    await expect(callBinoChat("Oi", [])).rejects.toMatchObject({
      name: "BinoChatError",
      reasonCode: undefined,
    });
  });

  it("FunctionsFetchError do SDK vira aviso de fila offline", async () => {
    const fetchError = Object.assign(
      new Error("Failed to send a request to the Edge Function"),
      { name: "FunctionsFetchError" },
    );
    invokeMock.mockResolvedValue({ data: null, error: fetchError });
    await expect(callBinoChat("Oi", [])).rejects.toMatchObject({
      message: expect.stringContaining("Sem sinal"),
    });
  });
});

describe("áudio do Bino (função bino)", () => {
  beforeEach(() => {
    localStorage.clear();
    invokeMock.mockReset();
  });

  it("envia o áudio e devolve a resposta com a transcrição", async () => {
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        reply: "Tem sim, no km 120.",
        transcript: "Tem blitz na BR-101?",
      },
      error: null,
    });
    await expect(
      callBinoAudio({ data: "AAAA", mimeType: "audio/webm" }, []),
    ).resolves.toEqual({
      reply: "Tem sim, no km 120.",
      transcript: "Tem blitz na BR-101?",
    });
    expect(invokeMock).toHaveBeenCalledWith("bino", {
      body: {
        role: "chat",
        audio: { data: "AAAA", mimeType: "audio/webm" },
        history: [],
      },
    });
  });

  it("áudio segurado pela regra devolve o motivo e a transcrição", async () => {
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        decision: "reject",
        reason: "Parece golpe.",
        transcript: "Pix dobrado, deposita aí",
      },
      error: null,
    });
    await expect(
      callBinoAudio({ data: "AAAA", mimeType: "audio/mp4" }, []),
    ).resolves.toEqual({
      reply: "Parece golpe.",
      transcript: "Pix dobrado, deposita aí",
    });
  });

  it("sem fala no áudio vira erro simples com o código guardado", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: false, reason: "sem fala", reasonCode: "audio_sem_fala" },
      error: null,
    });
    await expect(
      callBinoAudio({ data: "AAAA", mimeType: "audio/webm" }, []),
    ).rejects.toMatchObject({
      name: "BinoChatError",
      message: "Não ouvi fala nesse áudio. Grava de novo, falando perto do celular.",
      reasonCode: "audio_sem_fala",
    });
  });

  it("áudio guardado sem sinal fica na fila com o áudio junto", () => {
    queueBinoMessageForChat("conta-a", "chat-1", "[Áudio]", {
      data: "AAAA",
      mimeType: "audio/webm",
    });
    expect(listPendingBinoMessages("conta-a")).toEqual([
      {
        conversationId: "chat-1",
        text: "[Áudio]",
        audio: { data: "AAAA", mimeType: "audio/webm" },
        queueId: expect.any(String),
      },
    ]);
    // Apagar a conversa apaga a fila dela — e o áudio junto.
    clearPendingBinoMessagesForChat("conta-a", "chat-1");
    expect(listPendingBinoMessages("conta-a")).toEqual([]);
  });

  it("fila cheia: guardar devolve false em vez de fingir que guardou", () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.includes("pendentes-v2")) throw new Error("QuotaExceededError");
      return original.call(this, key, value);
    };
    try {
      expect(
        queueBinoMessageForChat("conta-a", "chat-1", "[Áudio]", {
          data: "AAAA",
          mimeType: "audio/webm",
        }, "m1"),
      ).toBe(false);
    } finally {
      Storage.prototype.setItem = original;
    }
    expect(listPendingBinoMessages("conta-a")).toEqual([]);
  });

  it("tirar da fila só o enviado preserva o que entrou durante o envio", () => {
    queueBinoMessageForChat("conta-a", "chat-1", "[Áudio]", {
      data: "AAAA",
      mimeType: "audio/webm",
    }, "m1");
    // Pergunta guardada enquanto a primeira estava na rede.
    queueBinoMessageForChat("conta-a", "chat-1", "E o pedágio?", undefined, "m2");
    removePendingBinoMessage("conta-a", {
      conversationId: "chat-1",
      text: "[Áudio]",
      audio: { data: "AAAA", mimeType: "audio/webm" },
      messageId: "m1",
    });
    expect(listPendingBinoMessages("conta-a")).toEqual([
      { conversationId: "chat-1", text: "E o pedágio?", messageId: "m2" },
    ]);
  });

  it("envio que falhou volta para a fila antes do guardado durante a chamada", () => {
    queueBinoMessageForChat("conta-a", "chat-1", "Antiga", undefined, "m-antiga");
    const before = new Set(["m-antiga"]);
    queueBinoMessageForChat("conta-a", "chat-1", "B", undefined, "m-b");
    queueBinoMessageForChat("conta-a", "chat-1", "A", undefined, "m-a", {
      queuedBeforeMessageIds: before,
    });
    expect(listPendingBinoMessages("conta-a").map((item) => item.text)).toEqual([
      "Antiga",
      "A",
      "B",
    ]);
  });

  it("remover da fila devolve false quando a escrita falha", () => {
    queueBinoMessageForChat("conta-a", "chat-1", "Oi", undefined, "m1");
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.includes("pendentes-v2")) throw new Error("QuotaExceededError");
      return original.call(this, key, value);
    };
    try {
      expect(
        removePendingBinoMessage("conta-a", {
          conversationId: "chat-1",
          text: "Oi",
          messageId: "m1",
        }),
      ).toBe(false);
    } finally {
      Storage.prototype.setItem = original;
    }
    // O item continua lá: quem drena precisa parar, não reenviar.
    expect(listPendingBinoMessages("conta-a")).toHaveLength(1);
  });

  it("histórico mantém '[Áudio]' digitado e tira só o placeholder", () => {
    const history = historyForBino([
      { id: "1", role: "user", text: "[Áudio]", createdAt: "2026-12-12T00:00:00.000Z" },
      {
        id: "2",
        role: "user",
        text: "[Áudio]",
        audioUrl: "data:audio/webm;base64,AAAA",
        createdAt: "2026-12-12T00:01:00.000Z",
      },
      {
        // Áudio maior salvo sem audioUrl: placeholder pela duração.
        id: "3",
        role: "user",
        text: "[Áudio]",
        audioDurationSeconds: 12,
        createdAt: "2026-12-12T00:02:00.000Z",
      },
    ]);
    expect(history).toEqual([{ role: "user", text: "[Áudio]" }]);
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
      { id: "1", role: "bino", text: "Opa, e aí?", createdAt: "2026-12-10T00:00:00.000Z" },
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

describe("lançamento com confirmação do Bino", () => {
  const proposal: BinoProposal = {
    kind: "despesa",
    idempotencyKey: "22222222-2222-4222-8222-222222222222",
    tripId: "11111111-1111-4111-8111-111111111111",
    tripLabel: "Osório → São Paulo",
    value: 85,
    category: "alimentacao",
    categoryLabel: "Alimentação",
    description: "Almoço no posto",
    date: "2026-12-15",
  };

  beforeEach(() => {
    localStorage.clear();
    invokeMock.mockReset();
  });

  it("devolve a proposta válida junto da resposta, sem campo estranho", async () => {
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        reply: "Montei a despesa pra ti.",
        proposal: { ...proposal, campoEstranho: "sai fora" },
      },
      error: null,
    });
    await expect(
      callBinoChatWithProposal("Gastei 85 no almoço", []),
    ).resolves.toEqual({ reply: "Montei a despesa pra ti.", proposal });
    // O caminho antigo continua devolvendo só o texto.
    await expect(callBinoChat("Gastei 85 no almoço", [])).resolves.toBe(
      "Montei a despesa pra ti.",
    );
  });

  it("proposta inválida é ignorada e nunca quebra o chat", async () => {
    const invalidas: unknown[] = [
      null,
      "despesa",
      { ...proposal, kind: "pix" },
      { ...proposal, value: 0 },
      { ...proposal, value: -10 },
      { ...proposal, value: Number.NaN },
      { ...proposal, value: "85" },
      { ...proposal, tripId: "" },
      { ...proposal, idempotencyKey: 42 },
      { ...proposal, date: "15/12/2026" },
      { ...proposal, date: "2026-02-31" },
      // Alinhado ao servidor: data só YYYY-MM-DD de calendário,
      // valor até 1 milhão e sem arredondar pra zero, UUIDs de
      // verdade e litros dentro do limite.
      { ...proposal, date: "2026-02-30" },
      { ...proposal, date: "2026-12-15T08:30:00.000Z" },
      { ...proposal, value: 1_000_001 },
      { ...proposal, value: 0.001 },
      { ...proposal, idempotencyKey: "lanc-1" },
      { ...proposal, tripId: "viagem-1" },
      { ...proposal, kind: "abastecimento", liters: 10_001 },
      { ...proposal, kind: "abastecimento", liters: 0.001 },
      { ...proposal, kind: "abastecimento", liters: "120" },
    ];
    for (const invalida of invalidas) {
      expect(parseBinoProposal(invalida)).toBeUndefined();
      invokeMock.mockResolvedValue({
        data: { ok: true, reply: "Beleza.", proposal: invalida },
        error: null,
      });
      await expect(callBinoChatWithProposal("Oi", [])).resolves.toEqual({
        reply: "Beleza.",
      });
    }
  });

  it("litros dentro do limite ficam; fora dele a proposta some", () => {
    expect(
      parseBinoProposal({
        kind: "abastecimento",
        idempotencyKey: "33333333-3333-4333-8333-333333333333",
        tripId: "11111111-1111-4111-8111-111111111111",
        tripLabel: "Osório → São Paulo",
        value: 742.8,
        station: "Posto Renascença",
        liters: 120,
        date: "2026-12-15",
      }),
    ).toEqual({
      kind: "abastecimento",
      idempotencyKey: "33333333-3333-4333-8333-333333333333",
      tripId: "11111111-1111-4111-8111-111111111111",
      tripLabel: "Osório → São Paulo",
      value: 742.8,
      station: "Posto Renascença",
      liters: 120,
      date: "2026-12-15",
    });
    // No teto do servidor passa; acima, some em vez de falhar sempre.
    expect(
      parseBinoProposal({ ...proposal, value: 1_000_000 }),
    ).toMatchObject({ value: 1_000_000 });
  });

  it("áudio também devolve a proposta; regra que segura não traz cartão", async () => {
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        reply: "Montei pra ti.",
        transcript: "Gastei 85 no almoço",
        proposal,
      },
      error: null,
    });
    await expect(
      callBinoAudio({ data: "AAAA", mimeType: "audio/webm" }, []),
    ).resolves.toEqual({
      reply: "Montei pra ti.",
      transcript: "Gastei 85 no almoço",
      proposal,
    });

    invokeMock.mockResolvedValue({
      data: { ok: true, decision: "hold", reason: "Isso vai para revisão.", proposal },
      error: null,
    });
    await expect(callBinoChatWithProposal("Oi", [])).resolves.toEqual({
      reply: "Isso vai para revisão.",
    });
  });

  it("confirmar chama a função com a proposta e devolve o registro", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: true, record: { table: "expenses", id: "exp-1" } },
      error: null,
    });
    await expect(confirmBinoProposal(proposal)).resolves.toEqual({
      record: { table: "expenses", id: "exp-1" },
      alreadySaved: false,
    });
    expect(invokeMock).toHaveBeenCalledWith("bino", {
      body: { action: "confirmar_lancamento", proposal },
    });

    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        record: { table: "expenses", id: "exp-1" },
        alreadySaved: true,
      },
      error: null,
    });
    await expect(confirmBinoProposal(proposal)).resolves.toMatchObject({
      alreadySaved: true,
    });
  });

  it("desfazer chama a função com o registro guardado", async () => {
    invokeMock.mockResolvedValue({ data: { ok: true }, error: null });
    await expect(
      undoBinoRecord({ table: "expenses", id: "exp-1" }),
    ).resolves.toBeUndefined();
    expect(invokeMock).toHaveBeenCalledWith("bino", {
      body: {
        action: "desfazer_lancamento",
        record: { table: "expenses", id: "exp-1" },
      },
    });
  });

  it("erro ao confirmar/desfazer vira frase simples, nunca técnica", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: false, reason: "constraint violation 23505", reasonCode: "erro_interno" },
      error: null,
    });
    // Falha depois do envio é resultado desconhecido: nunca afirma
    // que não lançou/não desfez.
    await expect(confirmBinoProposal(proposal)).rejects.toMatchObject({
      name: "BinoChatError",
      message: expect.stringContaining("Não sei se esse lançamento chegou"),
    });
    await expect(undoBinoRecord({ table: "expenses", id: "exp-1" })).rejects.toMatchObject({
      message: expect.stringContaining("Não sei se desfiz"),
    });

    // Resposta sem registro não finge que lançou.
    invokeMock.mockResolvedValue({ data: { ok: true }, error: null });
    await expect(confirmBinoProposal(proposal)).rejects.toMatchObject({
      message: expect.stringContaining("não lança duas vezes"),
    });
  });

  it("rede caindo depois do envio é resultado desconhecido, sem afirmar que não lançou", async () => {
    const fetchError = Object.assign(
      new Error("Failed to send a request to the Edge Function"),
      { name: "FunctionsFetchError" },
    );
    invokeMock.mockResolvedValue({ data: null, error: fetchError });
    const confirmError = await confirmBinoProposal(proposal).catch(
      (error_: unknown) => error_,
    );
    expect((confirmError as BinoChatError).message).toContain(
      "Não sei se esse lançamento chegou",
    );
    expect((confirmError as BinoChatError).message).not.toContain(
      "não lancei nada",
    );
    expect(isUncertainBinoProposalError(confirmError)).toBe(true);

    const undoError = await undoBinoRecord({ table: "expenses", id: "exp-1" })
      .catch((error_: unknown) => error_);
    expect((undoError as BinoChatError).message).toContain("não sei se desfiz");
    expect((undoError as BinoChatError).message).not.toContain(
      "não desfiz nada",
    );
    expect(isUncertainBinoProposalError(undoError)).toBe(true);

    // Recusa definitiva e falta de login são resposta do servidor:
    // nada foi lançado, resultado não é desconhecido.
    expect(
      isUncertainBinoProposalError(
        new BinoChatError("x", "viagem_encerrada"),
      ),
    ).toBe(false);
    expect(
      isUncertainBinoProposalError(new BinoChatError("x", "nao_autenticado")),
    ).toBe(false);
  });

  it("cartão guardado volta da conversa; salvando preso vira erro seguro", () => {
    const chat = createBinoConversation({
      id: "m1",
      role: "user",
      text: "Gastei 85 no almoço",
      createdAt: "2026-12-15T00:00:00.000Z",
    });
    chat.messages.push(
      {
        id: "m2",
        role: "bino",
        text: "Montei pra ti.",
        createdAt: "2026-12-15T00:01:00.000Z",
        proposal,
        proposalStatus: "salvo",
        savedRecord: { table: "expenses", id: "exp-1" },
      },
      {
        id: "m3",
        role: "bino",
        text: "E esse outro?",
        createdAt: "2026-12-15T00:02:00.000Z",
        proposal: { ...proposal, idempotencyKey: "44444444-4444-4444-8444-444444444444" },
        proposalStatus: "salvando",
      },
      {
        id: "m4",
        role: "bino",
        text: "Cartão torto guardado",
        createdAt: "2026-12-15T00:03:00.000Z",
        proposal: { ...proposal, value: -1 },
        proposalStatus: "pendente",
      },
      {
        id: "m5",
        role: "bino",
        text: "Resultado desconhecido guardado",
        createdAt: "2026-12-15T00:04:00.000Z",
        proposal: {
          ...proposal,
          idempotencyKey: "66666666-6666-4666-8666-666666666666",
        },
        proposalStatus: "erro",
        proposalUncertain: true,
        proposalError: "Não sei se esse lançamento chegou.",
      },
    );
    saveBinoConversations("conta-a", [chat]);
    const [saved] = listBinoConversations("conta-a");
    expect(saved.messages[1]).toMatchObject({
      proposal,
      proposalStatus: "salvo",
      savedRecord: { table: "expenses", id: "exp-1" },
    });
    expect(saved.messages[2].proposalStatus).toBe("erro");
    expect(saved.messages[2].proposalUncertain).toBe(true);
    expect(saved.messages[2].proposalError).toContain("não lança duas vezes");
    // Cartão restaurado inválido some em vez de falhar sempre.
    expect(saved.messages[3].proposal).toBeUndefined();
    expect(saved.messages[3].proposalStatus).toBeUndefined();
    // Desconhecido continua desconhecido ao reabrir.
    expect(saved.messages[4].proposalStatus).toBe("erro");
    expect(saved.messages[4].proposalUncertain).toBe(true);
  });
});

describe("revisores PR #312: recusa definitiva, desfazer idempotente e conversa torta", () => {
  const proposal: BinoProposal = {
    kind: "despesa",
    idempotencyKey: "55555555-5555-4555-8555-555555555555",
    tripId: "11111111-1111-4111-8111-111111111111",
    tripLabel: "Osório → São Paulo",
    value: 85,
    category: "alimentacao",
    categoryLabel: "Alimentação",
    date: "2026-12-15",
  };

  beforeEach(() => {
    localStorage.clear();
    invokeMock.mockReset();
  });

  it("recusa definitiva mostra o motivo em frase própria, sem erro genérico", async () => {
    const casos: Array<[string, RegExp]> = [
      ["viagem_encerrada", /viagem já foi encerrada/i],
      ["viagem_nao_encontrada", /Não achei essa viagem/i],
      ["valor_invalido", /valor não serve pra lançar/i],
      ["categoria_invalida", /categoria não existe no app/i],
      // Compartilhado com a habilidade: aqui a frase é do lançamento.
      ["dados_invalidos", /Não consegui salvar esse lançamento com esses dados/i],
    ];
    for (const [reasonCode, frase] of casos) {
      invokeMock.mockResolvedValue({
        data: { ok: false, reason: "detalhe interno", reasonCode },
        error: null,
      });
      const erro = await confirmBinoProposal(proposal).catch(
        (error_: unknown) => error_,
      );
      expect(erro).toBeInstanceOf(BinoChatError);
      expect((erro as BinoChatError).message).toMatch(frase);
      expect((erro as BinoChatError).message).not.toMatch(/Tenta de novo em alguns minutos/);
      expect(isDefinitiveBinoProposalError(erro)).toBe(true);
    }
    // Erro passageiro não é definitivo: retry continua fazendo sentido.
    invokeMock.mockResolvedValue({
      data: { ok: false, reason: "x", reasonCode: "falha_ao_salvar" },
      error: null,
    });
    const passageiro = await confirmBinoProposal(proposal).catch(
      (error_: unknown) => error_,
    );
    expect(isDefinitiveBinoProposalError(passageiro)).toBe(false);
  });

  it("desfazer registro que já não existe é sucesso, não erro preso", async () => {
    // Servidor antigo devolvia 404 registro_nao_encontrado.
    invokeMock.mockResolvedValue({
      data: { ok: false, reason: "não achei", reasonCode: "registro_nao_encontrado" },
      error: null,
    });
    await expect(
      undoBinoRecord({ table: "expenses", id: "exp-1" }),
    ).resolves.toBeUndefined();
    // Servidor novo devolve ok com alreadyUndone.
    invokeMock.mockResolvedValue({
      data: { ok: true, alreadyUndone: true },
      error: null,
    });
    await expect(
      undoBinoRecord({ table: "expenses", id: "exp-1" }),
    ).resolves.toBeUndefined();
  });

  it("mensagem null ou não-objeto guardada não quebra as conversas", () => {
    localStorage.setItem(
      "bino-chats:v1:conta-a",
      JSON.stringify([
        {
          id: "chat-1",
          title: "Teste",
          createdAt: "2026-12-15T00:00:00.000Z",
          updatedAt: "2026-12-15T00:01:00.000Z",
          messages: [
            null,
            "texto solto",
            42,
            { id: "m1", role: "user", text: "Oi", createdAt: "2026-12-15T00:00:00.000Z" },
            {
              id: "m2",
              role: "bino",
              text: "Não lancei.",
              createdAt: "2026-12-15T00:01:00.000Z",
              proposal,
              proposalStatus: "recusado",
              proposalError: "Essa viagem já foi encerrada, então não lancei nada nela.",
            },
          ],
        },
      ]),
    );
    const [chat] = listBinoConversations("conta-a");
    expect(chat.messages).toHaveLength(2);
    expect(chat.messages[1]).toMatchObject({
      proposalStatus: "recusado",
      proposalError: expect.stringContaining("viagem já foi encerrada"),
    });
  });
});

describe("foto do Bino (função bino)", () => {
  beforeEach(() => {
    localStorage.clear();
    invokeMock.mockReset();
  });

  it("manda foto com legenda no contrato combinado e devolve a resposta", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: true, reply: "Vi a nota: foram 180 litros." },
      error: null,
    });
    const result = await callBinoImage(
      { data: "AAAA", mimeType: "image/jpeg" },
      "Quanto foi esse diesel?",
      [{ role: "bino", text: "Opa, e aí?" }],
    );
    expect(result.reply).toContain("180 litros");
    expect(invokeMock).toHaveBeenCalledWith("bino", {
      body: {
        role: "chat",
        message: "Quanto foi esse diesel?",
        image: { data: "AAAA", mimeType: "image/jpeg" },
        history: [{ role: "bino", text: "Opa, e aí?" }],
      },
      signal: undefined,
    });
  });

  it("sem legenda, não manda message vazia", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: true, reply: "Olhei a foto." },
      error: null,
    });
    await callBinoImage({ data: "AAAA", mimeType: "image/png" }, "  ", []);
    const body = invokeMock.mock.calls[0][1].body as Record<string, unknown>;
    expect(body).not.toHaveProperty("message");
    expect(body.image).toEqual({ data: "AAAA", mimeType: "image/png" });
  });

  it("foto torta nem chama a função e erro imagem_* vira pt-BR", async () => {
    await expect(
      callBinoImage(
        { data: "não é base64!", mimeType: "image/jpeg" },
        undefined,
        [],
      ),
    ).rejects.toMatchObject({ reasonCode: "imagem_invalida" });
    expect(invokeMock).not.toHaveBeenCalled();

    invokeMock.mockResolvedValue({
      data: { ok: false, reasonCode: "imagem_muito_grande" },
      error: null,
    });
    await expect(
      callBinoImage({ data: "AAAA", mimeType: "image/webp" }, undefined, []),
    ).rejects.toThrow(/grande demais pra mim/);
  });

  it("fila offline guarda a foto com a legenda e apagar a conversa apaga os dois", () => {
    queueBinoMessageForChat("conta-a", "chat-1", "Olha esse painel", undefined, "m1", {
      image: { data: "AAAA", mimeType: "image/jpeg" },
    });
    expect(listPendingBinoMessages("conta-a")).toEqual([
      expect.objectContaining({
        conversationId: "chat-1",
        text: "Olha esse painel",
        image: { data: "AAAA", mimeType: "image/jpeg" },
      }),
    ]);
    deleteBinoConversation("conta-a", "chat-1");
    expect(listPendingBinoMessages("conta-a")).toEqual([]);
  });

  it("sem espaço, solta a foto e mantém legenda e resposta, avisando", () => {
    const chat = createBinoConversation({
      id: "m1",
      role: "user",
      text: "Olha esse painel",
      imageUrl: "data:image/jpeg;base64,AAAA",
      imageAttached: true,
      createdAt: "2026-12-11T00:00:00.000Z",
    });
    chat.messages.push({
      id: "m2",
      role: "bino",
      text: "A luz do óleo tá acesa.",
      createdAt: "2026-12-11T00:01:00.000Z",
    });
    const originalSetItem = Storage.prototype.setItem;
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation((key: string, value: string) => {
        if (value.includes("data:image")) throw new Error("QuotaExceededError");
        return originalSetItem.call(localStorage, key, value);
      });
    try {
      expect(saveBinoConversations("conta-a", [chat])).toEqual({
        ok: true,
        audioDropped: false,
        imageDropped: true,
      });
      const saved = listBinoConversations("conta-a");
      expect(saved[0].messages[0].text).toBe("Olha esse painel");
      expect(saved[0].messages[0].imageUrl).toBeUndefined();
      expect(saved[0].messages[0].imageAttached).toBe(true);
      expect(saved[0].messages[1].text).toContain("luz do óleo");
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it("com espaço, a foto comprimida continua guardada na conversa", () => {
    const chat = createBinoConversation({
      id: "m1",
      role: "user",
      text: "[Foto]",
      imageUrl: "data:image/jpeg;base64,AAAA",
      imageAttached: true,
      createdAt: "2026-12-11T00:00:00.000Z",
    });
    expect(saveBinoConversations("conta-a", [chat])).toEqual({
      ok: true,
      audioDropped: false,
      imageDropped: false,
    });
    const saved = listBinoConversations("conta-a");
    expect(saved[0].messages[0].imageUrl).toBe("data:image/jpeg;base64,AAAA");
    expect(displayBinoTitle({ ...saved[0], title: "Conversa nova" })).toBe("Foto");
  });

  it("foto guardada torta é descartada ao reler, sem quebrar a conversa", () => {
    localStorage.setItem(
      "bino-chats:v1:conta-a",
      JSON.stringify([
        {
          id: "chat-1",
          title: "Foto",
          createdAt: "2026-12-11T00:00:00.000Z",
          updatedAt: "2026-12-11T00:00:00.000Z",
          messages: [
            {
              id: "m1",
              role: "user",
              text: "[Foto]",
              imageUrl: "https://exemplo.com/foto.jpg",
              imageAttached: true,
              createdAt: "2026-12-11T00:00:00.000Z",
            },
          ],
        },
      ]),
    );
    const saved = listBinoConversations("conta-a");
    expect(saved[0].messages[0].imageUrl).toBeUndefined();
    expect(saved[0].messages[0].imageAttached).toBe(true);
  });

  it("histórico leva a legenda e nunca o placeholder da foto", () => {
    const history = historyForBino([
      {
        id: "m1",
        role: "user",
        text: "[Foto]",
        imageAttached: true,
        createdAt: "2026-12-11T00:00:00.000Z",
      },
      {
        id: "m2",
        role: "user",
        text: "E esse painel aqui?",
        imageAttached: true,
        createdAt: "2026-12-11T00:01:00.000Z",
      },
      {
        id: "m3",
        role: "user",
        text: "[Foto]",
        createdAt: "2026-12-11T00:02:00.000Z",
      },
    ]);
    expect(history).toEqual([
      { role: "user", text: "E esse painel aqui?" },
      { role: "user", text: "[Foto]" },
    ]);
  });

  it("reduz o lado maior para 1280px mantendo a proporção", () => {
    expect(scaledImageDimensions(4000, 3000)).toEqual({ width: 1280, height: 960 });
    expect(scaledImageDimensions(3000, 4000)).toEqual({ width: 960, height: 1280 });
    expect(scaledImageDimensions(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("comprime no celular para JPEG abaixo do teto", async () => {
    const close = vi.fn();
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 4000, height: 3000, close }),
    );
    const context = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() };
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => context,
      toBlob: (callback: (blob: Blob | null) => void, type?: string) =>
        callback(new Blob(["foto-comprimida"], { type: type ?? "image/jpeg" })),
    };
    const createElement = vi
      .spyOn(document, "createElement")
      .mockImplementation(((tag: string) =>
        tag === "canvas"
          ? canvas
          : document.createElementNS("http://www.w3.org/1999/xhtml", tag)) as typeof document.createElement);
    try {
      const result = await compressBinoImage(
        new Blob(["original"], { type: "image/jpeg" }),
      );
      expect(result.width).toBe(1280);
      expect(result.height).toBe(960);
      expect(result.payload.mimeType).toBe("image/jpeg");
      expect(result.dataUrl).toMatch(/^data:image\/jpeg;base64,/);
      expect(result.bytes).toBeLessThan(2_000_000);
      expect(close).toHaveBeenCalled();
    } finally {
      createElement.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("arquivo que não é foto e foto absurda são recusados em pt-BR", async () => {
    await expect(
      compressBinoImage(new Blob(["texto"], { type: "text/plain" })),
    ).rejects.toThrow(/não parece uma foto/);
    const huge = new Blob(["x"], { type: "image/jpeg" });
    Object.defineProperty(huge, "size", { value: 40_000_000 });
    await expect(compressBinoImage(huge)).rejects.toThrow(/grande demais pra mim/);
  });
  it("fila marca foto de verdade e '[Foto]' digitado fica sem marcador", () => {
    queueBinoMessageForChat("conta-a", "chat-1", "[Foto]", undefined, "m1", {
      image: { data: "AAAA", mimeType: "image/jpeg" },
    });
    queueBinoMessageForChat("conta-a", "chat-1", "[Foto]", undefined, "m2");
    // Bytes perdidos depois: o marcador sobrevive sem a foto.
    queueBinoMessageForChat("conta-a", "chat-1", "Olha esse painel", undefined, "m3", {
      imageAttached: true,
    });
    const queue = listPendingBinoMessages("conta-a");
    expect(queue[0].imageAttached).toBe(true);
    expect(queue[1].imageAttached).toBeUndefined();
    expect(queue[1].image).toBeUndefined();
    expect(queue[2].imageAttached).toBe(true);
    expect(queue[2].image).toBeUndefined();
  });

  it("regra que segura a foto devolve o motivo; proposta sem texto monta o cartão", async () => {
    invokeMock.mockResolvedValueOnce({
      data: { ok: true, decision: "hold", reason: "Essa foto eu não consigo olhar." },
      error: null,
    });
    await expect(
      callBinoImage({ data: "AAAA", mimeType: "image/jpeg" }, undefined, []),
    ).resolves.toEqual({ reply: "Essa foto eu não consigo olhar." });

    invokeMock.mockResolvedValueOnce({ data: { ok: true, decision: "reject" }, error: null });
    await expect(
      callBinoImage({ data: "AAAA", mimeType: "image/jpeg" }, undefined, []),
    ).resolves.toEqual({ reply: "Não consegui responder isso agora." });

    const proposal = {
      kind: "despesa",
      idempotencyKey: "22222222-2222-4222-8222-222222222222",
      tripId: "11111111-1111-4111-8111-111111111111",
      tripLabel: "Osório → São Paulo",
      value: 85,
      category: "alimentacao",
      categoryLabel: "Alimentação",
      description: "Almoço no posto",
      date: "2026-12-15",
    };
    invokeMock.mockResolvedValueOnce({ data: { ok: true, proposal }, error: null });
    const comCartao = await callBinoImage(
      { data: "AAAA", mimeType: "image/jpeg" },
      "Lança isso pra mim",
      [],
    );
    expect(comCartao.reply).toContain("Ó, montei pra você");
    expect(comCartao.proposal).toEqual(proposal);

    invokeMock.mockResolvedValueOnce({ data: { ok: true, reply: "   " }, error: null });
    await expect(
      callBinoImage({ data: "AAAA", mimeType: "image/jpeg" }, undefined, []),
    ).rejects.toThrow(/Não consegui te responder agora/);
  });

  it("erros imagem_* viram frases simples, um para cada código", () => {
    expect(mapBinoChatError("imagem_muito_grande")).toContain("grande demais");
    expect(mapBinoChatError("imagem_formato_nao_suportado")).toContain("JPG ou PNG");
    expect(mapBinoChatError("imagem_tipo_nao_suportado")).toContain("JPG ou PNG");
    expect(mapBinoChatError("imagem_so_no_chat")).toContain("aqui na nossa conversa");
    expect(mapBinoChatError("imagem_configuracao")).toContain("problema meu aqui");
    expect(mapBinoChatError("imagem_indisponivel")).toContain("Tenta de novo em alguns minutos");
    expect(mapBinoChatError("imagem_invalida")).toContain("bem nítida");
  });

  it("payload da foto guardada só volta se a foto for válida de verdade", () => {
    expect(binoImagePayloadFromDataUrl("data:image/png;base64,AAAA")).toEqual({
      data: "AAAA",
      mimeType: "image/png",
    });
    expect(binoImagePayloadFromDataUrl(undefined)).toBeUndefined();
    expect(binoImagePayloadFromDataUrl("https://exemplo.com/foto.jpg")).toBeUndefined();
    expect(binoImagePayloadFromDataUrl("data:image/gif;base64,AAAA")).toBeUndefined();
    expect(isValidBinoImagePayload({ data: "AAAA", mimeType: "image/webp" })).toBe(true);
    expect(isValidBinoImagePayload({ data: "", mimeType: "image/jpeg" })).toBe(false);
    expect(isValidBinoImagePayload({ data: "não base64!", mimeType: "image/jpeg" })).toBe(false);
    expect(
      isValidBinoImagePayload({
        data: "AAAA",
        mimeType: "image/gif" as "image/jpeg",
      }),
    ).toBe(false);
    expect(isValidBinoImagePayload(undefined)).toBe(false);
    expect(isValidBinoImagePayload(null)).toBe(false);
  });

  it("foto com endereço inválido é solta ao salvar, mantendo o marcador", () => {
    const chat = createBinoConversation({
      id: "m1",
      role: "user",
      text: "[Foto]",
      imageUrl: "blob:https://exemplo.com/123",
      createdAt: "2026-12-11T00:00:00.000Z",
    });
    expect(saveBinoConversations("conta-a", [chat]).ok).toBe(true);
    const saved = listBinoConversations("conta-a");
    expect(saved[0].messages[0].imageUrl).toBeUndefined();
    expect(saved[0].messages[0].imageAttached).toBe(true);
  });

  const mockCanvas = (blob: Blob | null) => {
    const context = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() };
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => context,
      toBlob: (callback: (result: Blob | null) => void, type?: string) =>
        callback(blob ?? new Blob(["foto"], { type: type ?? "image/jpeg" })),
    };
    const spy = vi
      .spyOn(document, "createElement")
      .mockImplementation(((tag: string) =>
        tag === "canvas"
          ? canvas
          : document.createElementNS(
              "http://www.w3.org/1999/xhtml",
              tag,
            )) as typeof document.createElement);
    return { context, spy };
  };

  it("sem createImageBitmap, comprime pelo <img> clássico e revoga o endereço", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockRejectedValue(new Error("sem bitmap")),
    );
    const createObjectURL = vi.fn(() => "blob:foto");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectURL,
    });
    class ImageMock {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = 2560;
      naturalHeight = 1920;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", ImageMock);
    const { context, spy } = mockCanvas(null);
    try {
      const result = await compressBinoImage(
        new Blob(["original"], { type: "image/jpeg" }),
      );
      expect(result.width).toBe(1280);
      expect(result.height).toBe(960);
      expect(context.drawImage).toHaveBeenCalled();
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:foto");
    } finally {
      spy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("foto que nem o bitmap nem o <img> abrem vira erro de formato em pt-BR", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockRejectedValue(new Error("sem bitmap")),
    );
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:foto"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectURL,
    });
    class ImageMock {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = 0;
      naturalHeight = 0;
      set src(_value: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    vi.stubGlobal("Image", ImageMock);
    try {
      await expect(
        compressBinoImage(new Blob(["original"], { type: "image/heic" })),
      ).rejects.toMatchObject({ reasonCode: "imagem_formato_nao_suportado" });
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:foto");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("bitmap sem tamanho é foto inválida e o recurso é fechado", async () => {
    const close = vi.fn();
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 0, height: 0, close }),
    );
    try {
      await expect(
        compressBinoImage(new Blob(["original"], { type: "image/jpeg" })),
      ).rejects.toMatchObject({ reasonCode: "imagem_invalida" });
      expect(close).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("foto que não desce do teto encolhe até desistir com erro de tamanho", async () => {
    const close = vi.fn();
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 4000, height: 3000, close }),
    );
    const huge = new Blob(["foto"], { type: "image/jpeg" });
    Object.defineProperty(huge, "size", { value: 3_000_000 });
    const { context, spy } = mockCanvas(huge);
    try {
      await expect(
        compressBinoImage(new Blob(["original"], { type: "image/jpeg" })),
      ).rejects.toMatchObject({ reasonCode: "imagem_muito_grande" });
      // Tentou várias qualidades/tamanhos antes de desistir.
      expect(context.drawImage.mock.calls.length).toBeGreaterThan(5);
      expect(close).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

});

describe("habilidades do Bino: abrir viagem e resumo da viagem", () => {
  const skill: BinoSkillProposal = {
    name: "abrir_viagem",
    idempotencyKey: "77777777-7777-4777-8777-777777777777",
    vehicleId: "88888888-8888-4888-8888-888888888888",
    vehicleLabel: "1513 truck grade baixa",
  };
  const summary: BinoTripSummary = {
    tripLabel: "Osório → São Paulo",
    freightsCount: 3,
    freightsTotal: 12450,
    commissionsTotal: 2116.5,
    expensesCount: 7,
    expensesTotal: 843.2,
    fuelingsCount: 4,
    fuelingsTotal: 2890.4,
    litersTotal: 462,
    balance: 6599.9,
    averageKmPerLiter: 3.2,
    distanceKm: 1478,
    distanceSource: "rodada",
    personalExpensesTotal: 45,
  };

  beforeEach(() => {
    localStorage.clear();
    invokeMock.mockReset();
  });

  it("habilidade válida passa limpa; torta some sem quebrar o chat", async () => {
    expect(
      parseBinoSkillProposal({ ...skill, campoEstranho: "sai fora" }),
    ).toEqual(skill);
    const invalidas: unknown[] = [
      null,
      "abrir_viagem",
      { ...skill, name: "fechar_viagem" },
      { ...skill, idempotencyKey: "habilidade-1" },
      { ...skill, vehicleId: "caminhao-1" },
      { ...skill, vehicleId: 42 },
      { ...skill, vehicleLabel: "" },
      { ...skill, vehicleLabel: "   " },
    ];
    for (const invalida of invalidas) {
      expect(parseBinoSkillProposal(invalida)).toBeUndefined();
      invokeMock.mockResolvedValue({
        data: { ok: true, reply: "Beleza.", skillProposal: invalida },
        error: null,
      });
      await expect(callBinoChatWithProposal("Abre uma viagem", [])).resolves.toEqual({
        reply: "Beleza.",
      });
    }
  });

  it("habilidade e resumo sem texto ganham fala leve do Bino", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: true, skillProposal: skill },
      error: null,
    });
    await expect(callBinoChatWithProposal("Abre uma viagem", [])).resolves.toEqual({
      reply: "Ó, montei a abertura da viagem pra você. Confere aí e confirma se tiver certo.",
      skillProposal: skill,
    });

    invokeMock.mockResolvedValue({
      data: { ok: true, summary },
      error: null,
    });
    await expect(callBinoChatWithProposal("Resumo?", [])).resolves.toEqual({
      reply: "Ó, montei o resumo da viagem pra você. Confere aí.",
      summary,
    });
  });

  it("resumo válido passa com média e sem média; torto some inteiro", async () => {
    expect(parseBinoTripSummary({ ...summary, extra: 1 })).toEqual(summary);
    expect(
      parseBinoTripSummary({
        ...summary,
        averageKmPerLiter: null,
        distanceKm: null,
        balance: -1409.6,
      }),
    ).toMatchObject({
      averageKmPerLiter: null,
      distanceKm: null,
      balance: -1409.6,
    });
    const invalidos: unknown[] = [
      null,
      "resumo",
      { ...summary, tripLabel: "" },
      { ...summary, freightsCount: -1 },
      { ...summary, freightsCount: 1.5 },
      { ...summary, freightsTotal: -10 },
      { ...summary, commissionsTotal: Number.NaN },
      { ...summary, expensesTotal: "843,20" },
      { ...summary, litersTotal: -1 },
      { ...summary, balance: Number.POSITIVE_INFINITY },
      { ...summary, averageKmPerLiter: 0 },
      { ...summary, averageKmPerLiter: "3,2" },
      { ...summary, distanceKm: -5 },
      { ...summary, personalExpensesTotal: -45 },
    ];
    for (const invalido of invalidos) {
      expect(parseBinoTripSummary(invalido)).toBeUndefined();
      invokeMock.mockResolvedValue({
        data: { ok: true, reply: "Beleza.", summary: invalido },
        error: null,
      });
      await expect(callBinoChatWithProposal("Resumo?", [])).resolves.toEqual({
        reply: "Beleza.",
      });
    }
  });

  it("texto e áudio devolvem habilidade e resumo; regra que segura não traz cartão", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: true, reply: "Montei pra ti.", skillProposal: skill, summary },
      error: null,
    });
    await expect(callBinoChatWithProposal("Abre uma viagem", [])).resolves.toEqual({
      reply: "Montei pra ti.",
      skillProposal: skill,
      summary,
    });

    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        reply: "Olha o resumo:",
        transcript: "Como tá a viagem?",
        summary,
      },
      error: null,
    });
    await expect(
      callBinoAudio({ data: "AAAA", mimeType: "audio/webm" }, []),
    ).resolves.toEqual({
      reply: "Olha o resumo:",
      transcript: "Como tá a viagem?",
      summary,
    });

    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        decision: "hold",
        reason: "Isso vai para revisão.",
        skillProposal: skill,
        summary,
      },
      error: null,
    });
    await expect(callBinoChatWithProposal("Oi", [])).resolves.toEqual({
      reply: "Isso vai para revisão.",
    });
  });

  it("confirmar habilidade chama a função e devolve a viagem; desfazer idem", async () => {
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        record: { table: "trips", id: "99999999-9999-4999-8999-999999999999" },
        alreadySaved: true,
      },
      error: null,
    });
    await expect(confirmBinoSkill(skill)).resolves.toEqual({
      record: { table: "trips", id: "99999999-9999-4999-8999-999999999999" },
      alreadySaved: true,
    });
    expect(invokeMock).toHaveBeenCalledWith("bino", {
      body: { action: "confirmar_habilidade", skillProposal: skill },
      signal: undefined,
    });

    invokeMock.mockResolvedValue({ data: { ok: true, alreadyUndone: true }, error: null });
    await expect(
      undoBinoSkill({ table: "trips", id: "99999999-9999-4999-8999-999999999999" }),
    ).resolves.toBeUndefined();
    expect(invokeMock).toHaveBeenCalledWith("bino", {
      body: {
        action: "desfazer_habilidade",
        record: { table: "trips", id: "99999999-9999-4999-8999-999999999999" },
        skill: "abrir_viagem",
      },
      signal: undefined,
    });
  });

  it("rede caindo ao abrir é resultado desconhecido, sem afirmar que não abriu", async () => {
    const fetchError = Object.assign(
      new Error("Failed to send a request to the Edge Function"),
      { name: "FunctionsFetchError" },
    );
    invokeMock.mockResolvedValue({ data: null, error: fetchError });
    const erro = await confirmBinoSkill(skill).catch(
      (error_: unknown) => error_,
    );
    expect((erro as BinoChatError).message).toContain("Não sei se abri essa viagem");
    expect((erro as BinoChatError).message).not.toContain("não abri nada");
    expect(isUncertainBinoProposalError(erro)).toBe(true);

    // Resposta sem registro de viagem não finge que abriu.
    invokeMock.mockResolvedValue({
      data: { ok: true, record: { table: "expenses", id: "exp-1" } },
      error: null,
    });
    await expect(confirmBinoSkill(skill)).rejects.toMatchObject({
      message: expect.stringContaining("não abre duas vezes"),
    });
  });

  it("desfazer viagem com lançamentos é recusa definitiva com motivo simples", async () => {
    invokeMock.mockResolvedValue({
      data: {
        ok: false,
        reason: "constraint violation 23503",
        reasonCode: "viagem_com_lancamentos",
      },
      error: null,
    });
    const erro = await undoBinoSkill({
      table: "trips",
      id: "99999999-9999-4999-8999-999999999999",
    }).catch((error_: unknown) => error_);
    expect((erro as BinoChatError).message).toMatch(/já tem lançamento/i);
    expect((erro as BinoChatError).message).not.toMatch(/constraint/i);
    expect(isDefinitiveBinoProposalError(erro)).toBe(true);
    expect(isUncertainBinoProposalError(erro)).toBe(false);
  });

  it("recusa definitiva ao abrir viagem mostra o motivo, sem virar incerteza", async () => {
    const casos: Array<[string, RegExp]> = [
      ["veiculo_com_viagem_aberta", /já tá com uma viagem aberta/i],
      ["veiculo_nao_encontrado", /Não achei esse caminhão/i],
      ["conflito_habilidade", /entrou em conflito/i],
      ["dados_invalidos", /Não consegui abrir essa viagem com esses dados/i],
      ["habilidade_invalida", /pedido de abertura veio torto/i],
    ];
    for (const [reasonCode, frase] of casos) {
      invokeMock.mockResolvedValue({
        data: { ok: false, reason: "detalhe interno", reasonCode },
        error: null,
      });
      const erro = await confirmBinoSkill(skill).catch(
        (error_: unknown) => error_,
      );
      expect(erro).toBeInstanceOf(BinoChatError);
      expect((erro as BinoChatError).message).toMatch(frase);
      expect((erro as BinoChatError).message).not.toMatch(/Não sei se abri/i);
      expect((erro as BinoChatError).message).not.toMatch(/detalhe interno/i);
      expect(isDefinitiveBinoProposalError(erro)).toBe(true);
      expect(isUncertainBinoProposalError(erro)).toBe(false);
    }
    // falha_ao_salvar continua incerta: pode ter aberto e a
    // resposta se perdido, então o cartão não afirma que não abriu.
    invokeMock.mockResolvedValue({
      data: { ok: false, reason: "x", reasonCode: "falha_ao_salvar" },
      error: null,
    });
    const incerto = await confirmBinoSkill(skill).catch(
      (error_: unknown) => error_,
    );
    expect((incerto as BinoChatError).message).toMatch(/Não sei se abri/i);
    expect(isDefinitiveBinoProposalError(incerto)).toBe(false);
    expect(isUncertainBinoProposalError(incerto)).toBe(true);
  });

  it("cartão de habilidade e resumo guardados voltam da conversa sanitizados", () => {
    const chat = createBinoConversation({
      id: "m1",
      role: "user",
      text: "Abre uma viagem",
      createdAt: "2026-12-16T00:00:00.000Z",
    });
    chat.messages.push(
      {
        id: "m2",
        role: "bino",
        text: "Montei pra ti.",
        createdAt: "2026-12-16T00:01:00.000Z",
        skillProposal: skill,
        proposalStatus: "salvo",
        savedRecord: { table: "trips", id: "99999999-9999-4999-8999-999999999999" },
        summary,
      },
      {
        id: "m3",
        role: "bino",
        text: "E essa outra?",
        createdAt: "2026-12-16T00:02:00.000Z",
        skillProposal: {
          ...skill,
          idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        },
        proposalStatus: "salvando",
      },
      {
        id: "m4",
        role: "bino",
        text: "Resumo torto guardado",
        createdAt: "2026-12-16T00:03:00.000Z",
        summary: { ...summary, balance: Number.NaN },
      },
      {
        id: "m5",
        role: "bino",
        text: "Salvo sem registro de viagem",
        createdAt: "2026-12-16T00:04:00.000Z",
        skillProposal: {
          ...skill,
          idempotencyKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        },
        proposalStatus: "salvo",
        savedRecord: { table: "expenses", id: "exp-1" },
      },
    );
    saveBinoConversations("conta-a", [chat]);
    const [saved] = listBinoConversations("conta-a");
    expect(saved.messages[1]).toMatchObject({
      skillProposal: skill,
      proposalStatus: "salvo",
      savedRecord: { table: "trips", id: "99999999-9999-4999-8999-999999999999" },
      summary,
    });
    // "salvando" preso vira erro incerto seguro, sem Cancelar.
    expect(saved.messages[2].proposalStatus).toBe("erro");
    expect(saved.messages[2].proposalUncertain).toBe(true);
    expect(saved.messages[2].proposalError).toContain("não abre duas vezes");
    // Resumo torto some, a resposta continua.
    expect(saved.messages[3].summary).toBeUndefined();
    expect(saved.messages[3].text).toBe("Resumo torto guardado");
    // "salvo" com registro de outra tabela não finge que abriu.
    expect(saved.messages[4].proposalStatus).toBe("erro");
    expect(saved.messages[4].proposalUncertain).toBe(true);
  });
});

describe("voz do Bino (Gemini TTS)", () => {
  beforeEach(() => {
    localStorage.clear();
    invokeMock.mockReset();
  });

  const wavBase64 = "UklGRg==".padEnd(200, "A");

  it("parse da voz aceita WAV são e recusa torto", () => {
    expect(
      parseBinoVoiceAudio({
        data: wavBase64,
        mimeType: "audio/wav",
        durationSeconds: 4.2,
      }),
    ).toEqual({
      dataUrl: `data:audio/wav;base64,${wavBase64}`,
      durationSeconds: 4.2,
    });
    expect(parseBinoVoiceAudio(null)).toBeUndefined();
    expect(
      parseBinoVoiceAudio({ data: wavBase64, mimeType: "audio/mpeg" }),
    ).toBeUndefined();
    expect(
      parseBinoVoiceAudio({ data: "curto", mimeType: "audio/wav" }),
    ).toBeUndefined();
    expect(
      parseBinoVoiceAudio({ data: "!!!".padEnd(200, "!"), mimeType: "audio/wav" }),
    ).toBeUndefined();
    expect(
      parseBinoVoiceAudio({ data: wavBase64, mimeType: "audio/wav" })
        ?.durationSeconds,
    ).toBe(0);
  });

  it("resposta a áudio volta com a voz falada junto", async () => {
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        reply: "Tem sim, no km 120.",
        transcript: "Tem blitz na BR-101?",
        voiceAudio: {
          data: wavBase64,
          mimeType: "audio/wav",
          durationSeconds: 3,
        },
      },
      error: null,
    });
    const result = await callBinoAudio(
      { data: "AAAA", mimeType: "audio/webm" },
      [],
    );
    expect(result.voiceAudio?.durationSeconds).toBe(3);
    expect(result.voiceAudio?.dataUrl).toContain("data:audio/wav;base64,");
  });

  it("voz falhou no servidor: volta voiceFallback sem quebrar", async () => {
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        reply: "Tem sim, no km 120.",
        transcript: "Tem blitz na BR-101?",
        voiceFallback: true,
      },
      error: null,
    });
    const result = await callBinoAudio(
      { data: "AAAA", mimeType: "audio/webm" },
      [],
    );
    expect(result.voiceFallback).toBe(true);
    expect(result.voiceAudio).toBeUndefined();
  });

  it("botão Ouvir pede a voz pela ação falar_resposta", async () => {
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        voiceAudio: {
          data: wavBase64,
          mimeType: "audio/wav",
          durationSeconds: 2,
        },
      },
      error: null,
    });
    await expect(callBinoVoice("Opa, e aí?")).resolves.toMatchObject({
      durationSeconds: 2,
    });
    expect(invokeMock).toHaveBeenCalledWith("bino", {
      body: { action: "falar_resposta", text: "Opa, e aí?" },
      signal: undefined,
    });
  });

  it("Ouvir repete do cache e tenta de novo antes de desistir", async () => {
    const ok = {
      data: {
        ok: true,
        voiceAudio: { data: wavBase64, mimeType: "audio/wav", durationSeconds: 1 },
      },
      error: null,
    };
    // Sinal oscilou: primeira tentativa falha, segunda entrega.
    invokeMock
      .mockResolvedValueOnce({ data: { ok: true }, error: null })
      .mockResolvedValue(ok);
    await expect(callBinoVoice("Posi, lancei o diesel!")).resolves.toMatchObject({
      durationSeconds: 1,
    });
    expect(invokeMock).toHaveBeenCalledTimes(2);
    // Mesma frase de novo: cache, sem gastar sinal nem cota.
    invokeMock.mockClear();
    await expect(callBinoVoice("Posi, lancei o diesel!")).resolves.toMatchObject({
      durationSeconds: 1,
    });
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("Ouvir sem voz válida vira erro honesto, sem voz estranha", async () => {
    invokeMock.mockResolvedValue({ data: { ok: true }, error: null });
    await expect(callBinoVoice("Opa!")).rejects.toMatchObject({
      reasonCode: "voz_indisponivel",
    });
    expect(mapBinoChatError("limite_voz")).toContain("Já falei bastante");
    expect(mapBinoChatError("voz_indisponivel")).toContain("Minha voz falhou");
  });

  it("Ouvir no limite da voz avisa o limite e não tenta de novo à toa", async () => {
    const limitError = Object.assign(
      new Error("Edge Function returned a non-2xx status code"),
      {
        context: {
          json: () =>
            Promise.resolve({
              reason: "Minha voz bateu no limite de uso agora.",
              reasonCode: "voz_limite",
            }),
        },
      },
    );
    invokeMock.mockResolvedValue({ data: null, error: limitError });
    await expect(callBinoVoice("Frase no limite da voz")).rejects.toMatchObject({
      reasonCode: "voz_limite",
      message: expect.stringContaining("limite de uso"),
    });
    // Sem retry inútil: uma chamada só.
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(mapBinoChatError("voz_limite", "429")).toContain("limite de uso");
    expect(mapBinoChatError("voz_limite")).not.toContain("sinal");
  });

  it("resposta a áudio no limite da voz traz o motivo pro aviso", async () => {
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        reply: "Tem sim, no km 120.",
        transcript: "Tem blitz na BR-101?",
        voiceFallback: true,
        voiceFallbackReasonCode: "voz_limite",
      },
      error: null,
    });
    const result = await callBinoAudio(
      { data: "AAAA", mimeType: "audio/webm" },
      [],
    );
    expect(result.voiceFallback).toBe(true);
    expect(result.voiceFallbackReasonCode).toBe("voz_limite");
  });

  it("voz invalida na resposta a audio vira fallback, nunca silencio", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: true, reply: "Resposta.", transcript: "oi", voiceAudio: { data: "!!!", mimeType: "audio/wav" } },
      error: null,
    });
    const out = await callBinoAudio({ data: "AAAA", mimeType: "audio/webm" }, []);
    expect(out.voiceAudio).toBeUndefined();
    expect(out.voiceFallback).toBe(true);
  });

  it("bip de PX do fallback: tom curto gerado, sem arquivo", () => {
    const oscillators: Array<{
      type: string;
      frequency: { setValueAtTime: ReturnType<typeof vi.fn> };
      connect: ReturnType<typeof vi.fn>;
      start: ReturnType<typeof vi.fn>;
      stop: ReturnType<typeof vi.fn>;
    }> = [];
    class FakeAudioContext {
      state = "running";
      currentTime = 10;
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      createOscillator() {
        const oscillator = {
          type: "",
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        oscillators.push(oscillator);
        return oscillator;
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
      }
    }
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: FakeAudioContext,
    });
    expect(playBinoPxBeep()).toBe(true);
    expect(oscillators).toHaveLength(1);
    expect(oscillators[0].type).toBe("sine");
    expect(oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(
      BINO_PX_BEEP_FREQUENCY_HZ,
      expect.any(Number),
    );
    // Começa depois da pausinha e dura ~150 ms.
    const start = oscillators[0].start.mock.calls[0][0] as number;
    const stop = oscillators[0].stop.mock.calls[0][0] as number;
    expect(start).toBeGreaterThan(10);
    expect(stop - start).toBeGreaterThan(0.14);
    expect(stop - start).toBeLessThan(0.2);
  });

  it("voz falada não fica guardada no celular ao salvar", () => {
    const chat = createBinoConversation("conta-a");
    chat.messages = [
      {
        id: "m1",
        role: "bino",
        text: "Resposta falada.",
        createdAt: new Date().toISOString(),
        voiceAudioUrl: `data:audio/wav;base64,${wavBase64}`,
        voiceDurationSeconds: 3,
      },
    ];
    saveBinoConversations("conta-a", [chat]);
    const saved = localStorage.getItem("bino-chats:v1:conta-a") ?? "";
    expect(saved).not.toContain("voiceAudioUrl");
    expect(saved).toContain("Resposta falada.");
  });
});

describe("voz do Bino: bip e parse nas bordas", () => {
  const wavBase64 = "UklGRg==".padEnd(200, "A");

  it("parse recusa voz gigante, duração torta vira zero", () => {
    expect(
      parseBinoVoiceAudio({
        data: "A".repeat(4_500_001),
        mimeType: "audio/wav",
      }),
    ).toBeUndefined();
    expect(parseBinoVoiceAudio("texto")).toBeUndefined();
    expect(
      parseBinoVoiceAudio({
        data: wavBase64,
        mimeType: "audio/wav",
        durationSeconds: -3,
      })?.durationSeconds,
    ).toBe(0);
    expect(
      parseBinoVoiceAudio({
        data: wavBase64,
        mimeType: "audio/wav",
        durationSeconds: Number.NaN,
      })?.durationSeconds,
    ).toBe(0);
  });

  it("resposta recusada a áudio também volta falada", async () => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        decision: "reject",
        reason: "Isso eu não faço, parceiro.",
        transcript: "pedido torto",
        voiceAudio: { data: wavBase64, mimeType: "audio/wav", durationSeconds: 2 },
      },
      error: null,
    });
    const result = await callBinoAudio(
      { data: "AAAA", mimeType: "audio/webm" },
      [],
    );
    expect(result.reply).toContain("não faço");
    expect(result.voiceAudio?.durationSeconds).toBe(2);
  });

  it("bip sem WebAudio falha em silêncio, nunca quebra a fala", async () => {
    vi.resetModules();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: undefined,
    });
    const fresh = await import("@/lib/binoChat");
    expect(fresh.playBinoPxBeep()).toBe(false);
    expect(() => fresh.primeBinoPxBeep()).not.toThrow();
  });

  it("bip acorda contexto suspenso e sobrevive a contexto quebrado", async () => {
    vi.resetModules();
    const resume = vi.fn().mockResolvedValue(undefined);
    class SuspendedContext {
      state = "suspended";
      currentTime = 0;
      destination = {};
      resume = resume;
      createOscillator() {
        throw new Error("sem oscilador");
      }
      createGain() {
        return {
          gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
        };
      }
    }
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: SuspendedContext,
    });
    const fresh = await import("@/lib/binoChat");
    fresh.primeBinoPxBeep();
    expect(resume).toHaveBeenCalled();
    // Oscilador quebrado: bip é enfeite, volta false sem lançar.
    expect(fresh.playBinoPxBeep()).toBe(false);
  });

  it("bip com construtor de áudio quebrado volta false", async () => {
    vi.resetModules();
    class BrokenContext {
      constructor() {
        throw new Error("sem áudio");
      }
    }
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: BrokenContext,
    });
    const fresh = await import("@/lib/binoChat");
    expect(fresh.playBinoPxBeep()).toBe(false);
    expect(() => fresh.primeBinoPxBeep()).not.toThrow();
  });
});

describe("lote de lançamentos com confirmação do Bino (PR4A)", () => {
  const tripId = "11111111-1111-4111-8111-111111111111";
  const batch: BinoBatchProposal = {
    idempotencyKey: "66666666-6666-4666-8666-666666666666",
    tripId,
    tripLabel: "Osório → São Paulo",
    version: 1,
    items: [
      {
        kind: "despesa",
        idempotencyKey: "77777777-7777-4777-8777-777777777777",
        tripId,
        tripLabel: "Osório → São Paulo",
        value: 85,
        category: "alimentacao",
        categoryLabel: "Alimentação",
        description: "Almoço no posto",
        date: "2026-12-15",
      },
      {
        kind: "abastecimento",
        idempotencyKey: "88888888-8888-4888-8888-888888888888",
        tripId,
        tripLabel: "Osório → São Paulo",
        value: 742.8,
        station: "Posto Renascença",
        liters: 120,
        date: "2026-12-15",
      },
      {
        kind: "frete",
        idempotencyKey: "99999999-9999-4999-8999-999999999999",
        tripId,
        tripLabel: "Osório → São Paulo",
        value: 4500,
        origin: "Osório, RS",
        destination: "São Paulo, SP",
        date: "2026-12-15",
      },
    ],
  };
  const records = [
    { table: "expenses", id: "77777777-7777-4777-8777-777777777777" },
    { table: "fuelings", id: "88888888-8888-4888-8888-888888888888" },
    { table: "freights", id: "99999999-9999-4999-8999-999999999999" },
  ];

  beforeEach(() => {
    localStorage.clear();
    invokeMock.mockReset();
  });

  it("parse aceita lote válido, tira campo estranho e fixa o nome da viagem do lote", () => {
    const parsed = parseBinoBatchProposal({
      ...batch,
      campoEstranho: "sai fora",
      items: batch.items.map((item) => ({
        ...item,
        tripLabel: "nome torto do item",
        outroCampo: 1,
      })),
    });
    expect(parsed).toEqual(batch);
  });

  it("parse recusa lote torto inteiro, nunca pela metade", () => {
    const item = batch.items[0];
    const invalidos: unknown[] = [
      null,
      "lote",
      { ...batch, items: [item] },
      {
        ...batch,
        items: [
          ...batch.items,
          { ...item, idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
          { ...item, idempotencyKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" },
          { ...item, idempotencyKey: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" },
        ],
      },
      { ...batch, version: 0 },
      { ...batch, version: 1.5 },
      { ...batch, version: "1" },
      { ...batch, idempotencyKey: "lote-1" },
      { ...batch, tripId: "viagem-1" },
      { ...batch, tripLabel: "  " },
      { ...batch, items: "itens" },
      // Item de outra viagem.
      {
        ...batch,
        items: [
          item,
          {
            ...batch.items[1],
            tripId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
          },
        ],
      },
      // Chave repetida entre itens.
      { ...batch, items: [item, { ...batch.items[1], idempotencyKey: item.idempotencyKey }] },
      // Chave do item igual à do lote.
      {
        ...batch,
        items: [item, { ...batch.items[1], idempotencyKey: batch.idempotencyKey }],
      },
      // Item inválido por si (valor).
      { ...batch, items: [item, { ...batch.items[1], value: -1 }] },
      { ...batch, items: [item, null] },
    ];
    for (const invalido of invalidos) {
      expect(parseBinoBatchProposal(invalido)).toBeUndefined();
    }
    // Nos limites 2 e 5 passa.
    expect(
      parseBinoBatchProposal({ ...batch, items: batch.items.slice(0, 2) }),
    ).toBeDefined();
  });

  it("valor digitado em pt-BR simples vira número; torto bloqueia", () => {
    expect(parseBinoBatchValueText("85")).toBe(85);
    expect(parseBinoBatchValueText("85,5")).toBe(85.5);
    expect(parseBinoBatchValueText("1.234,56")).toBe(1234.56);
    expect(parseBinoBatchValueText("1.234")).toBe(1234);
    expect(parseBinoBatchValueText("1234.56")).toBe(1234.56);
    expect(parseBinoBatchValueText("R$ 85,00")).toBe(85);
    for (const torto of ["", "abc", "0", "0,00", "-85", "85,123", "1.2.3,4", "1.000.001"]) {
      expect(parseBinoBatchValueText(torto)).toBeUndefined();
    }
  });

  it("editar um item preserva os demais, sobe a version e não toca o original", () => {
    const edited = editBinoBatchItem(batch, batch.items[1].idempotencyKey, {
      value: 700,
      fullTank: true,
      kmCurrent: 123456,
    });
    expect(edited?.version).toBe(2);
    expect(edited?.items[0]).toEqual(batch.items[0]);
    expect(edited?.items[2]).toEqual(batch.items[2]);
    expect(edited?.items[1]).toMatchObject({
      value: 700,
      fullTank: true,
      kmCurrent: 123456,
    });
    expect(batch.version).toBe(1);
    expect(batch.items[1].value).toBe(742.8);
    // Edição torta não vira lote.
    expect(
      editBinoBatchItem(batch, batch.items[0].idempotencyKey, { fullTank: true }),
    ).toBeUndefined();
    expect(
      editBinoBatchItem(batch, batch.items[0].idempotencyKey, { value: 0 }),
    ).toBeUndefined();
    expect(
      editBinoBatchItem(batch, batch.items[1].idempotencyKey, { kmCurrent: 1.5 }),
    ).toBeUndefined();
    expect(editBinoBatchItem(batch, "sem-chave", { value: 10 })).toBeUndefined();
    // Caixa alta de verdade: chave com letras hexadecimais.
    const batchComLetras: BinoBatchProposal = {
      ...batch,
      items: batch.items.map((item, index) => ({
        ...item,
        idempotencyKey: [
          "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        ][index],
      })),
    };
    expect(
      editBinoBatchItem(
        batchComLetras,
        batchComLetras.items[0].idempotencyKey.toUpperCase(),
        { value: 95 },
      )?.items[0].value,
    ).toBe(95);
  });

  it("totais do lote são puros e valor inválido não vira soma parcial", () => {
    expect(calculateBinoBatchTotals([
      { kind: "despesa", value: 85 },
      { kind: "abastecimento", value: 742.8 },
      { kind: "frete", value: 4500 },
    ])).toEqual({
      expensesTotal: 827.8,
      freightsTotal: 4500,
      netTotal: 3672.2,
    });
    expect(calculateBinoBatchTotals([
      { kind: "despesa", value: undefined },
      { kind: "frete", value: 4500 },
    ])).toEqual({
      expensesTotal: null,
      freightsTotal: null,
      netTotal: null,
    });
  });

  it("UUID do lote normaliza caixa e duplicidade lógica é recusada", () => {
    const parsed = parseBinoBatchProposal({
      ...batch,
      idempotencyKey: batch.idempotencyKey.toUpperCase(),
      tripId: batch.tripId.toUpperCase(),
      items: batch.items.map((item) => ({
        ...item,
        idempotencyKey: item.idempotencyKey.toUpperCase(),
        tripId: item.tripId.toUpperCase(),
      })),
    });
    expect(parsed).toEqual(batch);
    expect(parseBinoBatchProposal({
      ...batch,
      items: [
        batch.items[0],
        {
          ...batch.items[1],
          idempotencyKey: batch.items[0].idempotencyKey.toUpperCase(),
        },
      ],
    })).toBeUndefined();
  });

  it("cartão sem texto ganha fala leve do Bino", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: true, batchProposal: batch },
      error: null,
    });
    await expect(callBinoChatWithProposal("Lança tudo", [])).resolves.toEqual({
      reply: "Ó, montei os lançamentos pra você. Confere aí e confirma se tiver certo.",
      batchProposal: batch,
    });
  });

  it("resposta traz o lote; com cartão único ou habilidade, o lote sai", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: true, reply: "Montei os lançamentos.", batchProposal: batch },
      error: null,
    });
    await expect(callBinoChatWithProposal("Lança tudo", [])).resolves.toEqual({
      reply: "Montei os lançamentos.",
      batchProposal: batch,
    });

    const proposal = batch.items[0];
    invokeMock.mockResolvedValue({
      data: { ok: true, reply: "Um só.", proposal, batchProposal: batch },
      error: null,
    });
    await expect(callBinoChatWithProposal("Oi", [])).resolves.toEqual({
      reply: "Um só.",
      proposal,
    });

    const skillProposal: BinoSkillProposal = {
      name: "abrir_viagem",
      idempotencyKey: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      vehicleId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      vehicleLabel: "1513 · placa do caminhão",
    };
    invokeMock.mockResolvedValue({
      data: { ok: true, reply: "Abre aí.", skillProposal, batchProposal: batch },
      error: null,
    });
    await expect(callBinoChatWithProposal("Oi", [])).resolves.toEqual({
      reply: "Abre aí.",
      skillProposal,
    });
  });

  it("áudio e foto também devolvem o lote", async () => {
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        reply: "Montei os lançamentos.",
        transcript: "Lança tudo",
        batchProposal: batch,
      },
      error: null,
    });
    await expect(
      callBinoAudio({ data: "AAAA", mimeType: "audio/webm" }, []),
    ).resolves.toMatchObject({ batchProposal: batch });

    invokeMock.mockResolvedValue({
      data: { ok: true, reply: "Li a nota.", batchProposal: batch },
      error: null,
    });
    await expect(
      callBinoImage({ data: "AAAA", mimeType: "image/jpeg" }, "Lança", []),
    ).resolves.toMatchObject({ batchProposal: batch });
  });

  it("confirmar chama confirmar_lote com o lote exibido e devolve registros na ordem", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: true, records, alreadySaved: true },
      error: null,
    });
    await expect(confirmBinoBatch(batch)).resolves.toEqual({
      records,
      alreadySaved: true,
    });
    expect(invokeMock).toHaveBeenCalledWith("bino", {
      body: { action: "confirmar_lote", batchProposal: batch },
    });
  });

  it("confirmar com registros faltando é resultado desconhecido, nunca salvo pela metade", async () => {
    invokeMock.mockResolvedValue({
      data: { ok: true, records: records.slice(0, 2) },
      error: null,
    });
    await expect(confirmBinoBatch(batch)).rejects.toMatchObject({
      message: expect.stringContaining("Não sei se esses lançamentos chegaram"),
    });
    // Lote torto nem sai do celular.
    invokeMock.mockClear();
    await expect(
      confirmBinoBatch({ ...batch, version: 0 }),
    ).rejects.toMatchObject({ reasonCode: "proposta_invalida" });
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("desfazer chama desfazer_lote com os registros guardados", async () => {
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        removed: 3,
        needsReprocess: true,
        tripId: tripId.toUpperCase(),
        vehicleId: "22222222-2222-4222-8222-222222222222",
      },
      error: null,
    });
    await expect(undoBinoBatch(records)).resolves.toEqual({
      removed: 3,
      alreadyUndone: false,
      needsReprocess: true,
      tripId,
      vehicleId: "22222222-2222-4222-8222-222222222222",
    });
    expect(invokeMock).toHaveBeenCalledWith("bino", {
      body: { action: "desfazer_lote", records },
    });

    invokeMock.mockResolvedValue({
      data: { ok: true, removed: 0, alreadyUndone: true },
      error: null,
    });
    await expect(undoBinoBatch(records)).resolves.toEqual({
      removed: 0,
      alreadyUndone: true,
      needsReprocess: false,
    });

    // Resposta fora do contrato não finge que desfez.
    invokeMock.mockResolvedValue({
      data: { ok: true, removed: 99 },
      error: null,
    });
    await expect(undoBinoBatch(records)).rejects.toMatchObject({
      message: expect.stringContaining("Não sei se desfiz esses lançamentos"),
    });
    invokeMock.mockClear();
    await expect(undoBinoBatch([records[0]])).rejects.toMatchObject({
      message: expect.stringContaining("Não achei esses lançamentos"),
    });
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("lote guardado volta da conversa; salvando preso e salvo sem registros viram erro seguro", () => {
    const chat = createBinoConversation({
      id: "m1",
      role: "user",
      text: "Lança tudo",
      createdAt: "2026-12-15T00:00:00.000Z",
    });
    chat.messages.push(
      {
        id: "m2",
        role: "bino",
        text: "Montei.",
        createdAt: "2026-12-15T00:01:00.000Z",
        batchProposal: batch,
        batchDraftsKey: batch.idempotencyKey,
        batchDrafts: [
          { valueText: "90,00", kmText: "" },
          { valueText: "742,80", fullTank: true, kmText: "123456" },
          { valueText: "4500,00", kmText: "" },
        ],
        proposalStatus: "salvo",
        savedRecords: records,
      },
      {
        id: "m3",
        role: "bino",
        text: "E esse?",
        createdAt: "2026-12-15T00:02:00.000Z",
        batchProposal: {
          ...batch,
          idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        },
        proposalStatus: "salvando",
      },
      {
        id: "m4",
        role: "bino",
        text: "Salvo sem prova",
        createdAt: "2026-12-15T00:03:00.000Z",
        batchProposal: {
          ...batch,
          idempotencyKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        },
        proposalStatus: "salvo",
        savedRecords: records.slice(0, 1),
      },
      {
        id: "m5",
        role: "bino",
        text: "Dois cartões guardados",
        createdAt: "2026-12-15T00:04:00.000Z",
        proposal: batch.items[0],
        batchProposal: batch,
        proposalStatus: "pendente",
      },
      {
        id: "m7",
        role: "bino",
        text: "Refiz o lote",
        createdAt: "2026-12-15T00:06:00.000Z",
        batchProposal: {
          ...batch,
          idempotencyKey: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        },
        batchDraftsKey: batch.idempotencyKey,
        batchDrafts: [
          { valueText: "1,00", kmText: "" },
          { valueText: "2,00", kmText: "" },
          { valueText: "3,00", kmText: "" },
        ],
        proposalStatus: "pendente",
      },
      {
        // Rascunho guardado antes de existir batchDraftsKey: a
        // edição do motorista não pode sumir na atualização.
        id: "m8",
        role: "bino",
        text: "Editado na versão anterior",
        createdAt: "2026-12-15T00:07:00.000Z",
        batchProposal: {
          ...batch,
          idempotencyKey: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        },
        batchDrafts: [
          { valueText: "91,00", kmText: "" },
          { valueText: "700,00", fullTank: false, kmText: "" },
          { valueText: "4500,00", kmText: "" },
        ],
        proposalStatus: "pendente",
      },
      {
        id: "m6",
        role: "bino",
        text: "Desfeito",
        createdAt: "2026-12-15T00:05:00.000Z",
        batchProposal: {
          ...batch,
          idempotencyKey: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        },
        proposalStatus: "desfeito",
        savedRecords: records,
      },
    );
    saveBinoConversations("conta-a", [chat]);
    const [saved] = listBinoConversations("conta-a");
    expect(saved.messages[1]).toMatchObject({
      batchProposal: batch,
      batchDrafts: [
        { valueText: "90,00", kmText: "" },
        { valueText: "742,80", fullTank: true, kmText: "123456" },
        { valueText: "4500,00", kmText: "" },
      ],
      proposalStatus: "salvo",
      savedRecords: records,
    });
    expect(saved.messages[2].proposalStatus).toBe("erro");
    expect(saved.messages[2].proposalUncertain).toBe(true);
    expect(saved.messages[2].proposalError).toContain("não lança duas vezes");
    expect(saved.messages[3].proposalStatus).toBe("erro");
    expect(saved.messages[3].proposalUncertain).toBe(true);
    expect(saved.messages[3].savedRecords).toBeUndefined();
    // Um cartão por resposta também no histórico: o único fica.
    expect(saved.messages[4].proposal).toEqual(batch.items[0]);
    expect(saved.messages[4].batchProposal).toBeUndefined();
    expect(saved.messages[5].batchDrafts).toBeUndefined();
    expect(saved.messages[6].batchDrafts).toEqual([
      { valueText: "91,00", kmText: "" },
      { valueText: "700,00", fullTank: false, kmText: "" },
      { valueText: "4500,00", kmText: "" },
    ]);
    expect(saved.messages[6].batchDraftsKey).toBe(
      "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    );
    expect(saved.messages[7]).toMatchObject({
      proposalStatus: "desfeito",
      savedRecords: records,
    });
  });
});

describe("PR 4B: fechar viagem, preservado e comprovante", () => {
  const closeSkill: BinoSkillProposal = {
    name: "fechar_viagem",
    idempotencyKey: "66666666-6666-4666-8666-666666666666",
    tripId: "22222222-2222-4222-8222-222222222222",
    tripLabel: "Osório → São Paulo",
    vehicleLabel: "Scania R450 2021",
    arrivalKm: 202000,
    plannedFreights: [
      {
        id: "55555555-5555-4555-8555-555555555555",
        label: "São Paulo → Curitiba",
      },
    ],
    activeFreightLabel: "Osório → São Paulo",
  };

  beforeEach(() => {
    localStorage.clear();
    invokeMock.mockReset();
  });

  it("cartão fechar válido passa; torto some inteiro", () => {
    expect(parseBinoSkillProposal(closeSkill)).toEqual(closeSkill);
    const invalidos: unknown[] = [
      { ...closeSkill, tripId: "viagem-1" },
      { ...closeSkill, arrivalKm: 202000.5 },
      { ...closeSkill, arrivalKm: 0 },
      { ...closeSkill, plannedFreights: [{ id: "x", label: "A" }] },
      {
        ...closeSkill,
        plannedFreights: [
          { id: "55555555-5555-4555-8555-555555555555", label: "A" },
          { id: "55555555-5555-4555-8555-555555555555", label: "B" },
        ],
      },
      { ...closeSkill, plannedFreights: undefined },
    ];
    for (const invalido of invalidos) {
      expect(parseBinoSkillProposal(invalido)).toBeUndefined();
    }
  });

  it("attachmentId válido passa no lançamento; lote com anexo é recusado", () => {
    const proposal = {
      kind: "despesa",
      idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      tripId: "22222222-2222-4222-8222-222222222222",
      tripLabel: "Osório → São Paulo",
      value: 85,
      category: "alimentacao",
      date: "2026-12-24",
      attachmentId: "88888888-8888-4888-8888-888888888888",
    };
    expect(parseBinoProposal(proposal)?.attachmentId).toBe(
      "88888888-8888-4888-8888-888888888888",
    );
    expect(
      parseBinoProposal({ ...proposal, attachmentId: "foto-1" }),
    ).toBeUndefined();
    const batch = {
      idempotencyKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      tripId: proposal.tripId,
      tripLabel: proposal.tripLabel,
      version: 1,
      items: [
        proposal,
        {
          ...proposal,
          idempotencyKey: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          attachmentId: undefined,
        },
      ],
    };
    expect(parseBinoBatchProposal(batch)).toBeUndefined();
  });

  it("confirmar abertura devolve lançamento preservado; desfazer fechar manda a habilidade", async () => {
    const preserved = {
      kind: "despesa",
      idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      tripId: "77777777-7777-4777-8777-777777777777",
      tripLabel: "Scania R450 2021",
      value: 85,
      category: "alimentacao",
      date: "2026-12-24",
    };
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        record: {
          table: "trips",
          id: "77777777-7777-4777-8777-777777777777",
        },
        proposal: preserved,
      },
      error: null,
    });
    const result = await confirmBinoSkill({
      name: "abrir_viagem",
      idempotencyKey: "77777777-7777-4777-8777-777777777777",
      vehicleId: "33333333-3333-4333-8333-333333333333",
      vehicleLabel: "Scania R450 2021",
    });
    expect(result.proposal).toEqual(preserved);

    invokeMock.mockResolvedValue({ data: { ok: true }, error: null });
    await undoBinoSkill(
      { table: "trips", id: closeSkill.idempotencyKey },
      "fechar_viagem",
    );
    expect(invokeMock).toHaveBeenCalledWith("bino", {
      body: {
        action: "desfazer_habilidade",
        record: { table: "trips", id: closeSkill.idempotencyKey },
        skill: "fechar_viagem",
      },
      signal: undefined,
    });
  });

  it("recusa definitiva do fechar tem frase própria; falha ao vincular é retry", async () => {
    const functionsError = Object.assign(new Error("recusa"), {
      name: "FunctionsHttpError",
      context: {
        status: 409,
        json: async () => ({ reasonCode: "planejados_mudaram" }),
      },
    });
    invokeMock.mockResolvedValue({ data: null, error: functionsError });
    const erro = await confirmBinoSkill(closeSkill).catch(
      (error_: unknown) => error_,
    );
    expect(erro).toBeInstanceOf(BinoChatError);
    expect((erro as BinoChatError).message).toContain(
      "fretes planejados mudaram",
    );
    expect(isDefinitiveBinoProposalError(erro)).toBe(true);
    expect(isUncertainBinoProposalError(erro)).toBe(false);
    expect(
      isDefinitiveBinoProposalError(
        new BinoChatError("vinculo", "falha_vincular_comprovante"),
      ),
    ).toBe(false);
    // Falha ao vincular depois de lançar é incerta/retry: o cartão
    // fica sem Cancelar e só oferece tentar de novo.
    expect(
      isUncertainBinoProposalError(
        new BinoChatError("vinculo", "falha_vincular_comprovante"),
      ),
    ).toBe(true);
  });
});

describe("PR 5.0 versão do cartão no cliente", () => {
  const proposal: BinoProposal = {
    kind: "despesa",
    idempotencyKey: "33333333-3333-4333-8333-333333333333",
    version: 2,
    tripId: "11111111-1111-4111-8111-111111111111",
    tripLabel: "Osório → São Paulo",
    value: 50,
    category: "pedagio",
    date: "2026-12-28",
  };

  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("preserva versão, legado sem versão continua legível e torta some", () => {
    expect(parseBinoProposal(proposal)?.version).toBe(2);
    const { version: _version, ...legacy } = proposal;
    expect(parseBinoProposal(legacy)?.version).toBeUndefined();
    expect(parseBinoProposal({ ...proposal, version: 0 })).toBeUndefined();
    expect(
      parseBinoSkillProposal({
        name: "abrir_viagem",
        idempotencyKey: proposal.idempotencyKey,
        version: 3,
        vehicleId: proposal.tripId,
        vehicleLabel: "Scania R450 2021",
      })?.version,
    ).toBe(3);
  });

  it("cancelar envia chave e versão; cartão antigo é recusa definitiva", async () => {
    invokeMock.mockResolvedValue({ data: { ok: true }, error: null });
    await cancelBinoProposal(proposal.idempotencyKey, 2);
    expect(invokeMock).toHaveBeenCalledWith(
      "bino",
      expect.objectContaining({
        body: {
          action: "cancelar_proposta",
          idempotencyKey: proposal.idempotencyKey,
          version: 2,
        },
      }),
    );
    const stale = new BinoChatError("antigo", "cartao_antigo");
    expect(isDefinitiveBinoProposalError(stale)).toBe(true);
    expect(isUncertainBinoProposalError(stale)).toBe(false);
  });
});

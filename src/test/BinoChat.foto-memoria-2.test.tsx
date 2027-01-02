// Testes do chat do Bino — foto e memória do Bino (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import {
  authMock,
  callBinoChatMock,
  callBinoImageMock,
  compressBinoImageMock,
} from "./binoChatTestSetup";
import { BinoChat } from "@/components/BinoChat";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

describe("foto e memória do Bino", () => {
  const compressed = {
    payload: { data: "AAAA", mimeType: "image/jpeg" as const },
    dataUrl: "data:image/jpeg;base64,AAAA",
    width: 1280,
    height: 960,
    bytes: 120_000,
  };

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
    authMock.user = { id: "conta-a" };
    callBinoChatMock.mockReset();
    callBinoChatMock.mockResolvedValue("Pode deixar.");
    callBinoImageMock.mockReset();
    callBinoImageMock.mockResolvedValue({ reply: "Olhei a foto: é o painel." });
    compressBinoImageMock.mockReset();
    compressBinoImageMock.mockResolvedValue(compressed);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
  });

  const openNewChat = () => {
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
  };

  const attachFromGallery = async () => {
    fireEvent.click(screen.getByTestId("bino-chat-attach"));
    expect(screen.getByTestId("bino-attach-menu")).toBeInTheDocument();
    expect(screen.getByTestId("bino-attach-camera")).toBeInTheDocument();
    const file = new File(["foto"], "painel.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByTestId("bino-image-gallery-input"), {
      target: { files: [file] },
    });
    expect(await screen.findByTestId("bino-image-preview")).toBeInTheDocument();
  };

  it("memória lista, renomeia e apaga item a item com confirmação", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:00:00.000Z" },
          { id: "m2", role: "bino", text: "Tem sim.", createdAt: "2026-12-11T00:01:00.000Z" },
        ],
      },
      {
        id: "chat-2",
        title: "Foto do painel",
        createdAt: "2026-12-10T00:00:00.000Z",
        updatedAt: "2026-12-10T00:01:00.000Z",
        messages: [
          {
            id: "m3",
            role: "user",
            text: "[Foto]",
            imageUrl: "data:image/jpeg;base64,AAAA",
            imageAttached: true,
            pending: true,
            createdAt: "2026-12-10T00:00:00.000Z",
          },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([
        {
          conversationId: "chat-2",
          text: "[Foto]",
          image: compressed.payload,
          messageId: "m3",
        },
      ]),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByRole("button", { name: /Configurações do Bino/i }));

    expect(
      screen.getByRole("heading", { name: "O que eu guardo de ti" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/só neste celular/i)).toBeInTheDocument();
    expect(screen.getByText(/Ainda não tenho memória no servidor/i)).toBeInTheDocument();
    const items = screen.getAllByTestId("bino-memory-item");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Tem blitz na BR-101?");
    expect(items[0]).toHaveTextContent("2 mensagens");
    expect(items[0]).toHaveTextContent("11/12/2026");
    expect(items[1]).toHaveTextContent("Foto do painel");
    expect(items[1]).toHaveTextContent("1 mensagem");
    expect(items[1]).toHaveTextContent(/Guardada sem sinal/i);

    // Renomear item a item.
    fireEvent.click(
      screen.getByRole("button", { name: /Renomear conversa guardada Tem blitz/i }),
    );
    fireEvent.change(screen.getByTestId("bino-memory-rename-input"), {
      target: { value: "Blitz na 101" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Salvar novo nome da conversa guardada/i }),
    );
    expect(await screen.findByText("Blitz na 101")).toBeInTheDocument();

    // Cancelar apagar mantém; confirmar apaga conversa, foto e fila dela.
    fireEvent.click(
      screen.getByRole("button", { name: /Apagar conversa guardada Foto do painel/i }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Cancelar apagar conversa guardada/i }),
    );
    expect(screen.getByText("Foto do painel")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Apagar conversa guardada Foto do painel/i }),
    );
    fireEvent.click(screen.getByTestId("bino-memory-delete-confirm"));
    await waitFor(() => {
      expect(screen.queryByText("Foto do painel")).not.toBeInTheDocument();
    });
    expect(
      JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]"),
    ).toEqual([]);
    expect(localStorage.getItem("bino-chats:v1:conta-a")).not.toContain(
      "data:image/jpeg",
    );
    expect(screen.getByText("Blitz na 101")).toBeInTheDocument();
  });

  it("miniatura também anexa e envia foto sem abrir a tela cheia", async () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));

    fireEvent.click(await screen.findByTestId("bino-mini-attach"));
    const file = new File(["foto"], "painel.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByTestId("bino-image-gallery-input"), {
      target: { files: [file] },
    });
    expect(await screen.findByTestId("bino-image-preview")).toBeInTheDocument();
    fireEvent.change(document.getElementById("bino-composer") as HTMLInputElement, {
      target: { value: "Olha isso" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));

    const mini = await screen.findByTestId("bino-mini");
    expect(await within(mini).findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    expect(within(mini).getByTestId("bino-chat-image")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledWith(
      compressed.payload,
      "Olha isso",
      expect.anything(),
      expect.any(AbortSignal),
    );
    expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).not.toBeInTheDocument();
  });

  it("limite diário com foto recria o Tentar de novo ao reabrir, sem enviar sozinho", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Foto",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "[Foto]",
            imageUrl: "data:image/jpeg;base64,AAAA",
            imageAttached: true,
            pending: true,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([
        {
          conversationId: "chat-1",
          text: "[Foto]",
          image: compressed.payload,
          messageId: "m1",
          manualOnly: true,
        },
      ]),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getAllByText("Foto")[0]);
    // Não drena sozinho: só o botão manual, com a foto preservada.
    expect(callBinoImageMock).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId("bino-chat-retry"));
    expect(await screen.findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledWith(
      compressed.payload,
      undefined,
      expect.anything(),
    );
  });

  it("'[Foto]' digitado sem anexo, guardado sem sinal, vai como texto quando o sinal volta", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    openNewChat();
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "[Foto]" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    // Sem marcador de anexo na fila: é pergunta digitada, não foto.
    const queue = JSON.parse(
      localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
    ) as Array<Record<string, unknown>>;
    expect(queue).toHaveLength(1);
    expect(queue[0].text).toBe("[Foto]");
    expect(queue[0]).not.toHaveProperty("image");
    expect(queue[0]).not.toHaveProperty("imageAttached");
    expect(screen.getByText("[Foto]")).toBeInTheDocument();

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    fireEvent(window, new Event("online"));
    expect(await screen.findByText("Pode deixar.")).toBeInTheDocument();
    expect(callBinoChatMock).toHaveBeenCalledWith("[Foto]", expect.anything());
    expect(callBinoImageMock).not.toHaveBeenCalled();
    expect(
      screen.queryByText(/Não consegui olhar essa foto/i),
    ).not.toBeInTheDocument();
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]"),
      ).toEqual([]);
    });
  });
});

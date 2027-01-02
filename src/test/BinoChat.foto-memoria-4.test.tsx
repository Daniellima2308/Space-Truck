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

  it("memória: renomear com Escape, cancelar e nome vazio não mudam o título", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:00:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByRole("button", { name: /Configurações do Bino/i }));

    const rename = () =>
      fireEvent.click(
        screen.getByRole("button", { name: /Renomear conversa guardada Tem blitz/i }),
      );
    rename();
    fireEvent.change(screen.getByTestId("bino-memory-rename-input"), {
      target: { value: "Outro nome" },
    });
    fireEvent.keyDown(screen.getByTestId("bino-memory-rename-input"), {
      key: "Escape",
    });
    expect(screen.queryByTestId("bino-memory-rename-input")).not.toBeInTheDocument();
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();

    rename();
    fireEvent.click(
      screen.getByRole("button", { name: /Cancelar renomear conversa guardada/i }),
    );
    expect(screen.queryByTestId("bino-memory-rename-input")).not.toBeInTheDocument();
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();

    rename();
    fireEvent.change(screen.getByTestId("bino-memory-rename-input"), {
      target: { value: "   " },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Salvar novo nome da conversa guardada/i }),
    );
    expect(screen.queryByTestId("bino-memory-rename-input")).not.toBeInTheDocument();
    expect(screen.getByText("Tem blitz na BR-101?")).toBeInTheDocument();
    expect(localStorage.getItem("bino-chats:v1:conta-a")).toContain(
      "Tem blitz na BR-101?",
    );
  });

  it("sem espaço, a foto guardada é solta, o resto fica e o Bino avisa", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Foto do painel",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "Olha esse painel",
            imageUrl: compressed.dataUrl,
            imageAttached: true,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
          {
            id: "m2",
            role: "bino",
            text: "A luz do óleo tá acesa.",
            createdAt: "2026-12-11T00:01:00.000Z",
          },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Foto do painel"));
    expect(screen.getByTestId("bino-chat-image")).toBeInTheDocument();

    const originalSetItem = Storage.prototype.setItem;
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation((key: string, value: string) => {
        if (value.includes("data:image")) throw new Error("QuotaExceededError");
        return originalSetItem.call(localStorage, key, value);
      });
    try {
      fireEvent.change(screen.getByTestId("bino-chat-input"), {
        target: { value: "E agora?" },
      });
      fireEvent.click(screen.getByTestId("bino-chat-send"));
      expect(await screen.findByText("Pode deixar.")).toBeInTheDocument();
      expect(screen.getByTestId("bino-chat-image-dropped")).toHaveTextContent(
        /A foto não coube no celular/i,
      );
      fireEvent.click(screen.getByRole("button", { name: /Entendi, fechar aviso/i }));
      expect(screen.queryByTestId("bino-chat-image-dropped")).not.toBeInTheDocument();
      const saved = JSON.parse(
        localStorage.getItem("bino-chats:v1:conta-a") ?? "[]",
      ) as Array<{
        messages: Array<{ text: string; imageUrl?: string; imageAttached?: boolean }>;
      }>;
      expect(saved[0].messages.map((message) => message.text)).toContain(
        "Olha esse painel",
      );
      expect(saved[0].messages.some((message) => message.imageUrl)).toBe(false);
      expect(saved[0].messages[0].imageAttached).toBe(true);
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it("refazer resposta de foto: com foto guardada olha de novo; sem ela, pede outra", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Foto do painel",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "[Foto]",
            imageUrl: compressed.dataUrl,
            imageAttached: true,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
          { id: "m2", role: "bino", text: "É a luz do óleo.", createdAt: "2026-12-11T00:01:00.000Z" },
        ],
      },
      {
        id: "chat-2",
        title: "Foto perdida",
        createdAt: "2026-12-10T00:00:00.000Z",
        updatedAt: "2026-12-10T00:01:00.000Z",
        messages: [
          {
            id: "m3",
            role: "user",
            text: "[Foto]",
            imageAttached: true,
            createdAt: "2026-12-10T00:00:00.000Z",
          },
          { id: "m4", role: "bino", text: "Era a luz do óleo.", createdAt: "2026-12-10T00:01:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Foto do painel"));

    const redo = async () => {
      const menus = screen.getAllByTestId("bino-action-redo-menu");
      fireEvent.click(menus[menus.length - 1]);
      const redos = screen.getAllByTestId("bino-action-redo");
      fireEvent.click(redos[redos.length - 1]);
    };
    await redo();
    expect(await screen.findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledWith(
      compressed.payload,
      "(Refaça sua resposta, de outro jeito.)",
      expect.anything(),
      expect.any(AbortSignal),
    );

    // Volta pra lista e abre a conversa cuja foto não coube guardada.
    fireEvent.click(screen.getByRole("button", { name: /Voltar/i }));
    fireEvent.click(screen.getByText("Foto perdida"));
    await redo();
    expect(
      await screen.findByText(/Não guardei essa foto neste celular/i),
    ).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledTimes(1);
    expect(callBinoChatMock).not.toHaveBeenCalled();
  });
});

// Testes do chat do Bino — foto e memória do Bino (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import {
  authMock,
  callBinoChatMock,
  callBinoImageMock,
  compressBinoImageMock,
} from "./binoChatTestSetup";
import { BinoChat } from "@/components/BinoChat";
import { BinoChatError } from "@/lib/binoChat";
import {
  fireEvent,
  render,
  screen,
  waitFor,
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

  it("foto real sem bytes na fila avisa e não trava a pergunta de trás", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Foto do painel",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:03:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "[Foto]",
            imageAttached: true,
            pending: true,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
          {
            id: "m2",
            role: "user",
            text: "Olha esse painel",
            imageAttached: true,
            pending: true,
            createdAt: "2026-12-11T00:01:00.000Z",
          },
          {
            id: "m3",
            role: "user",
            text: "E o diesel, tá caro?",
            pending: true,
            createdAt: "2026-12-11T00:02:00.000Z",
          },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
    localStorage.setItem(
      "bino-chat-pendentes-v2:conta-a",
      JSON.stringify([
        // Marcador no item da fila, bytes perdidos.
        { conversationId: "chat-1", text: "[Foto]", imageAttached: true, messageId: "m1" },
        // Item legado sem marcador: quem prova a foto é a bolha.
        { conversationId: "chat-1", text: "Olha esse painel", messageId: "m2" },
        { conversationId: "chat-1", text: "E o diesel, tá caro?", messageId: "m3" },
      ]),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Foto do painel"));

    // Avisa da foto, não manda placeholder/legenda como texto e a
    // pergunta de trás drena na mesma volta.
    expect(
      await screen.findByText(/Não consegui olhar essa foto que ficou guardada/i),
    ).toBeInTheDocument();
    expect(await screen.findByText("Pode deixar.")).toBeInTheDocument();
    expect(callBinoImageMock).not.toHaveBeenCalled();
    expect(callBinoChatMock).toHaveBeenCalledTimes(1);
    expect(callBinoChatMock).toHaveBeenCalledWith(
      "E o diesel, tá caro?",
      expect.anything(),
    );
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]"),
      ).toEqual([]);
    });
    expect(screen.queryByText(/Aguardando envio/i)).not.toBeInTheDocument();
  });

  it("foto legada na fila sem messageId drena e limpa a bolha pendente", async () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Foto antiga",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          {
            id: "m1",
            role: "user",
            text: "[Foto]",
            imageUrl: compressed.dataUrl,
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
        { conversationId: "chat-1", text: "[Foto]", image: compressed.payload },
      ]),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getByText("Foto antiga"));
    expect(await screen.findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledWith(
      compressed.payload,
      undefined,
      expect.anything(),
    );
    expect(screen.queryByText(/Aguardando envio/i)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]"),
      ).toEqual([]);
    });
  });

  it("limite diário com foto sem bytes: Tentar de novo avisa em vez de mandar texto", async () => {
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
          imageAttached: true,
          messageId: "m1",
          manualOnly: true,
        },
      ]),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.click(screen.getAllByText("Foto")[0]);
    fireEvent.click(await screen.findByTestId("bino-chat-retry"));
    expect(
      await screen.findByText(/Não consegui olhar essa foto que ficou guardada/i),
    ).toBeInTheDocument();
    expect(callBinoImageMock).not.toHaveBeenCalled();
    expect(callBinoChatMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("bino-chat-retry")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]"),
      ).toEqual([]);
    });
  });

  it("foto que não abre na compressão avisa em pt-BR e não anexa nada", async () => {
    compressBinoImageMock.mockRejectedValue(
      new BinoChatError(
        "Não consegui abrir essa foto neste celular. Tenta uma em JPG ou PNG.",
        "imagem_formato_nao_suportado",
      ),
    );
    openNewChat();
    fireEvent.click(screen.getByTestId("bino-chat-attach"));
    const file = new File(["foto"], "painel.heic", { type: "image/heic" });
    fireEvent.change(screen.getByTestId("bino-image-gallery-input"), {
      target: { files: [file] },
    });
    expect(
      (await screen.findAllByText(/Não consegui abrir essa foto/i)).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByTestId("bino-image-preview")).not.toBeInTheDocument();
    expect(callBinoImageMock).not.toHaveBeenCalled();
  });

  it("menu de anexo: Escape fecha, câmera e galeria abrem o seletor certo", async () => {
    openNewChat();
    fireEvent.click(screen.getByTestId("bino-chat-attach"));
    fireEvent.keyDown(screen.getByTestId("bino-attach-menu"), { key: "Escape" });
    expect(screen.queryByTestId("bino-attach-menu")).not.toBeInTheDocument();

    const galleryClick = vi.spyOn(
      screen.getByTestId("bino-image-gallery-input"),
      "click",
    );
    const cameraClick = vi.spyOn(
      screen.getByTestId("bino-image-camera-input"),
      "click",
    );
    fireEvent.click(screen.getByTestId("bino-chat-attach"));
    fireEvent.click(screen.getByTestId("bino-attach-gallery"));
    expect(galleryClick).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("bino-attach-camera"));
    expect(cameraClick).toHaveBeenCalledTimes(1);

    // Foto tirada na câmera entra na prévia igual à da galeria.
    const file = new File(["foto"], "camera.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByTestId("bino-image-camera-input"), {
      target: { files: [file] },
    });
    expect(await screen.findByTestId("bino-image-preview")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-image-remove"));
    expect(screen.queryByTestId("bino-image-preview")).not.toBeInTheDocument();
  });
});

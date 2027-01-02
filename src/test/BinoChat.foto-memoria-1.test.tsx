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
  BINO_GREETING_FIRST,
  BinoChatError,
} from "@/lib/binoChat";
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

  it("anexa com prévia e aviso de privacidade, remove e envia com legenda", async () => {
    openNewChat();
    await attachFromGallery();
    expect(
      screen.getByText(/Evita foto com CPF, placa ou banco\. Mando a foto pro Google analisar\./i),
    ).toBeInTheDocument();
    expect(compressBinoImageMock).toHaveBeenCalledTimes(1);

    // Remover antes de enviar não manda nada.
    fireEvent.click(screen.getByTestId("bino-image-remove"));
    expect(screen.queryByTestId("bino-image-preview")).not.toBeInTheDocument();
    expect(callBinoImageMock).not.toHaveBeenCalled();

    await attachFromGallery();
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Que luz é essa?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledWith(
      compressed.payload,
      "Que luz é essa?",
      [{ role: "bino", text: BINO_GREETING_FIRST }],
      expect.any(AbortSignal),
    );
    // A bolha do usuário mostra a foto e a legenda; a prévia saiu.
    expect(screen.getByTestId("bino-chat-image")).toHaveAttribute(
      "src",
      compressed.dataUrl,
    );
    expect(screen.getByText("Que luz é essa?")).toBeInTheDocument();
    expect(screen.queryByTestId("bino-image-preview")).not.toBeInTheDocument();
    // Guardada neste celular junto da conversa.
    await waitFor(() => {
      expect(localStorage.getItem("bino-chats:v1:conta-a")).toContain(
        "data:image/jpeg;base64,AAAA",
      );
    });
  });

  it("tocar na prévia amplia a foto e fechar volta com legenda intacta", async () => {
    openNewChat();
    await attachFromGallery();
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "nota do diesel" },
    });
    fireEvent.click(screen.getByTestId("bino-image-preview-open"));
    expect(await screen.findByTestId("bino-image-viewer")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-image-viewer-close"));
    expect(screen.queryByTestId("bino-image-viewer")).not.toBeInTheDocument();
    expect(screen.getByTestId("bino-image-preview")).toBeInTheDocument();
    expect(screen.getByTestId("bino-chat-input")).toHaveValue(
      "nota do diesel",
    );
    // Depois de enviada, a foto da bolha amplia no mesmo visualizador.
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(await screen.findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Ampliar a foto que você me mandou/i }),
    );
    expect(await screen.findByTestId("bino-image-viewer")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bino-image-viewer-close"));
    expect(screen.queryByTestId("bino-image-viewer")).not.toBeInTheDocument();
  });

  it("foto na caixinha: fechar só esconde, deslizar restaura e remover revoga o original", async () => {
    const createObjectURL = vi.fn(() => "blob:foto-original");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    try {
      render(<BinoChat />);
      const btn = screen.getByTestId("bino-chat-button");
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
      fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
      fireEvent.click(screen.getByTestId("bino-mini-attach"));
      const file = new File(["foto"], "nota.jpg", { type: "image/jpeg" });
      fireEvent.change(screen.getByTestId("bino-image-gallery-input"), {
        target: { files: [file] },
      });
      expect(await screen.findByTestId("bino-image-preview")).toBeInTheDocument();
      // Ampliar mostra o arquivo original, não a versão comprimida.
      fireEvent.click(screen.getByTestId("bino-image-preview-open"));
      expect(screen.getByTestId("bino-image-viewer-img")).toHaveAttribute(
        "src",
        "blob:foto-original",
      );
      fireEvent.click(screen.getByTestId("bino-image-viewer-close"));
      // Toque fora acidental: foto continua guardada.
      fireEvent.click(screen.getByTestId("bino-dismiss"));
      expect(screen.queryByTestId("bino-image-preview")).not.toBeInTheDocument();
      const medallion = screen.getByTestId("bino-chat-button");
      fireEvent(medallion, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      fireEvent(medallion, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
      fireEvent(medallion, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
      expect(await screen.findByTestId("bino-image-preview")).toBeInTheDocument();
      fireEvent.click(screen.getByTestId("bino-image-remove"));
      expect(screen.queryByTestId("bino-image-preview")).not.toBeInTheDocument();
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:foto-original");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("envia foto sem legenda e não mostra placeholder como texto", async () => {
    openNewChat();
    await attachFromGallery();
    const send = screen.getByTestId("bino-chat-send");
    expect(send).not.toBeDisabled();
    fireEvent.click(send);
    expect(await screen.findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledWith(
      compressed.payload,
      undefined,
      expect.anything(),
      expect.any(AbortSignal),
    );
    expect(screen.getByTestId("bino-chat-image")).toBeInTheDocument();
    expect(screen.queryByText("[Foto]")).not.toBeInTheDocument();
  });

  it("sem sinal, a foto entra na fila e envia sozinha quando o sinal volta", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    openNewChat();
    await attachFromGallery();
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Olha esse painel" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByTestId("bino-chat-image")).toBeInTheDocument();
    expect(screen.getByText(/Aguardando sinal/i)).toBeInTheDocument();
    expect(callBinoImageMock).not.toHaveBeenCalled();
    const queue = JSON.parse(
      localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]",
    ) as Array<{ text: string; image?: unknown }>;
    expect(queue).toHaveLength(1);
    expect(queue[0].text).toBe("Olha esse painel");
    expect(queue[0].image).toEqual(compressed.payload);

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    fireEvent(window, new Event("online"));
    expect(await screen.findByText("Olhei a foto: é o painel.")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledWith(
      compressed.payload,
      "Olha esse painel",
      expect.anything(),
    );
    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem("bino-chat-pendentes-v2:conta-a") ?? "[]"),
      ).toEqual([]);
    });
  });

  it("erro recuperável mantém a foto no Tentar de novo; terminal não oferece retry", async () => {
    callBinoImageMock
      .mockRejectedValueOnce(
        new BinoChatError(
          "Não consegui olhar sua foto agora. Tenta de novo em alguns minutos.",
          "imagem_indisponivel",
        ),
      )
      .mockResolvedValueOnce({ reply: "Agora consegui olhar." });
    openNewChat();
    await attachFromGallery();
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    const retry = await screen.findByTestId("bino-chat-retry");
    fireEvent.click(retry);
    expect(await screen.findByText("Agora consegui olhar.")).toBeInTheDocument();
    expect(callBinoImageMock).toHaveBeenCalledTimes(2);
    expect(callBinoImageMock.mock.calls[1][0]).toEqual(compressed.payload);
  });

  it("foto recusada de vez mostra o motivo sem Tentar de novo da mesma foto", async () => {
    callBinoImageMock.mockRejectedValue(
      new BinoChatError(
        "Não consegui olhar essa foto. Tenta mandar de novo, com ela bem nítida.",
        "imagem_invalida",
      ),
    );
    openNewChat();
    await attachFromGallery();
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    expect(
      await screen.findByText(/Não consegui olhar essa foto/i),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("bino-chat-retry")).not.toBeInTheDocument();
    expect(screen.getByTestId("bino-chat-image")).toBeInTheDocument();
  });
});

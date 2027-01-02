// Testes do chat do Bino — cobertura do chat do Bino (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import {
  authMock,
  callBinoChatMock,
  callBinoAudioMock,
  callBinoVoiceMock,
} from "./binoChatTestSetup";
import { BinoChat } from "@/components/BinoChat";
import {
  act,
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

describe("cobertura do chat do Bino", () => {
  const seedOneChat = () => {
    const seeded = [
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:00:00.000Z" },
          { id: "m2", role: "bino", text: "Tem sim, no km 120.", createdAt: "2026-12-11T00:01:00.000Z" },
        ],
      },
    ];
    localStorage.setItem("bino-chats:v1:conta-a", JSON.stringify(seeded));
  };

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
    authMock.user = { id: "conta-a" };
    callBinoChatMock.mockReset();
    callBinoChatMock.mockResolvedValue("Pode deixar, vou te ajudar com esse frete.");
    callBinoAudioMock.mockReset();
    callBinoAudioMock.mockResolvedValue({
      reply: "Ouvi sim, parceiro. Pode deixar.",
      transcript: "Pergunta em áudio",
    });
    callBinoAudioMock.mockReset();
    callBinoAudioMock.mockResolvedValue({
      reply: "Ouvi sim, parceiro. Pode deixar.",
      transcript: "Pergunta em áudio",
    });
    callBinoVoiceMock.mockReset();
    callBinoVoiceMock.mockRejectedValue(new Error("voz fora"));
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
  });

  const openList = () => {
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
  };

  const swipeSideToComposer = () => {
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
    return btn;
  };

  it("cancelar o deslize: X e repetir pro lado fecham a caixa de digitar", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    const swipeSide = () => {
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
      fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
    };
    swipeSide();
    fireEvent.click(screen.getByRole("button", { name: /Fechar a caixa de digitar/i }));
    expect(screen.queryByPlaceholderText(/^Fala ou digita…$/i)).toBeNull();
    swipeSide();
    expect(screen.getByPlaceholderText(/^Fala ou digita…$/i)).toBeTruthy();
    swipeSide();
    expect(screen.queryByPlaceholderText(/^Fala ou digita…$/i)).toBeNull();
  });

  it("segurar entra em modo arrastar: arrasta, solta, salva e não abre nada", () => {
    vi.useFakeTimers();
    try {
      render(<BinoChat />);
      const btn = screen.getByTestId("bino-chat-button");
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      act(() => { vi.advanceTimersByTime(350); });
      // Feedback claro do modo arrastar, sem abrir chat nem voz.
      expect(screen.getByTestId("bino-drag-hint")).toBeTruthy();
      expect(btn.getAttribute("data-dragging")).toBe("true");
      expect(screen.queryByTestId("bino-hint-up")).toBeNull();
      expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
      fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 500, clientY: 400 }));
      fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 500, clientY: 400 }));
      fireEvent.click(btn);
      // Soltou: dica some, posição salva, clique suprimido.
      expect(screen.queryByTestId("bino-drag-hint")).toBeNull();
      expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
      const saved = JSON.parse(localStorage.getItem("bino-medallion-pos") ?? "null") as { x: number; y: number } | null;
      expect(saved).not.toBeNull();
      expect(saved?.x).toBeGreaterThan(8);
      // Dicas de deslize voltam na bolinha.
      expect(screen.getByTestId("bino-hint-up")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("segurar e soltar sem arrastar não abre o chat nem grava voz", () => {
    vi.useFakeTimers();
    try {
      render(<BinoChat />);
      const btn = screen.getByTestId("bino-chat-button");
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      act(() => { vi.advanceTimersByTime(600); });
      expect(screen.getByTestId("bino-drag-hint")).toBeTruthy();
      fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 300, clientY: 600 }));
      fireEvent.click(btn);
      expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
      expect(callBinoAudioMock).not.toHaveBeenCalled();
      // Sem arrastar, nada é fixado/salvo.
      expect(localStorage.getItem("bino-medallion-pos")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("dica de arrasto fica fora do fluxo: medalhão não salta no lado esquerdo", () => {
    vi.useFakeTimers();
    try {
      render(<BinoChat />);
      const btn = screen.getByTestId("bino-chat-button");
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      act(() => { vi.advanceTimersByTime(350); });
      expect(screen.getByTestId("bino-drag-hint").className).toContain("absolute");
      fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 300, clientY: 600 }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancelar o arrasto não consome o próximo clique", () => {
    vi.useFakeTimers();
    try {
      render(<BinoChat />);
      const btn = screen.getByTestId("bino-chat-button");
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      act(() => { vi.advanceTimersByTime(350); });
      fireEvent(btn, new MouseEvent("pointercancel", { bubbles: true, clientX: 300, clientY: 600 }));
      expect(screen.queryByTestId("bino-drag-hint")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
    fireEvent.click(screen.getByTestId("bino-chat-button"));
    expect(screen.getByRole("dialog", { name: /Chat do Bino/i })).toBeTruthy();
  });

  it("setas do teclado reposicionam o medalhão e salvam", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    btn.focus();
    fireEvent.keyDown(btn, { key: "ArrowRight" });
    const saved = JSON.parse(localStorage.getItem("bino-medallion-pos") ?? "null") as { x: number; y: number } | null;
    // jsdom: medalhão nasce em 0,0; uma seta anda 16 px e salva.
    expect(saved?.x).toBe(16);
    fireEvent.keyDown(btn, { key: "ArrowRight" });
    const saved2 = JSON.parse(localStorage.getItem("bino-medallion-pos") ?? "null") as { x: number; y: number } | null;
    expect(saved2?.x).toBe(32);
    expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
  });

  it("abrir clicando NÃO abre o teclado sozinho; enviar fecha o teclado", async () => {
    render(<BinoChat />);
    fireEvent.click(screen.getByTestId("bino-chat-button"));
    const input = await screen.findByTestId("bino-chat-input");
    expect(document.activeElement).not.toBe(input);
    // Usuário toca pra digitar, envia: teclado fecha (blur).
    input.focus();
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "Opa" } });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalled());
    expect(document.activeElement).not.toBe(input);
  });

  it("caixinha do deslize não abre teclado sozinha; enviar fecha", async () => {
    render(<BinoChat />);
    swipeSideToComposer();
    const composer = screen.getByPlaceholderText(/^Fala ou digita…$/i);
    expect(document.activeElement).not.toBe(composer);
    composer.focus();
    fireEvent.change(composer, { target: { value: "Opa" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    await screen.findByTestId("bino-mini");
    expect(document.activeElement).not.toBe(composer);
  });

  it("opção rápida abre o chat com o pedido pronto", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 540 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 520 }));
    fireEvent.click(screen.getByRole("button", { name: /Resumo geral/i }));
    expect(screen.getByDisplayValue(/resumo geral/i)).toBeTruthy();
  });
});

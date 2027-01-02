// Testes do chat do Bino — cobertura do chat do Bino (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import {
  authMock,
  callBinoChatMock,
  callBinoAudioMock,
  callBinoVoiceMock,
} from "./binoChatTestSetup";
import { BinoChat } from "@/components/BinoChat";
import { BinoChatError } from "@/lib/binoChat";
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

  it("ações da resposta: copiar, gostei, refazer e mais curta", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const speak = vi.fn();
    const cancelSpeech = vi.fn();
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak,
        cancel: cancelSpeech,
        getVoices: () => [{ lang: "pt-BR", name: "Voz BR" }],
      },
    });
    class UtteranceMock {
      lang = "";
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(public text: string) {}
    }
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: UtteranceMock,
    });
    // O componente lê o construtor global, igual ao navegador.
    vi.stubGlobal("SpeechSynthesisUtterance", UtteranceMock);
    // Bip de PX do fallback: conta os osciladores que tocaram.
    const beepStarts: number[] = [];
    class FakeBeepContext {
      state = "running";
      currentTime = 0;
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      createOscillator() {
        return {
          type: "",
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: (when: number) => beepStarts.push(when),
          stop: vi.fn(),
        };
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
      value: FakeBeepContext,
    });
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Quanto gasto de diesel?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    await screen.findByText("Pode deixar, vou te ajudar com esse frete.");

    const copies = screen.getAllByTestId("bino-action-copy");
    fireEvent.click(copies[copies.length - 1]);
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        "Pode deixar, vou te ajudar com esse frete.",
      ),
    );
    expect(await screen.findByText("Resposta copiada")).toBeInTheDocument();
    expect(copies[copies.length - 1]).toHaveAttribute("aria-label", "Copiado");

    const listens = screen.getAllByTestId("bino-action-listen");
    const listen = listens[listens.length - 1];
    fireEvent.click(listen);
    // Minha voz (Gemini) falhou no mock: aviso honesto e texto na
    // tela — voz genérica do celular nunca fala no lugar do Bino.
    expect(
      await screen.findByText(/Minha voz não carregou com esse sinal/i),
    ).toBeInTheDocument();
    expect(callBinoVoiceMock).toHaveBeenCalledWith(
      "Pode deixar, vou te ajudar com esse frete.",
      expect.any(AbortSignal),
    );
    expect(speak).not.toHaveBeenCalled();
    expect(cancelSpeech).not.toHaveBeenCalled();
    expect(beepStarts).toHaveLength(0);
    expect(listen).toHaveAttribute("aria-label", "Ouvir resposta");
    await waitFor(() =>
      expect(listen).toHaveAttribute("aria-label", "Ouvir resposta"),
    );

    const likes = screen.getAllByTestId("bino-action-like");
    fireEvent.click(likes[likes.length - 1]);
    await waitFor(() =>
      expect(likes[likes.length - 1]).toHaveAttribute("aria-pressed", "true"),
    );
    await waitFor(() => {
      const saved = localStorage.getItem("bino-chats:v1:conta-a") ?? "";
      expect(saved).toContain('"feedback":"gostei"');
    });

    callBinoChatMock.mockResolvedValueOnce("Resposta refeita, parceiro.");
    const menus = screen.getAllByTestId("bino-action-redo-menu");
    fireEvent.click(menus[menus.length - 1]);
    const redos = screen.getAllByTestId("bino-action-redo");
    fireEvent.click(redos[redos.length - 1]);
    expect(await screen.findByText("Resposta refeita, parceiro.")).toBeInTheDocument();
    expect(callBinoChatMock).toHaveBeenLastCalledWith(
      expect.stringContaining("Quanto gasto de diesel?"),
      expect.anything(),
      expect.any(AbortSignal),
    );

    callBinoChatMock.mockResolvedValueOnce("Curta.");
    const menus2 = screen.getAllByTestId("bino-action-redo-menu");
    fireEvent.click(menus2[menus2.length - 1]);
    const shorters = screen.getAllByTestId("bino-action-shorter");
    fireEvent.click(shorters[shorters.length - 1]);
    expect(await screen.findByText("Curta.")).toBeInTheDocument();
    expect(callBinoChatMock).toHaveBeenLastCalledWith(
      expect.stringContaining("bem mais curto"),
      expect.anything(),
      expect.any(AbortSignal),
    );
  });

  it("Parar cancela a espera e a pergunta fica com Tentar de novo", async () => {
    callBinoChatMock.mockImplementation(
      (_text: string, _history: unknown, signal?: AbortSignal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () =>
            reject(
              new BinoChatError(
                "Parei por aqui. Sua pergunta está guardada, é só tentar de novo quando quiser.",
                "cancelado",
              ),
            ),
          );
        }),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Pergunta demorada" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    fireEvent.click(await screen.findByTestId("bino-action-stop"));
    expect(await screen.findByTestId("bino-chat-retry")).toBeInTheDocument();
    expect(screen.getAllByText("Pergunta demorada").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("bino-action-stop")).not.toBeInTheDocument();
  });

  it("não gostei marca e desmarca; copiar falhando avisa sem travar", async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("sem permissão")) },
    });
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "E esse pedágio?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));
    await screen.findByText("Pode deixar, vou te ajudar com esse frete.");

    const dislikes = screen.getAllByTestId("bino-action-dislike");
    const dislike = dislikes[dislikes.length - 1];
    fireEvent.click(dislike);
    await waitFor(() => expect(dislike).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(dislike);
    await waitFor(() => expect(dislike).toHaveAttribute("aria-pressed", "false"));

    const copies = screen.getAllByTestId("bino-action-copy");
    fireEvent.click(copies[copies.length - 1]);
    expect(await screen.findByText(/Não consegui copiar agora/i)).toBeInTheDocument();
  });

  it("menu da conversa: setas navegam e Escape fecha só o menu", () => {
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
    fireEvent.click(
      screen.getByRole("button", { name: /Opções da conversa Tem blitz na BR-101\?/i }),
    );
    const menu = screen.getByRole("menu", { name: /Opções da conversa/i });
    expect(document.activeElement).toBe(menu);
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(
      screen.getByRole("menuitem", { name: /Renomear conversa/i }),
    );
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" });
    expect(document.activeElement).toBe(
      screen.getByRole("menuitem", { name: /Excluir conversa/i }),
    );
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowUp" });
    expect(document.activeElement).toBe(
      screen.getByRole("menuitem", { name: /Renomear conversa/i }),
    );
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: /Opções da conversa/i })).toBeNull();
    // O chat continua aberto: Escape local não fecha a janela inteira.
    expect(screen.getByRole("dialog", { name: /Chat do Bino/i })).toBeInTheDocument();
  });

  it("movimento reduzido ligado no sistema troca o vídeo pelo pôster", () => {
    let listener: ((event: { matches: boolean }) => void) | undefined;
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: (_: string, cb: typeof listener) => {
        listener = cb;
      },
      removeEventListener: () => undefined,
    })) as typeof window.matchMedia;
    try {
      const { container } = render(<BinoChat />);
      expect(container.querySelectorAll("video")).toHaveLength(2);
      act(() => listener?.({ matches: true }));
      expect(container.querySelectorAll("video")).toHaveLength(0);
      expect(container.querySelector("img")?.getAttribute("src")).toBe(
        "/branding/bino/animacoes/00_poster_bino.webp",
      );
    } finally {
      window.matchMedia = original;
    }
  });
});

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

  it("conversa compacta continua ali e tocar na resposta expande pro chat cheio", async () => {
    render(<BinoChat />);
    swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), { target: { value: "Opa" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    const mini = await screen.findByTestId("bino-mini");
    await within(mini).findByText(/Pode deixar, vou te ajudar/i);
    // Segunda mensagem na mesma conversa compacta, sem tela cheia.
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), { target: { value: "E o pedágio?" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("dialog", { name: /Chat do Bino/i })).toBeNull();
    // Tocar na resposta abre a conversa inteira, com o histórico.
    await waitFor(() =>
      expect(
        within(screen.getByTestId("bino-mini")).getAllByRole("button", {
          name: /Abrir a conversa inteira/i,
        }),
      ).toHaveLength(2),
    );
    const replies = within(screen.getByTestId("bino-mini")).getAllByRole("button", { name: /Abrir a conversa inteira/i });
    fireEvent.click(replies[replies.length - 1]);
    expect(await screen.findByRole("dialog", { name: /Chat do Bino/i })).toBeTruthy();
    expect(screen.getAllByText("E o pedágio?").length).toBeGreaterThan(0);
  });

  it("enviar de novo enquanto o Bino responde não perde nenhuma pergunta", async () => {
    let release: (value: string) => void = () => {};
    callBinoChatMock.mockImplementationOnce(
      () => new Promise<string>((resolve) => { release = resolve; }),
    );
    render(<BinoChat />);
    swipeSideToComposer();
    const send = (text: string) => {
      fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), { target: { value: text } });
      fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    };
    send("Primeira?");
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(1));
    send("Segunda?");
    send("Terceira?");
    release("Resposta um.");
    await waitFor(() => expect(callBinoChatMock).toHaveBeenCalledTimes(3));
    expect(callBinoChatMock.mock.calls.map((call) => call[0])).toEqual([
      "Primeira?",
      "Segunda?",
      "Terceira?",
    ]);
  });

  it("expandir leva o rascunho da miniatura pro chat cheio", async () => {
    render(<BinoChat />);
    swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), { target: { value: "Opa" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    const mini = await screen.findByTestId("bino-mini");
    await within(mini).findByText(/Pode deixar, vou te ajudar/i);
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), { target: { value: "rascunho importante" } });
    fireEvent.click(within(mini).getByRole("button", { name: /^Abrir conversa$/i }));
    expect(await screen.findByRole("dialog", { name: /Chat do Bino/i })).toBeTruthy();
    expect(screen.getByTestId("bino-chat-input")).toHaveValue("rascunho importante");
  });

  it("fechar a caixinha só esconde: deslizar de novo restaura o rascunho", () => {
    render(<BinoChat />);
    const btn = swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), {
      target: { value: "rascunho que não some" },
    });
    // Toque fora acidental fecha sem descartar.
    fireEvent.click(screen.getByTestId("bino-dismiss"));
    expect(screen.queryByPlaceholderText(/^Fala ou digita…$/i)).toBeNull();
    swipeSideToComposer();
    expect(screen.getByPlaceholderText(/^Fala ou digita…$/i)).toHaveValue(
      "rascunho que não some",
    );
    // X também só esconde.
    fireEvent.click(
      screen.getByRole("button", { name: /Fechar a caixa de digitar/i }),
    );
    swipeSideToComposer();
    expect(screen.getByPlaceholderText(/^Fala ou digita…$/i)).toHaveValue(
      "rascunho que não some",
    );
    expect(btn).toBeTruthy();
  });

  it("clicar no medalhão com rascunho abre direto na conversa, sem lista", async () => {
    render(<BinoChat />);
    const btn = swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), {
      target: { value: "legenda guardada" },
    });
    fireEvent.click(screen.getByTestId("bino-dismiss"));
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent.click(btn);
    expect(
      await screen.findByRole("dialog", { name: /Chat do Bino/i }),
    ).toBeTruthy();
    expect(screen.getByTestId("bino-chat-input")).toHaveValue(
      "legenda guardada",
    );
  });

  it("rascunho do chat cheio não mistura com o texto da caixinha", async () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent.click(btn);
    fireEvent.change(await screen.findByTestId("bino-chat-input"), {
      target: { value: "rascunho da conversa antiga" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Fechar o chat do Bino/i }),
    );
    swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), {
      target: { value: "texto da caixinha" },
    });
    fireEvent.click(screen.getByTestId("bino-dismiss"));
    const medallion = screen.getByTestId("bino-chat-button");
    fireEvent(medallion, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(medallion, new MouseEvent("pointerup", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent.click(medallion);
    expect(btn).toBeTruthy();
    expect(await screen.findByTestId("bino-chat-input")).toHaveValue(
      "texto da caixinha",
    );
  });

  it("fechar a miniatura e deslizar de novo volta pra mesma conversa", async () => {
    render(<BinoChat />);
    swipeSideToComposer();
    fireEvent.change(screen.getByPlaceholderText(/^Fala ou digita…$/i), {
      target: { value: "Opa" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pro Bino/i }));
    const mini = await screen.findByTestId("bino-mini");
    await within(mini).findByText(/Pode deixar, vou te ajudar/i);
    fireEvent.click(screen.getByTestId("bino-dismiss"));
    expect(screen.queryByTestId("bino-mini")).toBeNull();
    swipeSideToComposer();
    const restored = await screen.findByTestId("bino-mini");
    expect(within(restored).getByText("Opa")).toBeTruthy();
    expect(
      within(restored).getByText(/Pode deixar, vou te ajudar/i),
    ).toBeTruthy();
  });

  it("medalhão acompanha o dedo no deslize e volta ao soltar", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 250, clientY: 602 }));
    const wrap = screen.getByTestId("bino-medallion-wrap");
    expect(wrap.style.transform).toContain("translate(-17.5px");
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
    expect(screen.getByTestId("bino-medallion-wrap").style.transform).toContain("translate(0px, 0px)");
  });

  it("bolinha mostra dica permanente de deslize: setinha pra cima e pro lado", () => {
    render(<BinoChat />);
    const up = screen.getByTestId("bino-hint-up");
    const side = screen.getByTestId("bino-hint-side");
    expect(up.className).toContain("bino-hint-up");
    expect(side.className).toContain("bino-hint-side-left");
    // Dica é só visual: quem usa leitor de tela ouve os gestos no botão.
    expect(screen.getByTestId("bino-chat-button")).toHaveAccessibleName(
      /deslize para cima para opções rápidas, deslize para o lado/i,
    );
  });

  it("dica de deslize sai quando o painel abre e volta na bolinha", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 540 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 520 }));
    expect(screen.queryByTestId("bino-hint-up")).toBeNull();
    expect(screen.queryByTestId("bino-hint-side")).toBeNull();
    // Aberto, a flechinha vira pra baixo: deslizar pra baixo fecha.
    const down = screen.getByTestId("bino-hint-down");
    expect(down.className).toContain("bino-hint-down");
  });

  it("cancelar o deslize: tocar fora fecha o painel de opções", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 540 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 520 }));
    expect(screen.getByRole("region", { name: /Opções rápidas/i })).toBeTruthy();
    fireEvent.click(screen.getByTestId("bino-dismiss"));
    expect(screen.queryByRole("region", { name: /Opções rápidas/i })).toBeNull();
    expect(screen.getByTestId("bino-hint-up")).toBeTruthy();
  });

  it("cancelar o deslize: deslizar pra baixo fecha a caixa de digitar", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
    expect(screen.getByPlaceholderText(/^Fala ou digita…$/i)).toBeTruthy();
    fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
    fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 670 }));
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 690 }));
    expect(screen.queryByPlaceholderText(/^Fala ou digita…$/i)).toBeNull();
  });

  it("cancelar o deslize: botão fechar e repetir o gesto fecham o painel", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    const swipeUp = () => {
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 540 }));
      fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 520 }));
    };
    swipeUp();
    fireEvent.click(screen.getByRole("button", { name: /Fechar opções rápidas/i }));
    expect(screen.queryByRole("region", { name: /Opções rápidas/i })).toBeNull();
    swipeUp();
    expect(screen.getByRole("region", { name: /Opções rápidas/i })).toBeTruthy();
    swipeUp();
    expect(screen.queryByRole("region", { name: /Opções rápidas/i })).toBeNull();
  });

  it("dica durante o gesto diz fechar quando soltar vai fechar", () => {
    render(<BinoChat />);
    const btn = screen.getByTestId("bino-chat-button");
    const swipeUp = (release: boolean) => {
      fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
      fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 302, clientY: 540 }));
      if (release) fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 520 }));
    };
    swipeUp(true);
    expect(screen.getByRole("region", { name: /Opções rápidas/i })).toBeTruthy();
    swipeUp(false);
    expect(screen.getByText(/Solta pra fechar as opções/i)).toBeTruthy();
    fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 302, clientY: 520 }));
    expect(screen.queryByRole("region", { name: /Opções rápidas/i })).toBeNull();
  });
});

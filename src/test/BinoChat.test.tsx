import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BinoChat } from "@/components/BinoChat";

const authMock = vi.hoisted(() => ({
  user: { id: "conta-a" } as { id: string } | null,
}));

const callBinoChatMock = vi.hoisted(() => vi.fn());

vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({ user: authMock.user }),
}));

vi.mock("@/lib/binoChat", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/binoChat")>();
  return { ...actual, callBinoChat: callBinoChatMock };
});

vi.mock("@/lib/icons", () => ({
  FontAwesomeIcon: ({ className }: { className?: string }) => (
    <span aria-hidden="true" className={className} data-testid="bino-icon" />
  ),
  iconMessageCircle: {},
  iconSend: {},
  iconX: {},
}));

describe("chat do Bino", () => {
  beforeEach(() => {
    localStorage.clear();
    authMock.user = { id: "conta-a" };
    callBinoChatMock.mockReset();
    callBinoChatMock.mockResolvedValue("Pode deixar, vou te ajudar com esse frete.");
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("mostra o botão do Bino e abre o chat com a saudação da primeira vez", () => {
    render(<BinoChat />);

    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    expect(screen.getByRole("dialog", { name: /Chat do Bino/i })).toBeInTheDocument();
    expect(
      screen.getByText(/Fala! Sou o Bino, teu copiloto aqui no Space-Truck/i),
    ).toBeInTheDocument();
    // Saudação e subtítulo do cabeçalho usam "tuas contas", nunca "dinheiro".
    expect(screen.getAllByText(/tuas contas/i)).toHaveLength(2);
  });

  it("envia a pergunta e mostra a resposta do Bino", async () => {
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Esse frete vale a pena?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByText("Esse frete vale a pena?")).toBeInTheDocument();
    expect(callBinoChatMock).toHaveBeenCalledWith("Esse frete vale a pena?");
    expect(
      await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
    ).toBeInTheDocument();
  });

  it("sem sinal, guarda a pergunta e avisa que será enviada sozinha", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Tem blitz na BR-101?" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByText("Tem blitz na BR-101?")).toBeInTheDocument();
    expect(callBinoChatMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("bino-chat-pending-notice")).toHaveTextContent(/Sem sinal/);
    expect(screen.getByText("Aguardando envio")).toBeInTheDocument();
    await waitFor(() => {
      expect(JSON.parse(localStorage.getItem("bino-chat-pendentes:conta-a") ?? "[]")).toEqual([
        "Tem blitz na BR-101?",
      ]);
    });
  });

  it("quando a IA falha, mostra frase simples e nunca o erro técnico", async () => {
    callBinoChatMock.mockRejectedValue(
      new Error("Edge Function returned a non-2xx status code"),
    );
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    fireEvent.change(screen.getByTestId("bino-chat-input"), {
      target: { value: "Oi, Bino" },
    });
    fireEvent.click(screen.getByTestId("bino-chat-send"));

    expect(await screen.findByTestId("bino-chat-error")).toHaveTextContent(
      /Não consegui falar com o Bino agora/i,
    );
    expect(screen.queryByText(/non-2xx/i)).not.toBeInTheDocument();
  });

  it("sem login, não chama a função e pede login", () => {
    authMock.user = null;
    render(<BinoChat />);
    fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));

    expect(screen.getByText("Faça login para usar o Bino.")).toBeInTheDocument();
    expect(callBinoChatMock).not.toHaveBeenCalled();
  });
});

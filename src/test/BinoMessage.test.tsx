import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BinoMessage } from "@/components/BinoMessage";

describe("bolha de mensagem do Bino", () => {
  it("desenha código, itálico e listas em vez de mostrar a marcação crua", () => {
    render(
      <BinoMessage
        text={"Vai em `Operação` e confere *com calma*:\n- diesel\n- pedágio\n\nDepois:\n1. abre o detalhe\n2. lança a despesa"}
      />,
    );

    expect(document.body.textContent).not.toContain("`");
    expect(document.body.textContent).not.toContain("*");
    const code = screen.getByText("Operação");
    expect(code.tagName).toBe("CODE");
    const italic = screen.getByText("com calma");
    expect(italic.tagName).toBe("EM");
    expect(screen.getByText("diesel").closest("ul")).not.toBeNull();
    expect(screen.getByText("abre o detalhe").closest("ol")).not.toBeNull();
  });

  it("com animação, revela a resposta e avisa quando termina de digitar", async () => {
    const onTypingDone = vi.fn();
    render(
      <BinoMessage text="Pode deixar, vou te ajudar com esse frete." animate onTypingDone={onTypingDone} />,
    );

    expect(
      await screen.findByText("Pode deixar, vou te ajudar com esse frete."),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(onTypingDone).toHaveBeenCalled();
    });
  });

  it("termo do PX aparece clicável e o toque mostra e fecha o significado", () => {
    render(<BinoMessage text="Posi! Tá no QAP aí, câmbio?" />);

    const qap = screen.getByRole("button", { name: "QAP: ver significado" });
    expect(qap.className).toContain("text-sky-700");
    expect(screen.queryByRole("note")).toBeNull();

    fireEvent.click(qap);
    const nota = screen.getByRole("note", { name: "Significado de QAP" });
    expect(nota.textContent).toContain("na escuta");

    fireEvent.click(screen.getByRole("button", { name: "Fechar significado" }));
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("sinal de fechar (gravar/enviar) fecha o significado aberto", () => {
    const { rerender } = render(
      <BinoMessage text="Posi! Tá no QAP aí, câmbio?" fecharGlossarioSinal={0} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "QAP: ver significado" }));
    expect(screen.getByRole("note")).toBeInTheDocument();

    rerender(
      <BinoMessage text="Posi! Tá no QAP aí, câmbio?" fecharGlossarioSinal={1} />,
    );
    expect(screen.queryByRole("note")).toBeNull();
  });
});

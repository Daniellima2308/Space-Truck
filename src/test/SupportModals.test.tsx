import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
const toast = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => invoke(...args) } },
}));
vi.mock("@/hooks/use-toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

import { SupportModal } from "@/components/SupportModals";

function renderModal(onClose = vi.fn()) {
  render(
    <SupportModal
      kind="Dúvida"
      title="Falar com o Suporte"
      placeholder="Descreva sua dúvida ou problema..."
      buttonLabel="Enviar Mensagem"
      buttonClassName="gradient-profit text-primary-foreground"
      onClose={onClose}
    />,
  );
  return onClose;
}

describe("SupportModal", () => {
  it("limita a mensagem em 5000 caracteres", () => {
    renderModal();
    expect(screen.getByPlaceholderText(/Descreva/)).toHaveAttribute("maxLength", "5000");
  });

  it("sucesso limpa e fecha", async () => {
    invoke.mockResolvedValue({ data: { notified: true }, error: null });
    const onClose = renderModal();
    fireEvent.change(screen.getByPlaceholderText(/Descreva/), { target: { value: "oi" } });
    fireEvent.click(screen.getByText("Enviar Mensagem"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("erro preserva o texto e não fecha", async () => {
    invoke.mockResolvedValue({ data: null, error: new Error("400") });
    const onClose = renderModal();
    const field = screen.getByPlaceholderText(/Descreva/);
    fireEvent.change(field, { target: { value: "não apaga" } });
    fireEvent.click(screen.getByText("Enviar Mensagem"));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
    expect(field).toHaveValue("não apaga");
  });

  it("guardado sem aviso fecha nomeando o registro", async () => {
    invoke.mockResolvedValue({ data: { notified: false }, error: null });
    const onClose = renderModal();
    fireEvent.change(screen.getByPlaceholderText(/Descreva/), { target: { value: "oi" } });
    fireEvent.click(screen.getByText("Enviar Mensagem"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toast.mock.calls.at(-1)?.[0].description).toContain("guardada");
  });
});

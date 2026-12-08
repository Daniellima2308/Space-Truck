import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FinishTripModal } from "@/components/FinishTripModal";

describe("FinishTripModal", () => {
  it("destaca trechos planned pendentes e exige confirmação explícita", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);

    render(
      <FinishTripModal
        open
        onClose={vi.fn()}
        minKm={1200}
        activeFreight={{ origin: "São Paulo", destination: "Goiânia" }}
        pendingFreights={[
          { id: "planned-1", origin: "Goiânia", destination: "Belém" },
        ]}
        onConfirm={onConfirm}
      />,
    );

    expect(
      screen.getByText("Existem trechos ainda não iniciados"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Goiânia → Belém/),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/KM do painel agora/i), {
      target: { value: "1400" },
    });
    fireEvent.click(screen.getByRole("button", { name: /finalizar viagem/i }));

    expect(
      await screen.findByText(/Confirme primeiro que os trechos não iniciados devem ficar fora do consolidado final/i),
    ).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByLabelText(/Entendi que os trechos não iniciados não entram no fechamento final desta viagem/i),
    );
    fireEvent.click(screen.getByRole("button", { name: /finalizar viagem/i }));

    expect(onConfirm).toHaveBeenCalledWith({
      km: 1400,
      allowPendingPlanned: true,
    });
  });

  it("mostra erro claro quando o KM fica abaixo da referência mínima", async () => {
    render(
      <FinishTripModal
        open
        onClose={vi.fn()}
        minKm={2500}
        activeFreight={null}
        pendingFreights={[]}
        onConfirm={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText(/KM do painel agora/i), {
      target: { value: "2400" },
    });
    fireEvent.click(screen.getByRole("button", { name: /finalizar viagem/i }));

    expect(
      await screen.findByText("O KM de chegada precisa ser no mínimo 2.500."),
    ).toBeInTheDocument();
  });

  it("mantém o KM e oferece suporte quando a gravação não é confirmada", async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error("internal SQL detail"));
    render(
      <FinishTripModal open onClose={vi.fn()} minKm={1000} activeFreight={null} onConfirm={onConfirm} />,
    );
    const input = screen.getByPlaceholderText(/KM do painel agora/i);
    fireEvent.change(input, { target: { value: "1400" } });
    fireEvent.click(screen.getByRole("button", { name: /finalizar viagem/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/não foi possível confirmar/i);
    expect(screen.getByRole("link", { name: /relatar problema ao suporte/i })).toHaveAttribute("href", "/help/solicitacao/problema");
    expect(input).toHaveValue(1400);
    expect(screen.queryByText(/internal SQL detail/i)).not.toBeInTheDocument();
  });


  it("impede envio duplicado enquanto aguarda o servidor", async () => {
    let release!: (value: boolean) => void;
    const onConfirm = vi.fn(() => new Promise<boolean>((resolve) => { release = resolve; }));
    const onClose = vi.fn();
    render(<FinishTripModal open onClose={onClose} minKm={1000} activeFreight={null} onConfirm={onConfirm} />);
    const input = screen.getByPlaceholderText(/KM do painel agora/i);
    fireEvent.change(input, { target: { value: "1400" } });
    const button = screen.getByRole("button", { name: "Finalizar viagem" });
    fireEvent.click(button);
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    await act(async () => release(false));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(input).toHaveValue(1400);
    await waitFor(() => expect(button).not.toBeDisabled());
  });

  it("mostra validação de domínio sem suporte ou perda do KM", async () => {
    const onConfirm = vi.fn().mockResolvedValue({ validationMessage: "Confira o histórico de KM." });
    render(<FinishTripModal open onClose={vi.fn()} minKm={1000} activeFreight={null} onConfirm={onConfirm} />);
    const input = screen.getByPlaceholderText(/KM do painel agora/i);
    fireEvent.change(input, { target: { value: "1400" } });
    fireEvent.click(screen.getByRole("button", { name: "Finalizar viagem" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Confira o histórico de KM.");
    expect(screen.queryByRole("link", { name: /relatar problema ao suporte/i })).not.toBeInTheDocument();
    expect(input).toHaveValue(1400);
    expect(screen.getByRole("button", { name: "Finalizar viagem" })).not.toBeDisabled();
  });

  it("viagem já encerrada não permite repetir nem sugere problema de conexão", async () => {
    const onConfirm = vi.fn().mockResolvedValue("already_finished");
    render(<FinishTripModal open onClose={vi.fn()} minKm={1000} activeFreight={null} onConfirm={onConfirm} />);
    const input = screen.getByPlaceholderText(/KM do painel agora/i);
    fireEvent.change(input, { target: { value: "1400" } });
    fireEvent.click(screen.getByRole("button", { name: "Finalizar viagem" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/já foi encerrada/i);
    expect(screen.getByRole("button", { name: "Viagem encerrada" })).toBeDisabled();
    expect(screen.queryByRole("link", { name: /relatar problema ao suporte/i })).not.toBeInTheDocument();
    expect(input).toHaveValue(1400);
  });
});

import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { deleteTripRequest, useActionConfirmation } from "@/hooks/useActionConfirmation";

describe("Confirmações do Space Truck", () => {
  it("ignora toque repetido e volta ao botão de origem no cancelamento", async () => {
    const finished = vi.fn();
    function Example() {
      const { ask, dialog } = useActionConfirmation();
      return <><button onClick={() => void ask(deleteTripRequest).then(finished)}>Abrir</button>{dialog}</>;
    }
    render(<Example />);
    const button = screen.getByText("Abrir");
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Cancelar" })).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(button).toHaveFocus());
    expect(finished.mock.calls).toEqual([[false], [false]]);
  });

  it("cancela se mudar a conta, a fila ou a tela, inclusive para respostas atrasadas", async () => {
    const hook = renderHook(({ account, queue }) => useActionConfirmation(account, queue), {
      initialProps: { account: "A", queue: "" },
    });
    const first = hook.result.current.ask;
    let pending!: Promise<boolean>;
    act(() => { pending = first(deleteTripRequest); });
    hook.rerender({ account: "B", queue: "" });
    await expect(pending).resolves.toBe(false);
    await expect(first(deleteTripRequest)).resolves.toBe(false);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    act(() => { pending = hook.result.current.ask(deleteTripRequest); });
    hook.rerender({ account: "B", queue: "1" });
    await expect(pending).resolves.toBe(false);
    act(() => { pending = hook.result.current.ask(deleteTripRequest); });
    hook.unmount();
    await expect(pending).resolves.toBe(false);
  });
});

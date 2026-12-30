import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { ScreenLoading } from "@/components/ScreenLoading";
import { Progress } from "@/components/ui/progress";

test.each(["account", "panel", "list"] as const)("espera de %s não inventa números nem ações", layout => {
  render(<ScreenLoading layout={layout} label="Carregando painel" />);
  expect(screen.getByRole("status", { name: "Carregando painel" })).toBeInTheDocument();
  const message = screen.getByText("Carregando painel…");
  expect(message.closest('[aria-hidden="true"]')).toBeNull();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByText(/R\$|%/)).toBeNull();
});

test("a barra informa o valor de fato e reconhece espera indeterminada", () => {
  const { rerender } = render(<Progress aria-label="Distância percorrida" value={30} max={60} />);
  const bar = screen.getByRole("progressbar", { name: "Distância percorrida" });
  expect(bar).toHaveAttribute("aria-valuenow", "30");
  expect(bar).toHaveAttribute("aria-valuemax", "60");
  expect(bar.firstElementChild).toHaveStyle({ transform: "scaleX(0.5)" });
  rerender(<Progress value={0} />);
  expect(bar).toHaveAttribute("aria-valuenow", "0");
  rerender(<Progress value={999} />);
  expect(bar).toHaveAttribute("aria-valuenow", "100");
  rerender(<Progress value={Number.NaN} />);
  expect(bar).not.toHaveAttribute("aria-valuenow");
  expect(bar).toHaveAttribute("data-state", "indeterminate");
});

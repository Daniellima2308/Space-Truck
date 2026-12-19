import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { OperationQuickActions } from "@/components/operation/OperationQuickActions";
import type { Vehicle } from "@/types";

const vehicle = { id: "v1" } as Vehicle;

describe("OperationQuickActions", () => {
  it("ação principal em limão e secundárias neutras", () => {
    const onNewTrip = vi.fn();
    render(
      <MemoryRouter>
        <OperationQuickActions vehicles={[vehicle]} activeTrips={[]} onNewTrip={onNewTrip} />
      </MemoryRouter>,
    );
    const primary = screen.getByRole("button", { name: /Nova Viagem/ });
    expect(primary.className).toContain("bg-primary");
    expect(primary.className).toContain("text-primary-foreground");
    const secondary = screen.getByRole("button", { name: /Ir para Frota/ });
    expect(secondary.className).toContain("bg-card");
    fireEvent.click(primary);
    expect(onNewTrip).toHaveBeenCalledTimes(1);
  });
});

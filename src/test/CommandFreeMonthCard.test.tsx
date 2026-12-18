import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const serviceMock = vi.hoisted(() => ({
  fetchMyPlan: vi.fn(),
  redeemCommandFreeMonth: vi.fn(),
}));

vi.mock("@/features/access/waitlistBatches", () => serviceMock);
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));

import { CommandFreeMonthCard } from "@/components/CommandFreeMonthCard";

describe("CommandFreeMonthCard", () => {
  beforeEach(() => {
    Object.values(serviceMock).forEach((mock) => mock.mockReset());
  });

  it("não aparece pra quem não ganhou o mês", async () => {
    serviceMock.fetchMyPlan.mockResolvedValue({
      plan: "base",
      planEndsAt: null,
      freeMonthEarned: false,
      freeMonthRedeemedAt: null,
      canRedeemFreeMonth: false,
    });
    const { container } = render(<CommandFreeMonthCard />);
    await waitFor(() => expect(serviceMock.fetchMyPlan).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("mostra o mês já resgatado e ativo", async () => {
    serviceMock.fetchMyPlan.mockResolvedValue({
      plan: "command",
      planEndsAt: "2027-01-18T12:00:00Z",
      freeMonthEarned: true,
      freeMonthRedeemedAt: "2026-12-18T12:00:00Z",
      canRedeemFreeMonth: false,
    });
    render(<CommandFreeMonthCard />);
    expect(await screen.findByText(/ativo até/i, {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it("resgata o mês Command de quem ganhou", async () => {
    serviceMock.fetchMyPlan
      .mockResolvedValueOnce({
        plan: "base",
        planEndsAt: null,
        freeMonthEarned: true,
        freeMonthRedeemedAt: null,
        canRedeemFreeMonth: true,
      })
      .mockResolvedValueOnce({
        plan: "command",
        planEndsAt: "2027-01-18T12:00:00Z",
        freeMonthEarned: true,
        freeMonthRedeemedAt: "2026-12-18T12:00:00Z",
        canRedeemFreeMonth: false,
      });
    serviceMock.redeemCommandFreeMonth.mockResolvedValue({
      plan: "command",
      startsAt: "2026-12-18T12:00:00Z",
      endsAt: "2027-01-18T12:00:00Z",
      alreadyRedeemed: false,
    });
    render(<CommandFreeMonthCard />);

    fireEvent.click(
      await screen.findByRole("button", { name: /resgatar meu mês grátis/i }, { timeout: 5000 }),
    );
    await waitFor(() =>
      expect(serviceMock.redeemCommandFreeMonth).toHaveBeenCalled(),
    );
    expect(await screen.findByText(/ativo até/i, {}, { timeout: 5000 })).toBeInTheDocument();
  });
});

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const planMock = vi.hoisted(() => ({ fetchMyPlan: vi.fn() }));
const linkMock = vi.hoisted(() => ({
  createWhatsAppLinkCode: vi.fn(),
  fetchWhatsAppLinkStatus: vi.fn(),
  revokeWhatsAppLink: vi.fn(),
  whatsappLinkUrl: (code: string) =>
    `https://wa.me/5551980391396?text=${encodeURIComponent(`VINCULAR ${code}`)}`,
  WHATSAPP_ROBOT_LABEL: "+55 51 98039-1396",
}));

vi.mock("@/features/access/waitlistBatches", () => planMock);
vi.mock("@/features/whatsapp/whatsappLink", () => linkMock);
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));

import { WhatsAppLinkCard } from "@/components/WhatsAppLinkCard";

const commandPlan = {
  plan: "command",
  planEndsAt: null,
  freeMonthEarned: false,
  freeMonthRedeemedAt: null,
  canRedeemFreeMonth: false,
};

describe("WhatsAppLinkCard", () => {
  beforeEach(() => {
    planMock.fetchMyPlan.mockReset();
    linkMock.createWhatsAppLinkCode.mockReset();
    linkMock.fetchWhatsAppLinkStatus.mockReset();
    linkMock.revokeWhatsAppLink.mockReset();
  });

  it("sem Command explica a trava e não gera código", async () => {
    planMock.fetchMyPlan.mockResolvedValue({ ...commandPlan, plan: "base" });
    linkMock.fetchWhatsAppLinkStatus.mockResolvedValue({
      linked: false,
      phoneMasked: null,
      verifiedAt: null,
    });
    render(<WhatsAppLinkCard />);
    expect(
      await screen.findByText(/não libera lançamentos no WhatsApp/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/nada é salvo sem sua confirmação/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/não envie CPF, placa, senhas ou dados bancários/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /gerar código/i }),
    ).not.toBeInTheDocument();
  });

  it("Command gera código com link wa.me pronto", async () => {
    planMock.fetchMyPlan.mockResolvedValue(commandPlan);
    linkMock.fetchWhatsAppLinkStatus.mockResolvedValue({
      linked: false,
      phoneMasked: null,
      verifiedAt: null,
    });
    linkMock.createWhatsAppLinkCode.mockResolvedValue({
      code: "123456",
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    render(<WhatsAppLinkCard />);
    fireEvent.click(
      await screen.findByRole("button", { name: /gerar código de vínculo/i }),
    );
    expect(await screen.findByText("VINCULAR 123456")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /abrir WhatsApp/i }),
    ).toHaveAttribute(
      "href",
      "https://wa.me/5551980391396?text=VINCULAR%20123456",
    );
  });

  it("vinculado mostra mascarado e revoga com confirmação", async () => {
    planMock.fetchMyPlan.mockResolvedValue(commandPlan);
    linkMock.fetchWhatsAppLinkStatus
      .mockResolvedValueOnce({
        linked: true,
        phoneMasked: "+55 ** *****-1396",
        verifiedAt: "2026-12-19T12:00:00Z",
      })
      .mockResolvedValueOnce({
        linked: false,
        phoneMasked: null,
        verifiedAt: null,
      });
    linkMock.revokeWhatsAppLink.mockResolvedValue(undefined);
    render(<WhatsAppLinkCard />);
    expect(await screen.findByText("+55 ** *****-1396")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /desvincular telefone/i }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /desvincular mesmo/i }),
    );
    await waitFor(() =>
      expect(linkMock.revokeWhatsAppLink).toHaveBeenCalled(),
    );
    expect(
      await screen.findByRole("button", { name: /gerar código/i }),
    ).toBeInTheDocument();
  });

  it("revogação vale mesmo se a recarga falhar; conferir usa busy", async () => {
    planMock.fetchMyPlan.mockResolvedValue(commandPlan);
    linkMock.fetchWhatsAppLinkStatus
      .mockResolvedValueOnce({
        linked: true,
        phoneMasked: "+55 ** *****-1396",
        verifiedAt: "2026-12-19T12:00:00Z",
      })
      .mockRejectedValueOnce(new Error("offline"));
    let releaseRevoke!: () => void;
    linkMock.revokeWhatsAppLink.mockImplementation(
      () => new Promise<void>((resolve) => { releaseRevoke = resolve; }),
    );
    render(<WhatsAppLinkCard />);
    expect(await screen.findByText("+55 ** *****-1396")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /desvincular telefone/i }));
    fireEvent.click(screen.getByRole("button", { name: /desvincular mesmo/i }));
    expect(linkMock.revokeWhatsAppLink).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /desvincular mesmo/i })).toBeDisabled();
    releaseRevoke();
    expect(
      await screen.findByRole("button", { name: /gerar código/i }),
    ).toBeInTheDocument();
  });
});

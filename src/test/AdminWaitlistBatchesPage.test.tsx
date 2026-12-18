import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";

function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}
import { beforeEach, describe, expect, it, vi } from "vitest";

const serviceMock = vi.hoisted(() => ({
  fetchWaitlistOverview: vi.fn(),
  createWaitlistBatch: vi.fn(),
  approveWaitlistBatch: vi.fn(),
  cancelWaitlistBatch: vi.fn(),
  notifyReleasedBatches: vi.fn(),
}));

vi.mock("@/features/access/waitlistBatches", () => serviceMock);
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));

import AdminWaitlistBatchesPage from "@/pages/AdminWaitlistBatchesPage";

const baseOverview = {
  waitlistedTotal: 42,
  approvedTotal: 10,
  draftBatchId: null,
  draftBatchNumber: null,
  draftMemberCount: 0,
  lastReleasedBatchNumber: 1,
  lastReleasedAt: "2026-12-18T12:00:00Z",
  pendingNotifications: 0,
  failedNotifications: 0,
  preview: [
    {
      queuePosition: 1,
      emailMasked: "da***@exemplo.com",
      signupOrigin: "instagram",
      signupKeyword: "bino",
      confirmedReferrals: 3,
    },
  ],
};

describe("AdminWaitlistBatchesPage", () => {
  beforeEach(() => {
    Object.values(serviceMock).forEach((mock) => mock.mockReset());
  });

  it("mostra a fila e monta o próximo lote", async () => {
    serviceMock.fetchWaitlistOverview.mockResolvedValue(baseOverview);
    serviceMock.createWaitlistBatch.mockResolvedValue({
      batchId: "b2",
      batchNumber: 2,
      memberCount: 20,
    });
    renderWithQuery(<AdminWaitlistBatchesPage />);

    expect(await screen.findByText("42", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText("da***@exemplo.com")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /montar lote/i }));
    await waitFor(() =>
      expect(serviceMock.createWaitlistBatch).toHaveBeenCalledWith(20),
    );
  });

  it("aprova o lote rascunho e dispara avisos pendentes", async () => {
    serviceMock.fetchWaitlistOverview.mockResolvedValue({
      ...baseOverview,
      draftBatchId: "b2",
      draftBatchNumber: 2,
      draftMemberCount: 20,
      pendingNotifications: 3,
      failedNotifications: 1,
    });
    serviceMock.approveWaitlistBatch.mockResolvedValue({
      batchId: "b2",
      batchNumber: 2,
      releasedCount: 20,
    });
    serviceMock.notifyReleasedBatches.mockResolvedValue({
      sent: 4,
      failed: 0,
      pending: 0,
      configured: true,
    });
    renderWithQuery(<AdminWaitlistBatchesPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: /aprovar e liberar lote 2/i }, { timeout: 5000 }),
    );
    await waitFor(() =>
      expect(serviceMock.approveWaitlistBatch).toHaveBeenCalledWith("b2"),
    );
    fireEvent.click(screen.getByRole("button", { name: /disparar avisos/i }));
    await waitFor(() =>
      expect(serviceMock.notifyReleasedBatches).toHaveBeenCalled(),
    );
  });

  it("cancela o rascunho sem tirar ninguém da fila", async () => {
    serviceMock.fetchWaitlistOverview.mockResolvedValue({
      ...baseOverview,
      draftBatchId: "b2",
      draftBatchNumber: 2,
      draftMemberCount: 5,
    });
    serviceMock.cancelWaitlistBatch.mockResolvedValue(undefined);
    renderWithQuery(<AdminWaitlistBatchesPage />);
    fireEvent.click(
      await screen.findByRole("button", { name: /cancelar rascunho/i }, { timeout: 5000 }),
    );
    await waitFor(() =>
      expect(serviceMock.cancelWaitlistBatch).toHaveBeenCalledWith("b2"),
    );
  });

  it("quem não é admin vê a tela barrada", async () => {
    serviceMock.fetchWaitlistOverview.mockRejectedValue(new Error("Admin only"));
    renderWithQuery(<AdminWaitlistBatchesPage />);
    expect(await screen.findByText(/não é pra ti/i, {}, { timeout: 5000 })).toBeInTheDocument();
  });
});

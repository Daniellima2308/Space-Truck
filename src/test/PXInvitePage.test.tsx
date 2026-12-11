import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import PXInvitePage from "@/pages/PXInvitePage";

vi.mock("@/hooks/use-toast", () => ({
  toast: vi.fn(),
}));

function CurrentPath() {
  const { pathname } = useLocation();
  return <div>path:{pathname}</div>;
}

function renderInvite(initialPath: string) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/app/px/convite/:channelId" element={<PXInvitePage />} />
        <Route path="/app/px/convite" element={<PXInvitePage />} />
        <Route path="*" element={<CurrentPath />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("PXInvitePage — convite para o Space PX", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it("guarda o canal e navega direto para a rota aninhada /app/px/comunidades", async () => {
    renderInvite("/app/px/convite/canal-123");

    await waitFor(() => {
      expect(screen.getByText("path:/app/px/comunidades")).toBeInTheDocument();
    });
    expect(sessionStorage.getItem("px_invite_channel")).toBe("canal-123");
  });

  it("não navega e não guarda nada sem channelId", () => {
    renderInvite("/app/px/convite");

    expect(screen.queryByText(/^path:/)).not.toBeInTheDocument();
    expect(sessionStorage.getItem("px_invite_channel")).toBeNull();
  });
});

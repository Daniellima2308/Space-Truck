import { mockOfflineQueueWebLocks } from "./mockOfflineQueueWebLocks";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionIndicator } from "@/components/ConnectionIndicator";
import { usePendingOfflineCount } from "@/hooks/usePendingOfflineCount";
import { addToOfflineQueue } from "@/lib/offlineQueue";

vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "account-a" } }),
}));

const recoveryMocks = vi.hoisted(() => ({
  readLegacyRecoveryInventory: vi.fn(),
  verifyLegacyReferences: vi.fn(),
  adoptVerifiedLegacyActions: vi.fn(),
}));
vi.mock("@/lib/legacyOfflineRecovery", () => recoveryMocks);

describe("indicador de armazenamento e conexão", () => {
  beforeEach(() => {
    localStorage.clear();
    mockOfflineQueueWebLocks();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("mantém o aviso de dados antigos e o status offline visíveis juntos", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    localStorage.setItem("copiloto-offline-queue", '[{"id":"legacy"}]');
    await addToOfflineQueue({ type: "addExpense", payload: {} }, "account-a");
    render(<ConnectionIndicator />);
    expect(screen.getByText("Offline")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText(/Registros offline antigos preservados/)).toBeInTheDocument();
  });

  it("mostra pendências online sem alegar sincronização em andamento", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    localStorage.setItem("copiloto-offline-queue", '[{"id":"legacy"}]');
    await addToOfflineQueue({ type: "addExpense", payload: {} }, "account-a");
    render(<ConnectionIndicator />);
    expect(screen.getByText("Sincronização pendente (1)")).toBeInTheDocument();
    expect(screen.getByText(/Registros offline antigos preservados/)).toBeInTheDocument();
  });

  it("recuperação assistida confirma conta original e mostra só contagens", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    localStorage.setItem("copiloto-offline-queue", '[{"id":"legacy"}]');
    recoveryMocks.readLegacyRecoveryInventory.mockReturnValue({
      total: 2, unreadable: false, items: [],
    });
    recoveryMocks.verifyLegacyReferences.mockResolvedValue(new Set());
    recoveryMocks.adoptVerifiedLegacyActions.mockResolvedValue({ adopted: 1, preserved: 1 });
    render(<ConnectionIndicator />);
    fireEvent.click(screen.getByRole("button", { name: "Conferir recuperação" }));
    fireEvent.click(await screen.findByRole("button", { name: "Sim, conferir registros" }));
    await waitFor(() => {
      expect(screen.getByText(/1 registro\(s\) comprovado/)).toBeInTheDocument();
    });
    expect(screen.getByText(/sem comprovação continuam preservados/)).toBeInTheDocument();
    expect(recoveryMocks.adoptVerifiedLegacyActions).toHaveBeenCalledWith(
      "account-a", expect.any(Set), true,
    );
  });

  it("mantém o mesmo estado quando a leitura não muda e respeita a troca de conta", async () => {
    vi.useFakeTimers();
    await addToOfflineQueue({ type: "addExpense", payload: {} }, "account-a");
    const { result, rerender } = renderHook(
      ({ userId }) => usePendingOfflineCount(userId),
      { initialProps: { userId: "account-a" } },
    );
    const previous = result.current;
    expect(previous.count).toBe(1);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(result.current).toBe(previous);
    rerender({ userId: "account-b" });
    expect(result.current.count).toBe(0);
  });
});

import { mockOfflineQueueWebLocks } from "./mockOfflineQueueWebLocks";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionIndicator } from "@/components/ConnectionIndicator";
import { usePendingOfflineCount } from "@/hooks/usePendingOfflineCount";
import { addToOfflineQueue } from "@/lib/offlineQueue";

vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "account-a" } }),
}));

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

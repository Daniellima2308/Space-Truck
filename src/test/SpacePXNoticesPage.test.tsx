import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SpacePXNoticesPage from "@/pages/space-px/SpacePXNoticesPage";

const fetchActiveAlerts = vi.fn();
const createAlert = vi.fn();
const setAlertVerdict = vi.fn();
const deleteOwnAlert = vi.fn();

vi.mock("@/components/ConnectionIndicator", () => ({ ConnectionIndicator: () => null }));
vi.mock("@/context/auth-context", () => ({ useAuth: () => ({ user: { id: "user-1" } }) }));
vi.mock("@/lib/space-px/alerts-data", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/space-px/alerts-data")>();
  return {
    ...original,
    fetchActiveAlerts: (...args: unknown[]) => fetchActiveAlerts(...args),
    createAlert: (...args: unknown[]) => createAlert(...args),
    setAlertVerdict: (...args: unknown[]) => setAlertVerdict(...args),
    deleteOwnAlert: (...args: unknown[]) => deleteOwnAlert(...args),
  };
});

const alert = {
  id: "a1", author_id: "user-1", type: "policia", route: "BR-101", city: "Osório",
  latitude: null, longitude: null, location_label: "km 90", status: "ativo",
  created_at: new Date().toISOString(), expires_at: null, last_confirmed_at: null,
  authorName: "Você", stillThereCount: 2, goneCount: 0, myVerdict: null,
};

describe("SpacePXNoticesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchActiveAlerts.mockResolvedValue([alert]);
    createAlert.mockResolvedValue(alert);
    setAlertVerdict.mockResolvedValue("ainda_la");
    deleteOwnAlert.mockResolvedValue(true);
  });

  it("lista aviso, confirma e apaga o próprio", async () => {
    render(<SpacePXNoticesPage />);
    expect(screen.getByRole("status")).toHaveTextContent("Carregando os avisos…");
    expect(await screen.findByText(/BR-101/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Ainda tá lá/ }));
    await waitFor(() => expect(setAlertVerdict).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Apagar meu aviso" }));
    await waitFor(() => expect(deleteOwnAlert).toHaveBeenCalled());
  });

  it("publica aviso com tipo e local", async () => {
    fetchActiveAlerts.mockResolvedValue([]);
    render(<SpacePXNoticesPage />);
    await screen.findByText(/Nenhum aviso vivo/);
    fireEvent.click(screen.getByRole("button", { name: "Buraco na pista" }));
    fireEvent.change(screen.getByLabelText("Rodovia"), { target: { value: "BR-116" } });
    fireEvent.change(screen.getByLabelText("Cidade"), { target: { value: "Canoas" } });
    fireEvent.change(screen.getByLabelText("Ponto de referência"), { target: { value: "km 10" } });
    fireEvent.click(screen.getByRole("button", { name: "Avisar a galera" }));
    await waitFor(() => expect(createAlert).toHaveBeenCalled());
  });

  it("mostra erro e tenta de novo", async () => {
    fetchActiveAlerts.mockRejectedValueOnce(new Error("x")).mockResolvedValue([]);
    render(<SpacePXNoticesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText(/Nenhum aviso vivo/)).toBeInTheDocument();
  });
});

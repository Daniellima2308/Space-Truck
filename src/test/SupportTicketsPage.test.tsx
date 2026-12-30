import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SupportTicketsPage from "@/pages/SupportTicketsPage";
import { listSupportTickets, type SupportTicketListItem } from "@/features/help/supportTicketService";

const mockedNavigate = vi.fn();
const authMock = vi.hoisted(() => ({
  user: { id: "user-123", email: "motorista@spacetruck.test" } as { id: string; email: string } | null,
  session: null,
  loading: false,
  signOut: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => mockedNavigate,
}));

vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({
    user: authMock.user,
    session: authMock.session,
    loading: authMock.loading,
    signOut: authMock.signOut,
  }),
}));

vi.mock("@/features/help/supportTicketService", () => ({
  listSupportTickets: vi.fn(),
}));

const mockedListSupportTickets = vi.mocked(listSupportTickets);

const ticket: SupportTicketListItem = {
  id: "ticket-1",
  ticket_number: "ST-123",
  title: "Ajuda com viagem",
  message: "Preciso entender uma solicitação aberta.",
  status: "open",
  priority: "normal",
  preferred_channel: "app",
  created_at: "2026-04-29T10:00:00Z",
  updated_at: "2026-04-29T10:00:00Z",
};

const secondUserTicket: SupportTicketListItem = {
  ...ticket,
  id: "ticket-2",
  ticket_number: "ST-456",
  title: "Ajuda do segundo usuário",
};

beforeEach(() => {
  authMock.user = { id: "user-123", email: "motorista@spacetruck.test" };
  authMock.session = null;
  authMock.loading = false;
  authMock.signOut.mockReset();
  mockedNavigate.mockClear();
  mockedListSupportTickets.mockReset();
  mockedListSupportTickets.mockResolvedValue([ticket]);
});

describe("SupportTicketsPage", () => {
  it("shows loading state and then renders ticket history", async () => {
    render(<SupportTicketsPage />);

    expect(screen.getByRole("status")).toHaveTextContent("Carregando suas solicitações...");

    expect(await screen.findByText("ST-123")).toBeInTheDocument();
    expect(screen.getByText("Ajuda com viagem")).toBeInTheDocument();
    expect(screen.getByText("Aberto")).toBeInTheDocument();
    expect(mockedListSupportTickets).toHaveBeenCalledWith("user-123");
  });

  it("waits for auth to resolve before fetching or showing the empty state", () => {
    authMock.loading = true;

    render(<SupportTicketsPage />);

    expect(screen.getByText("Carregando suas solicitações...")).toBeInTheDocument();
    expect(screen.queryByText("Nenhuma solicitação ainda")).not.toBeInTheDocument();
    expect(mockedListSupportTickets).not.toHaveBeenCalled();
  });

  it("shows an empty state when the user has no tickets", async () => {
    mockedListSupportTickets.mockResolvedValueOnce([]);

    render(<SupportTicketsPage />);

    expect(await screen.findByText("Nenhuma solicitação ainda")).toBeInTheDocument();
    expect(screen.getByText("Quando você abrir uma solicitação, ela vai aparecer aqui.")).toBeInTheDocument();
  });

  it("refreshes the ticket list when the user taps update", async () => {
    mockedListSupportTickets.mockResolvedValueOnce([]).mockResolvedValueOnce([ticket]);

    render(<SupportTicketsPage />);

    expect(await screen.findByText("Nenhuma solicitação ainda")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Atualizar/i }));

    await waitFor(() => {
      expect(mockedListSupportTickets).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText("ST-123")).toBeInTheDocument();
  });

  it("ignores stale ticket responses after the authenticated user changes", async () => {
    let resolveFirstRequest: (value: SupportTicketListItem[]) => void = () => undefined;
    mockedListSupportTickets
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirstRequest = resolve;
          }),
      )
      .mockResolvedValueOnce([secondUserTicket]);

    const { rerender } = render(<SupportTicketsPage />);

    await waitFor(() => {
      expect(mockedListSupportTickets).toHaveBeenCalledWith("user-123");
    });

    authMock.user = { id: "user-456", email: "segundo@spacetruck.test" };
    rerender(<SupportTicketsPage />);

    expect(await screen.findByText("ST-456")).toBeInTheDocument();

    await act(async () => {
      resolveFirstRequest([ticket]);
    });

    await waitFor(() => {
      expect(screen.queryByText("ST-123")).not.toBeInTheDocument();
    });
  });

  it("não exibe tickets da conta anterior quando a nova consulta falha", async () => {
    mockedListSupportTickets.mockResolvedValueOnce([ticket]).mockRejectedValueOnce(new Error("falha local"));
    const { rerender } = render(<SupportTicketsPage />);
    expect(await screen.findByText("ST-123")).toBeInTheDocument();

    authMock.user = { id: "user-456", email: "segundo@spacetruck.test" };
    rerender(<SupportTicketsPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível consultar o histórico.");
    expect(screen.queryByText("ST-123")).not.toBeInTheDocument();
    expect(screen.queryByText("Nenhuma solicitação ainda")).not.toBeInTheDocument();

    mockedListSupportTickets.mockResolvedValueOnce([secondUserTicket]);
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    expect(await screen.findByText("ST-456")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("informa falha inicial sem mensagem técnica ou falso histórico vazio", async () => {
    mockedListSupportTickets.mockRejectedValueOnce(new Error("internal_error_123"));
    render(<SupportTicketsPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Confira a conexão e toque em Atualizar.");
    expect(screen.queryByText("Nenhuma solicitação ainda")).not.toBeInTheDocument();
    expect(screen.queryByText(/internal_error_123/)).not.toBeInTheDocument();
  });

  it("mantém a lista da mesma conta se uma atualização falhar", async () => {
    mockedListSupportTickets.mockResolvedValueOnce([ticket]).mockRejectedValueOnce(new Error("offline"));
    render(<SupportTicketsPage />);
    expect(await screen.findByText("ST-123")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    expect(await screen.findByText("Mostrando a última consulta desta conta.")).toBeInTheDocument();
    expect(screen.getByText("ST-123")).toBeInTheDocument();
  });

  it("ignora a falha de uma consulta encerrada ao sair", async () => {
    let fail!: (error: Error) => void;
    mockedListSupportTickets.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    const { rerender } = render(<SupportTicketsPage />);
    authMock.user = null;
    rerender(<SupportTicketsPage />);
    authMock.user = { id: "user-456", email: "segundo@spacetruck.test" };
    mockedListSupportTickets.mockResolvedValueOnce([secondUserTicket]);
    rerender(<SupportTicketsPage />);
    expect(await screen.findByText("ST-456")).toBeInTheDocument();
    await act(async () => { fail(new Error("resposta antiga")); });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("ST-456")).toBeInTheDocument();
  });

  it("does not fetch tickets without an authenticated user", async () => {
    authMock.user = null;

    render(<SupportTicketsPage />);

    expect(await screen.findByText("Nenhuma solicitação ainda")).toBeInTheDocument();
    expect(mockedListSupportTickets).not.toHaveBeenCalled();
  });

  it("navigates back to help center", () => {
    render(<SupportTicketsPage />);

    fireEvent.click(screen.getByRole("button", { name: /Voltar para ajuda/i }));

    expect(mockedNavigate).toHaveBeenCalledWith("/help");
  });
});

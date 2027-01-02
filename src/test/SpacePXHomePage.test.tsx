import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SpacePXHomePage from "@/pages/space-px/SpacePXHomePage";

vi.mock("@/components/ConnectionIndicator", () => ({
  ConnectionIndicator: () => null,
}));
vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "eu" } }),
}));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));

const communitiesMock = vi.hoisted(() => ({
  fetchCommunities: vi.fn(),
  fetchMyFollowedCommunityIds: vi.fn(),
  createCommunityRequestId: vi.fn(() => "post-novo"),
}));
vi.mock("@/lib/space-px/communities", () => communitiesMock);

const postsMock = vi.hoisted(() => ({
  fetchFeedPosts: vi.fn(),
  createPost: vi.fn(),
  deleteOwnPost: vi.fn(),
  toggleReaction: vi.fn(),
  toggleSave: vi.fn(),
  fetchComments: vi.fn(),
  addComment: vi.fn(),
}));
vi.mock("@/lib/space-px/posts", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/space-px/posts")>();
  return { ...original, ...postsMock };
});

const community = {
  id: "comunidade-1",
  slug: "manutencao",
  name: "Manutenção",
  description: "",
  created_by: null,
  status: "ativa" as const,
  created_at: "2026-12-10T10:00:00.000Z",
};

const feedPost = {
  id: "post-1",
  community_id: "comunidade-1",
  author_id: "autor-1",
  kind: "dica" as const,
  body: "Posto bom no km 10",
  media_type: "none" as const,
  media_url: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  deleted_at: null,
  authorName: "Beicinho",
  communityName: "Manutenção",
  reactionCount: 2,
  reactedByMe: false,
  commentCount: 0,
  savedByMe: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  communitiesMock.fetchCommunities.mockResolvedValue([community]);
  communitiesMock.fetchMyFollowedCommunityIds.mockResolvedValue(new Set(["comunidade-1"]));
  postsMock.fetchFeedPosts.mockResolvedValue([feedPost]);
  postsMock.toggleReaction.mockResolvedValue(true);
  postsMock.toggleSave.mockResolvedValue(true);
  postsMock.createPost.mockResolvedValue(feedPost);
  postsMock.fetchComments.mockResolvedValue([]);
  postsMock.addComment.mockResolvedValue({
    id: "comentario-1",
    post_id: "post-1",
    author_id: "eu",
    body: "Boa dica",
    audio_url: null,
    created_at: new Date().toISOString(),
    deleted_at: null,
  });
});

describe("Space PX — feed (Fase 4)", () => {
  it("mostra post com botão inteligente Útil e reage", async () => {
    render(<SpacePXHomePage />);
    expect(await screen.findByText("Posto bom no km 10")).toBeInTheDocument();
    expect(screen.getByText(/Beicinho/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Útil · 2/ }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Útil · 3/ })).toBeInTheDocument(),
    );
    expect(postsMock.toggleReaction).toHaveBeenCalledWith(
      "eu",
      expect.objectContaining({ id: "post-1", kind: "dica" }),
      false,
    );
  });

  it("publica post de texto na comunidade escolhida", async () => {
    HTMLElement.prototype.scrollIntoView ??= vi.fn();
    communitiesMock.fetchCommunities.mockResolvedValue([
      community, { ...community, id: "comunidade-2", name: "Estradas" },
    ]);
    render(<SpacePXHomePage />);
    await screen.findByText("Posto bom no km 10");

    const list = screen.getByRole("combobox", { name: "Comunidade do post" });
    expect(list).toHaveTextContent("Manutenção");
    fireEvent.keyDown(list, { key: "Enter" });
    fireEvent.keyDown(await screen.findByRole("option", { name: "Estradas" }), { key: "Enter" });
    expect(list).toHaveTextContent("Estradas");

    fireEvent.change(screen.getByLabelText("Texto do post"), {
      target: { value: "Fila andando na BR-101" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Postar" }));

    await waitFor(() =>
      expect(postsMock.createPost).toHaveBeenCalledWith(
        "eu",
        { communityId: "comunidade-2", kind: "post", body: "Fila andando na BR-101" },
        "post-novo",
      ),
    );
  });

  it("abre comentários e comenta", async () => {
    render(<SpacePXHomePage />);
    await screen.findByText("Posto bom no km 10");

    fireEvent.click(screen.getByRole("button", { name: /Comentários · 0/ }));
    expect(await screen.findByText(/Nenhum comentário ainda/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Escrever comentário"), {
      target: { value: "Boa dica" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Comentar" }));
    expect(await screen.findByText("Boa dica")).toBeInTheDocument();
  });

  it("salva post e apaga o próprio", async () => {
    postsMock.fetchFeedPosts.mockResolvedValue([{ ...feedPost, author_id: "eu" }]);
    postsMock.deleteOwnPost.mockResolvedValue(true);
    render(<SpacePXHomePage />);
    await screen.findByText("Posto bom no km 10");
    fireEvent.click(screen.getByRole("button", { name: /Salvar/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Salvo/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Apagar meu post" }));
    await waitFor(() => expect(screen.queryByText("Posto bom no km 10")).not.toBeInTheDocument());
  });

  it("erro ao carregar mostra tentar de novo", async () => {
    postsMock.fetchFeedPosts.mockRejectedValueOnce(new Error("falha"));
    render(<SpacePXHomePage />);
    expect(await screen.findByText(/Não consegui carregar o feed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Posto bom no km 10")).toBeInTheDocument();
  });

  it("filtro seguidas sem seguir nenhuma orienta", async () => {
    communitiesMock.fetchMyFollowedCommunityIds.mockResolvedValue(new Set());
    postsMock.fetchFeedPosts.mockResolvedValue([]);
    render(<SpacePXHomePage />);
    await screen.findByText("Nenhum post por aqui ainda");
    fireEvent.click(screen.getByRole("button", { name: "Comunidades que sigo" }));
    expect(
      await screen.findByText("Você ainda não segue nenhuma comunidade"),
    ).toBeInTheDocument();
  });

  it("feed vazio convida a postar, sem tela em branco", async () => {
    postsMock.fetchFeedPosts.mockResolvedValue([]);
    render(<SpacePXHomePage />);
    expect(await screen.findByText("Nenhum post por aqui ainda")).toBeInTheDocument();
  });
});

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authCallback: null as null | ((event: string, session: unknown) => void),
  unsubscribe: vi.fn(),
  updatePassword: vi.fn(async () => ({ error: null })),
  getAuthSession: vi.fn(async () => ({
    data: { session: { user: { id: "user-1", email: "a@exemplo.com" } } },
  })),
  signOutAuth: vi.fn(async () => ({ error: null })),
  getHasSeenTutorial: vi.fn(async () => ({ data: { has_seen_tutorial: false } })),
  markTutorialSeen: vi.fn(async () => ({ error: null })),
  getProfileSummary: vi.fn(async () => ({
    data: { display_name: "Daniel", avatar_url: null, phone: "51999999999" },
  })),
  updateDisplayName: vi.fn(async () => ({ error: null })),
  updatePhone: vi.fn(async () => ({ error: null })),
  uploadAvatar: vi.fn(async () => "https://cdn.exemplo/avatar.png"),
  getProfileSettings: vi.fn(async () => ({
    data: { display_name: "Daniel", avatar_url: null, role: null },
  })),
  getStationMappingEnabled: vi.fn(async () => ({
    data: { station_mapping_enabled: false },
  })),
  enableStationMapping: vi.fn(async () => ({ error: null })),
  disableStationMapping: vi.fn(async () => ({ error: null })),
  deleteStationLocations: vi.fn(async () => ({ error: null })),
  addMuralLike: vi.fn(async () => ({ error: null })),
  removeMuralLike: vi.fn(async () => ({ error: null })),
  setMuralPostLikes: vi.fn(async () => ({ error: null })),
  createMuralPost: vi.fn(async () => ({
    id: "post-2",
    user_id: "user-1",
    display_name: "Daniel",
    image_url: "https://cdn.exemplo/post.jpg",
    caption: "BR-101",
    likes: 0,
    created_at: "2027-01-02T12:00:00Z",
  })),
}));

vi.mock("@/features/auth/authService", () => ({
  updatePassword: mocks.updatePassword,
  getAuthSession: mocks.getAuthSession,
  signOutAuth: mocks.signOutAuth,
  onAuthStateChange: (callback: (event: string, session: unknown) => void) => {
    mocks.authCallback = callback;
    return mocks.unsubscribe;
  },
}));
vi.mock("@/features/profile/profileService", () => ({
  getHasSeenTutorial: mocks.getHasSeenTutorial,
  markTutorialSeen: mocks.markTutorialSeen,
  getProfileSummary: mocks.getProfileSummary,
  updateDisplayName: mocks.updateDisplayName,
  updatePhone: mocks.updatePhone,
  uploadAvatar: mocks.uploadAvatar,
  getProfileSettings: mocks.getProfileSettings,
  getStationMappingEnabled: mocks.getStationMappingEnabled,
  enableStationMapping: mocks.enableStationMapping,
  disableStationMapping: mocks.disableStationMapping,
  deleteStationLocations: mocks.deleteStationLocations,
}));
vi.mock("@/lib/space-px/mural", () => ({
  addMuralLike: mocks.addMuralLike,
  removeMuralLike: mocks.removeMuralLike,
  setMuralPostLikes: mocks.setMuralPostLikes,
  createMuralPost: mocks.createMuralPost,
}));
const authState = vi.hoisted(() => ({
  user: { id: "user-1", email: "a@exemplo.com" },
  signOut: vi.fn(async () => undefined),
}));
vi.mock("@/context/auth-context", async () => {
  const React = await import("react");
  return {
    AuthContext: React.createContext(null),
    useAuth: () => authState,
  };
});
vi.mock("@/context/app-context", () => ({
  useApp: () => ({
    data: { trips: [], vehicles: [] },
    personalExpensesEnabled: false,
    setPersonalExpensesEnabled: vi.fn(async () => undefined),
  }),
}));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/hooks/use-brand-asset", () => ({ useBrandAsset: () => "/logo.png" }));
vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "light", setTheme: vi.fn() }),
}));
vi.mock("@/components/SupportModals", () => ({ SupportModal: () => null }));
vi.mock("@/components/CommandFreeMonthCard", () => ({
  CommandFreeMonthCard: () => null,
}));
vi.mock("@/components/WhatsAppLinkCard", () => ({ WhatsAppLinkCard: () => null }));
vi.mock("@/components/ui/sheet", () => ({
  Sheet: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SheetTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SheetContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/ui/switch", () => ({
  Switch: () => <button type="button" role="switch" aria-checked={false} />,
}));

import { HamburgerMenu } from "@/components/HamburgerMenu";
import { OnboardingTour } from "@/components/OnboardingTour";
import FeedDoTrecho from "@/components/px/legacy-radio/FeedDoTrecho";
import { AuthProvider } from "@/context/AuthContext";
import { AuthContext } from "@/context/auth-context";
import MorePage from "@/pages/MorePage";
import ProfilePage from "@/pages/ProfilePage";
import ResetPasswordPage from "@/pages/ResetPasswordPage";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authCallback = null;
  window.location.hash = "";
});

describe("telas usando services de dados", () => {
  it("menu e configurações trocam a senha pelo authService", async () => {
    const { unmount } = render(
      <MemoryRouter>
        <HamburgerMenu />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Alterar Senha/ }));
    fireEvent.change(screen.getByPlaceholderText(/Nova senha/), {
      target: { value: "nova-senha" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: /Alterar Senha/ }).at(-1)!);
    await waitFor(() => expect(mocks.updatePassword).toHaveBeenCalledWith("nova-senha"));
    unmount();

    render(
      <MemoryRouter>
        <MorePage />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Alterar Senha/ }));
    fireEvent.change(screen.getByPlaceholderText(/Nova senha/), {
      target: { value: "outra-senha" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: /Alterar Senha/ }).at(-1)!);
    await waitFor(() => expect(mocks.updatePassword).toHaveBeenCalledWith("outra-senha"));
  });

  it("tour lê e marca o tutorial pelo profileService", async () => {
    render(<OnboardingTour />);
    fireEvent.click(await screen.findByRole("button", { name: "Começar o Tour" }));
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Próximo" }));
    }
    fireEvent.click(screen.getByRole("button", { name: "Finalizar Tour" }));
    await waitFor(() => expect(mocks.markTutorialSeen).toHaveBeenCalledWith("user-1"));
    expect(mocks.getHasSeenTutorial).toHaveBeenCalledWith("user-1");
  });

  it("perfil carrega, edita nome e telefone e sobe avatar pelo service", async () => {
    const { container } = render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    );
    expect(await screen.findByText("Daniel")).toBeInTheDocument();
    expect(mocks.getProfileSummary).toHaveBeenCalledWith("user-1");

    fireEvent.click(screen.getByRole("button", { name: /Editar Nome/ }));
    fireEvent.change(screen.getByPlaceholderText("Seu nome"), {
      target: { value: "Daniel Lima" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(mocks.updateDisplayName).toHaveBeenCalledWith("user-1", "Daniel Lima"),
    );

    fireEvent.click(screen.getByRole("button", { name: /Editar Telefone/ }));
    fireEvent.change(screen.getByPlaceholderText("(11) 99999-9999"), {
      target: { value: "51888888888" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(mocks.updatePhone).toHaveBeenCalledWith("user-1", "51888888888"),
    );

    const file = new File(["foto"], "foto.png", { type: "image/png" });
    fireEvent.change(container.querySelector('input[type="file"]')!, {
      target: { files: [file] },
    });
    await waitFor(() => expect(mocks.uploadAvatar).toHaveBeenCalledWith("user-1", file));
  });

  it("mural curte, descurte e publica pelo service", async () => {
    const post = {
      id: "post-1",
      user_id: "user-2",
      display_name: "Colega",
      image_url: "https://cdn.exemplo/post.jpg",
      caption: "Trecho",
      likes: 2,
      created_at: "2027-01-02T12:00:00Z",
    };
    const setPosts = vi.fn();
    const setLikedPosts = vi.fn();
    const { rerender, container } = render(
      <FeedDoTrecho
        posts={[post]}
        setPosts={setPosts}
        likedPosts={new Set()}
        setLikedPosts={setLikedPosts}
        userId="user-1"
        displayName="Daniel"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /2/ }));
    await waitFor(() => expect(mocks.addMuralLike).toHaveBeenCalledWith("post-1", "user-1"));
    expect(mocks.setMuralPostLikes).toHaveBeenCalledWith("post-1", 3);

    rerender(
      <FeedDoTrecho
        posts={[post]}
        setPosts={setPosts}
        likedPosts={new Set(["post-1"])}
        setLikedPosts={setLikedPosts}
        userId="user-1"
        displayName="Daniel"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /2/ }));
    await waitFor(() =>
      expect(mocks.removeMuralLike).toHaveBeenCalledWith("post-1", "user-1"),
    );
    expect(mocks.setMuralPostLikes).toHaveBeenCalledWith("post-1", 1);

    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[buttons.length - 1]);
    const file = new File(["foto"], "estrada.jpg", { type: "image/jpeg" });
    fireEvent.change(container.querySelector('input[type="file"]')!, {
      target: { files: [file] },
    });
    fireEvent.change(screen.getByPlaceholderText("Legenda (opcional)"), {
      target: { value: "BR-101" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Publicar/ }));
    await waitFor(() =>
      expect(mocks.createMuralPost).toHaveBeenCalledWith({
        userId: "user-1",
        displayName: "Daniel",
        caption: "BR-101",
        file,
      }),
    );
  });

  it("AuthProvider assina sessão, carrega e sai pelo authService", async () => {
    const { unmount } = render(
      <AuthProvider>
        <AuthContext.Consumer>
          {(value) => (
            <div>
              <span>{value?.loading ? "carregando" : value?.user?.email}</span>
              <button onClick={() => void value?.signOut()}>sair</button>
            </div>
          )}
        </AuthContext.Consumer>
      </AuthProvider>,
    );
    expect(await screen.findByText("a@exemplo.com")).toBeInTheDocument();
    act(() => {
      mocks.authCallback?.("SIGNED_IN", {
        user: { id: "user-1", email: "a@exemplo.com" },
      });
    });
    fireEvent.click(screen.getByRole("button", { name: "sair" }));
    await waitFor(() => expect(mocks.signOutAuth).toHaveBeenCalledTimes(1));
    unmount();
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("redefinição espera o evento e troca a senha pelo authService", async () => {
    render(
      <MemoryRouter>
        <ResetPasswordPage />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Aguardando verificação/)).toBeInTheDocument();
    act(() => {
      mocks.authCallback?.("PASSWORD_RECOVERY", null);
    });
    fireEvent.change(await screen.findByLabelText(/Nova senha/), {
      target: { value: "nova-senha" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar nova senha" }));
    await waitFor(() => expect(mocks.updatePassword).toHaveBeenCalledWith("nova-senha"));
  });
});

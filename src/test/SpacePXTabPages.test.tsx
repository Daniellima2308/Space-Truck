import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import SpacePXHomePage from "@/pages/space-px/SpacePXHomePage";
import SpacePXNoticesPage from "@/pages/space-px/SpacePXNoticesPage";
import SpacePXMarketPage from "@/pages/space-px/SpacePXMarketPage";
import SpacePXProfilePage from "@/pages/space-px/SpacePXProfilePage";

vi.mock("@/components/ConnectionIndicator", () => ({
  ConnectionIndicator: () => null,
}));

// As 4 abas chegam nas próximas fases e hoje mostram um estado vazio
// honesto ("Em construção — chega na próxima fase."). Estes testes
// garantem que cada aba renderiza e que o estado vazio compartilhado
// (SpacePXEmptyState) é exercido — sem eles, as páginas ficam fora da
// cobertura do patch da PR.
describe("Space PX — abas em construção (estado vazio honesto)", () => {
  it("Início mostra o feed em construção e o que vai ter ali", () => {
    render(<SpacePXHomePage />);

    expect(screen.getByText("O feed ainda está em construção")).toBeInTheDocument();
    expect(screen.getByText("Em construção — chega na próxima fase.")).toBeInTheDocument();
    expect(screen.getByText(/avisos urgentes da sua rota/)).toBeInTheDocument();
  });

  it("Avisos mostra os avisos em construção e o que vai ter ali", () => {
    render(<SpacePXNoticesPage />);

    expect(screen.getByText("Os avisos ainda estão em construção")).toBeInTheDocument();
    expect(screen.getByText("Em construção — chega na próxima fase.")).toBeInTheDocument();
    expect(screen.getByText(/polícia, fila, buraco e assalto/)).toBeInTheDocument();
  });

  it("Mercado mostra o mercado em construção e o que vai ter ali", () => {
    render(<SpacePXMarketPage />);

    expect(screen.getByText("O Mercado ainda está em construção")).toBeInTheDocument();
    expect(screen.getByText("Em construção — chega na próxima fase.")).toBeInTheDocument();
    expect(screen.getByText(/anúncios de veículos e produtos/)).toBeInTheDocument();
  });

  it("Perfil mostra o perfil em construção e o que vai ter ali", () => {
    render(<SpacePXProfilePage />);

    expect(screen.getByText("O perfil ainda está em construção")).toBeInTheDocument();
    expect(screen.getByText("Em construção — chega na próxima fase.")).toBeInTheDocument();
    expect(screen.getByText(/sua foto, seu caminhão e sua rota/)).toBeInTheDocument();
  });
});

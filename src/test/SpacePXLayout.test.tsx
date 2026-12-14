import { useEffect } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import SpacePXLayout from "@/pages/space-px/SpacePXLayout";
import { useSpacePXTabBar } from "@/pages/space-px/space-px-tab-bar";

function renderPX(initialPath: string, indexElement?: React.ReactNode) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/app/px" element={<SpacePXLayout />}>
          <Route index element={indexElement ?? <div>Home page</div>} />
          <Route path="avisos" element={<div>Notices page</div>} />
          <Route path="comunidades" element={<div>Communities page</div>} />
          <Route path="mercado" element={<div>Market page</div>} />
          <Route path="perfil" element={<div>Profile page</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

function HideTabBarOnMount() {
  const { setTabBarVisible } = useSpacePXTabBar();
  useEffect(() => {
    setTabBarVisible(false);
    return () => setTabBarVisible(true);
  }, [setTabBarVisible]);
  return <div>Hidden page</div>;
}

describe("SpacePXLayout — navegação interna com 5 abas", () => {
  it("renderiza as cinco abas com alvos grandes", () => {
    renderPX("/app/px");

    const nav = screen.getByRole("navigation", { name: "Navegação do Space PX" });
    expect(nav).toBeInTheDocument();
    for (const label of ["Início", "Avisos", "Comunidades", "Mercado", "Perfil"]) {
      expect(screen.getByRole("link", { name: label })).toBeInTheDocument();
    }
    // Alvos grandes, uso com uma mão só: a barra tem 68px de altura.
    expect(nav.querySelector(".h-\\[68px\\]")).toBeInTheDocument();
  });

  it("marca a aba da rota atual como ativa", () => {
    renderPX("/app/px/avisos");

    expect(screen.getByRole("link", { name: "Avisos" })).toHaveClass("text-primary-text");
    expect(screen.getByRole("link", { name: "Início" })).not.toHaveClass("text-primary-text");
    expect(screen.getByRole("link", { name: "Comunidades" })).not.toHaveClass("text-primary-text");
  });

  it("navega entre as abas ao tocar e atualiza a aba ativa", () => {
    renderPX("/app/px");

    expect(screen.getByText("Home page")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Início" })).toHaveClass("text-primary-text");

    fireEvent.click(screen.getByRole("link", { name: "Mercado" }));

    expect(screen.getByText("Market page")).toBeInTheDocument();
    expect(screen.queryByText("Home page")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mercado" })).toHaveClass("text-primary-text");
    expect(screen.getByRole("link", { name: "Início" })).not.toHaveClass("text-primary-text");

    fireEvent.click(screen.getByRole("link", { name: "Comunidades" }));

    expect(screen.getByText("Communities page")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Comunidades" })).toHaveClass("text-primary-text");
  });

  it("oculta a barra interna quando a página filha pede (conversa da comunidade)", () => {
    renderPX("/app/px", <HideTabBarOnMount />);

    expect(screen.getByText("Hidden page")).toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Navegação do Space PX" }),
    ).not.toBeInTheDocument();
  });
});

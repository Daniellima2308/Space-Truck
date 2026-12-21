import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BinoAvatar } from "@/components/BinoAvatar";

const IDLE = "/branding/bino/animacoes/01_idle_neutro.mp4";
const PENSANDO = "/branding/bino/animacoes/03_pensando_velhinho.mp4";

function videos(container: HTMLElement) {
  return [...container.querySelectorAll("video")];
}

describe("BinoAvatar crossfade", () => {
  it("troca de situação carrega no slot invisível e promove ao tocar", () => {
    const { container, rerender } = render(
      <BinoAvatar situation="repouso" />,
    );
    let [visible, hidden] = videos(container);
    expect(visible.getAttribute("src")).toBe(IDLE);
    expect(visible.className).toContain("opacity-100");
    expect(hidden.className).toContain("opacity-0");

    // Situação trocou: o slot invisível já nasce com o clipe novo,
    // sem remontar os <video> e sem tirar o atual de cena.
    rerender(<BinoAvatar situation="pensando" />);
    [visible, hidden] = videos(container);
    expect(visible.getAttribute("src")).toBe(IDLE);
    expect(visible.className).toContain("opacity-100");
    expect(hidden.getAttribute("src")).toBe(PENSANDO);
    expect(hidden.className).toContain("opacity-0");

    // Começou a tocar: promove o novo e o anterior vira reserva
    // mantendo o clipe dele durante o fade (sem trocar conteúdo).
    fireEvent.playing(hidden);
    [visible, hidden] = videos(container);
    expect(hidden.getAttribute("src")).toBe(PENSANDO);
    expect(hidden.className).toContain("opacity-100");
    expect(visible.getAttribute("src")).toBe(IDLE);
    expect(visible.className).toContain("opacity-0");
  });

  it("voltar pra situação anterior antes de promover não quebra o par", () => {
    const { container, rerender } = render(
      <BinoAvatar situation="repouso" />,
    );
    rerender(<BinoAvatar situation="pensando" />);
    rerender(<BinoAvatar situation="repouso" />);
    const [visible, hidden] = videos(container);
    expect(visible.getAttribute("src")).toBe(IDLE);
    expect(visible.className).toContain("opacity-100");
    expect(hidden.className).toContain("opacity-0");
  });
});

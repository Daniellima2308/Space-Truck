import { act, fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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

  it("canplay do reserva toca e playing promove; sem transição não promove", () => {
    const { container, rerender } = render(
      <BinoAvatar situation="repouso" />,
    );
    // Sem transição pendente: playing em qualquer slot não troca o par.
    let [visible, hidden] = videos(container);
    fireEvent.playing(hidden);
    fireEvent.playing(visible);
    [visible, hidden] = videos(container);
    expect(visible.className).toContain("opacity-100");

    rerender(<BinoAvatar situation="ouvindo" />);
    [visible, hidden] = videos(container);
    expect(hidden.getAttribute("src")).toContain("02_ouvindo.mp4");
    fireEvent.canPlay(hidden);
    fireEvent.playing(hidden);
    [visible, hidden] = videos(container);
    expect(hidden.className).toContain("opacity-100");
    expect(visible.getAttribute("src")).toBe(IDLE);
  });

  it("fallback promove o reserva mesmo sem playing/canplay", () => {
    vi.useFakeTimers();
    try {
      const { container, rerender } = render(
        <BinoAvatar situation="repouso" />,
      );
      rerender(<BinoAvatar situation="pensando" />);
      act(() => {
        vi.advanceTimersByTime(300);
      });
      const [visible, hidden] = videos(container);
      expect(hidden.getAttribute("src")).toBe(PENSANDO);
      expect(hidden.className).toContain("opacity-100");
      expect(visible.className).toContain("opacity-0");
    } finally {
      vi.useRealTimers();
    }
  });

  it("erro de playback cai pro pôster e avatar parado não monta vídeo", () => {
    const { container, rerender } = render(
      <BinoAvatar situation="repouso" />,
    );
    fireEvent.error(videos(container)[0]);
    expect(videos(container)).toHaveLength(0);
    expect(container.querySelector("img")).not.toBeNull();

    rerender(<BinoAvatar situation="pensando" animated={false} />);
    expect(videos(container)).toHaveLength(0);
    const avatar = container.querySelector("[data-bino-situation]");
    expect(avatar?.getAttribute("data-bino-animated")).toBe("false");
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

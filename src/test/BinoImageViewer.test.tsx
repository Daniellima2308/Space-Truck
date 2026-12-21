import { fireEvent, render, screen } from "@testing-library/react";

const pointer = (
  target: HTMLElement,
  type: string,
  pointerId: number,
  clientX: number,
  clientY: number,
) => {
  const event = new MouseEvent(type, { bubbles: true, clientX, clientY });
  Object.defineProperty(event, "pointerId", { value: pointerId });
  fireEvent(target, event);
};
import { describe, expect, it, vi } from "vitest";
import { BinoImageViewer } from "@/components/BinoImageViewer";

describe("visualizador de foto do Bino", () => {
  it("mostra a foto inteira e fecha no X e no Esc", () => {
    const onClose = vi.fn();
    render(
      <BinoImageViewer
        src="blob:original"
        fallbackSrc="data:image/jpeg;base64,AAAA"
        alt="Foto que tu vai me mandar"
        onClose={onClose}
      />,
    );
    expect(screen.getByTestId("bino-image-viewer-img")).toHaveAttribute(
      "src",
      "blob:original",
    );
    fireEvent.keyDown(screen.getByTestId("bino-image-viewer"), {
      key: "Escape",
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("bino-image-viewer-close"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("zoom pelos botões e voltar ao tamanho normal", () => {
    render(
      <BinoImageViewer src="data:x" alt="Foto" onClose={() => undefined} />,
    );
    expect(screen.getByTestId("bino-image-viewer-reset")).toHaveTextContent(
      "100%",
    );
    fireEvent.click(screen.getByTestId("bino-image-viewer-zoom-in"));
    expect(screen.getByTestId("bino-image-viewer-reset")).toHaveTextContent(
      "150%",
    );
    fireEvent.click(screen.getByTestId("bino-image-viewer-reset"));
    expect(screen.getByTestId("bino-image-viewer-reset")).toHaveTextContent(
      "100%",
    );
  });

  it("toque duplo amplia e volta; pinça amplia e arrasto move sem saltar", () => {
    render(
      <BinoImageViewer src="data:x" alt="Foto" onClose={() => undefined} />,
    );
    const stage = screen.getByTestId("bino-image-viewer-stage");
    const img = screen.getByTestId("bino-image-viewer-img");
    // Toque duplo: 100% -> 250% -> 100%.
    pointer(stage, "pointerdown", 1, 100, 100);
    pointer(img, "pointerup", 1, 100, 100);
    pointer(stage, "pointerdown", 1, 100, 100);
    pointer(img, "pointerup", 1, 100, 100);
    expect(screen.getByTestId("bino-image-viewer-reset")).toHaveTextContent(
      "250%",
    );
    pointer(stage, "pointerdown", 1, 100, 100);
    pointer(img, "pointerup", 1, 100, 100);
    pointer(stage, "pointerdown", 1, 100, 100);
    pointer(img, "pointerup", 1, 100, 100);
    expect(screen.getByTestId("bino-image-viewer-reset")).toHaveTextContent(
      "100%",
    );
    // Pinça: dois dedos afastando ampliam.
    pointer(stage, "pointerdown", 1, 100, 100);
    pointer(stage, "pointerdown", 2, 200, 100);
    pointer(stage, "pointermove", 2, 300, 100);
    expect(screen.getByTestId("bino-image-viewer-reset")).not.toHaveTextContent(
      "100%",
    );
    // Levanta o segundo dedo e arrasta com o primeiro: sem salto.
    pointer(stage, "pointerup", 2, 300, 100);
    pointer(stage, "pointermove", 1, 110, 100);
    expect(img.style.transform).toContain("translate(10px, 0px)");
    pointer(stage, "pointerup", 1, 110, 100);
  });

  it("Tab fica preso nos botões do visualizador", () => {
    render(
      <BinoImageViewer src="data:x" alt="Foto" onClose={() => undefined} />,
    );
    const close = screen.getByTestId("bino-image-viewer-close");
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(
      screen.getByTestId("bino-image-viewer-zoom-out"),
    );
  });

  it("zoom pra fora, toque fora fecha e Shift+Tab volta pro último botão", () => {
    const onClose = vi.fn();
    render(<BinoImageViewer src="data:x" alt="Foto" onClose={onClose} />);
    fireEvent.click(screen.getByTestId("bino-image-viewer-zoom-in"));
    fireEvent.click(screen.getByTestId("bino-image-viewer-zoom-out"));
    expect(screen.getByTestId("bino-image-viewer-reset")).toHaveTextContent(
      "100%",
    );
    const zoomOut = screen.getByTestId("bino-image-viewer-zoom-out");
    zoomOut.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(
      screen.getByTestId("bino-image-viewer-close"),
    );
    const stage = screen.getByTestId("bino-image-viewer-stage");
    pointer(stage, "pointerdown", 1, 10, 10);
    pointer(stage, "pointerup", 1, 10, 10);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("original que não abre cai pra versão comprimida", () => {
    render(
      <BinoImageViewer
        src="blob:quebrado"
        fallbackSrc="data:image/jpeg;base64,AAAA"
        alt="Foto"
        onClose={() => undefined}
      />,
    );
    fireEvent.error(screen.getByTestId("bino-image-viewer-img"));
    expect(screen.getByTestId("bino-image-viewer-img")).toHaveAttribute(
      "src",
      "data:image/jpeg;base64,AAAA",
    );
  });
});

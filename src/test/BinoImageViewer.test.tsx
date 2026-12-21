import { fireEvent, render, screen } from "@testing-library/react";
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

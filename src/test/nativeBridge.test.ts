import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  copyText,
  listenNativeBackButton,
  openExternalUrl,
  publicUrl,
  saveOrShareFile,
} from "@/lib/nativeBridge";
import { referralLink } from "@/features/access/waitlistGift";

const mocks = vi.hoisted(() => ({
  isNativePlatform: vi.fn(),
  browserOpen: vi.fn(),
  clipboardWrite: vi.fn(),
  writeFile: vi.fn(),
  share: vi.fn(),
  addListener: vi.fn(),
  exitApp: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: mocks.isNativePlatform },
}));
vi.mock("@capacitor/app", () => ({
  App: { addListener: mocks.addListener, exitApp: mocks.exitApp },
}));
vi.mock("@capacitor/browser", () => ({
  Browser: { open: mocks.browserOpen },
}));
vi.mock("@capacitor/clipboard", () => ({
  Clipboard: { write: mocks.clipboardWrite },
}));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Cache: "CACHE" },
  Filesystem: { writeFile: mocks.writeFile },
}));
vi.mock("@capacitor/share", () => ({
  Share: { share: mocks.share },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isNativePlatform.mockReturnValue(true);
  mocks.browserOpen.mockResolvedValue(undefined);
  mocks.clipboardWrite.mockResolvedValue(undefined);
  mocks.writeFile.mockResolvedValue({ uri: "file:///cache/relatorio.pdf" });
  mocks.share.mockResolvedValue({ activityType: "test" });
  mocks.addListener.mockResolvedValue({ remove: vi.fn() });
  mocks.exitApp.mockResolvedValue(undefined);
});

describe("nativeBridge no APK", () => {
  it("URL pública e link de indicação não usam localhost", () => {
    expect(publicUrl("/termos")).toBe("https://spacetruckapp.com/termos");
    expect(referralLink("BINO-7K2QX9")).toBe("https://spacetruckapp.com/i/7K2QX9");
  });

  it("link externo abre no navegador do sistema e copiar usa o aparelho", async () => {
    await openExternalUrl("https://wa.me/?text=oi");
    expect(mocks.browserOpen).toHaveBeenCalledWith({ url: "https://wa.me/?text=oi" });

    await copyText("VINCULAR 123456");
    expect(mocks.clipboardWrite).toHaveBeenCalledWith({ string: "VINCULAR 123456" });
  });

  it("arquivo gerado vai pra folha de compartilhar, não download invisível", async () => {
    await saveOrShareFile(new Blob(["pdf"], { type: "application/pdf" }), "relatorio.pdf", "Relatório");

    expect(mocks.writeFile).toHaveBeenCalledWith(
      expect.objectContaining({ path: "relatorio.pdf", directory: "CACHE" }),
    );
    expect(mocks.share).toHaveBeenCalledWith({
      title: "Relatório",
      files: ["file:///cache/relatorio.pdf"],
      dialogTitle: "Relatório",
    });
  });

  it("voltar fecha diálogo, depois navega, e só na raiz sai", async () => {
    await listenNativeBackButton();
    const listener = mocks.addListener.mock.calls[0][1];
    const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);

    listener({ canGoBack: true });
    expect(back).toHaveBeenCalledTimes(1);
    expect(mocks.exitApp).not.toHaveBeenCalled();

    listener({ canGoBack: false });
    expect(mocks.exitApp).toHaveBeenCalledTimes(1);

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    document.body.appendChild(dialog);
    const escape = vi.fn();
    document.addEventListener("keydown", escape);
    listener({ canGoBack: true });
    expect(escape).toHaveBeenCalled();
    expect(back).toHaveBeenCalledTimes(1);
    dialog.setAttribute("role", "listbox");
    listener({ canGoBack: false });
    expect(escape).toHaveBeenCalledTimes(2);
    expect(escape.mock.calls[1][0].key).toBe("Escape");
    expect(mocks.exitApp).toHaveBeenCalledTimes(1);
    document.removeEventListener("keydown", escape);
    dialog.remove();
    back.mockRestore();
  });
});

describe("nativeBridge na web", () => {
  it("mantém origem, window.open, clipboard e download de sempre", async () => {
    mocks.isNativePlatform.mockReturnValue(false);
    expect(publicUrl("/termos")).toBe(`${window.location.origin}/termos`);
    expect(referralLink("BINO-7K2QX9")).toBe(`${window.location.origin}/i/7K2QX9`);

    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await openExternalUrl("https://wa.me/?text=oi");
    expect(open).toHaveBeenCalledWith("https://wa.me/?text=oi", "_blank", "noopener,noreferrer");
    open.mockRestore();

    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    await copyText("oi");
    expect(writeText).toHaveBeenCalledWith("oi");

    const createObjectURL = vi.fn(() => "blob:relatorio");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    await saveOrShareFile(new Blob(["pdf"]), "relatorio.pdf", "Relatório");
    expect(click).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:relatorio");
    click.mockRestore();

    await expect(listenNativeBackButton()).resolves.toBeTypeOf("function");
    expect(mocks.addListener).not.toHaveBeenCalled();
  });
});

describe("nativeBridge bordas", () => {
  it("cancelar compartilhar não é erro; erro real sobe", async () => {
    mocks.share.mockRejectedValueOnce(new Error("Share canceled"));
    await expect(
      saveOrShareFile(new Blob(["pdf"]), "relatorio.pdf", "Relatório"),
    ).resolves.toBeUndefined();

    mocks.share.mockRejectedValueOnce(new Error("sem app pra compartilhar"));
    await expect(
      saveOrShareFile(new Blob(["pdf"]), "relatorio.pdf", "Relatório"),
    ).rejects.toThrow("sem app pra compartilhar");
  });

  it("copiar na web sem clipboard usa textarea", async () => {
    mocks.isNativePlatform.mockReturnValue(false);
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    const exec = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", { value: exec, configurable: true });
    await copyText("oi");
    expect(exec).toHaveBeenCalledWith("copy");
  });
});

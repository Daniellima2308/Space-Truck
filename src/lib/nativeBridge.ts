import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { Clipboard } from "@capacitor/clipboard";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

/**
 * Ponte com o aparelho (auditoria do APK, 19/12/2026).
 *
 * Dentro do Capacitor a origem é https://localhost: tudo que monta URL
 * pública a partir de window.location.origin quebra (link de indicação,
 * retorno de e-mail), download por âncora/blob cai no vazio (WebView do
 * Android não tem gerenciador de download), copiar pode não existir e
 * link externo precisa sair do WebView. Na web nada muda.
 */

export const PUBLIC_ORIGIN = "https://spacetruckapp.com";

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

/** URL pública de um caminho do site, certa também dentro do APK. */
export function publicUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (isNativeApp() || typeof window === "undefined") {
    return `${PUBLIC_ORIGIN}${normalized}`;
  }
  return `${window.location.origin}${normalized}`;
}

/** Abre endereço externo fora do app (navegador do sistema no APK). */
export async function openExternalUrl(url: string): Promise<void> {
  if (isNativeApp()) {
    await Browser.open({ url });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/** Copia texto; no APK usa a área de transferência do aparelho. */
export async function copyText(text: string): Promise<void> {
  if (isNativeApp()) {
    await Clipboard.write({ string: text });
    return;
  }
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    if (!document.execCommand("copy")) throw new Error("copy falhou");
  } finally {
    textarea.remove();
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo."));
    reader.readAsDataURL(blob);
  });
}

/**
 * Entrega um arquivo gerado (PDF, card PNG) pro usuário: na web baixa,
 * no APK grava no cache e abre a folha de compartilhar/salvar do
 * Android — âncora com download não faz nada no WebView.
 */
export async function saveOrShareFile(
  blob: Blob,
  fileName: string,
  title: string,
): Promise<void> {
  if (!isNativeApp()) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
    return;
  }
  const data = await blobToBase64(blob);
  const { uri } = await Filesystem.writeFile({
    path: fileName,
    data,
    directory: Directory.Cache,
  });
  try {
    await Share.share({ title, files: [uri], dialogTitle: title });
  } catch (error) {
    // Cancelar a folha de compartilhar não é erro pro usuário.
    if (!/cancel/i.test(error instanceof Error ? error.message : String(error))) throw error;
  }
}

/**
 * Botão voltar do Android fecha primeiro a lista ou diálogo, depois volta
 * na navegação, e só na primeira tela sai do app. Sem ouvinte, voltar
 * com diálogo aberto navegava a rota por baixo dele.
 */
export async function listenNativeBackButton(): Promise<() => void> {
  if (!isNativeApp()) return () => undefined;
  const handle = await App.addListener("backButton", ({ canGoBack }) => {
    const openDialog = document.querySelector(
      '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="listbox"][data-state="open"]',
    );
    if (openDialog) {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      return;
    }
    if (canGoBack) window.history.back();
    else void App.exitApp();
  });
  return () => {
    void handle.remove();
  };
}

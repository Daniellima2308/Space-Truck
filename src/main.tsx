import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@/context/ThemeContext";
import App from "./App.tsx";
import "./index.css";
import { isNativeApp } from "@/lib/nativeBridge";
import { observeApp } from "@/lib/appDiagnostics";
import { initOtaUpdates } from "@/lib/otaUpdate";

const stopObserving = observeApp(window);
if (import.meta.hot) import.meta.hot.dispose(stopObserving);

// OTA do APK: confirma o pacote atual e procura versão nova
// (na web é no-op). Antes do render pra não atrasar o rollback.
void initOtaUpdates();

createRoot(document.getElementById("root")!).render(
  <ThemeProvider>
    <App />
  </ThemeProvider>
);

// Pacote de animações do Bino: baixa uma vez, depois funciona offline.
// Escopo contido em /app (Bloco B; sem barra final pra controlar
// também a home exata /app, não só /app/...): o site público não pode ser
// interceptado nem servido de cache velho. O registro antigo de escopo
// raiz é desregistrado pra não ficar preso no navegador de quem já usa;
// as páginas do app seguem controladas pelo registro novo, que continua
// interceptando as animações em /branding/bino/animacoes/.
// No APK os assets já vão dentro do app: service worker só traria cache velho.
if (!isNativeApp() && "serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    void (async () => {
      try {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(
          registrations
            .filter((registration) => new URL(registration.scope).pathname === "/")
            .map((registration) => registration.unregister()),
        );
        await navigator.serviceWorker.register("/sw.js", { scope: "/app" });
      } catch {
        // Sem service worker o app funciona igual, só sem o pacote offline.
      }
    })();
  });
}

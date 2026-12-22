import type { CapacitorConfig } from "@capacitor/cli";

// Space Truck nativo (Android primeiro, iOS depois sem refazer).
// O webDir é o build Vite normal; scripts/prepare-mobile.mjs troca a
// home pública (index.html) pela entrada do app (app.html) antes do
// `cap sync`, então o APK abre direto no app, não no site.
const config: CapacitorConfig = {
  appId: "com.spacetruckapp.app",
  appName: "Space Truck",
  webDir: "dist",
  plugins: {
    // OTA auto-hospedado em modo manual (src/lib/otaUpdate.ts): o
    // plugin não fala com servidor da Capgo nem manda estatística;
    // quem decide baixar é o nosso código, do nosso domínio.
    CapacitorUpdater: {
      autoUpdate: "off",
      updateUrl: "https://spacetruckapp.com/ota/stable.json",
      channelUrl: "https://spacetruckapp.com/ota/stable.json",
      statsUrl: "",
      allowModifyUrl: false,
      // A versão do pacote é "9.0.0-<commit>" (scripts/package-ota.mjs);
      // a trava de versão mínima do plugin não se aplica ao nosso
      // esquema e só bloquearia pacote válido.
      builtinMinimum: false,
      // Download de ~5 MB em sinal fraco de estrada: o padrão de
      // 20s derrubava a atualização no meio do caminho.
      responseTimeout: 120,
    },
  },
};

export default config;

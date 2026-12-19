import type { CapacitorConfig } from "@capacitor/cli";

// Space Truck nativo (Android primeiro, iOS depois sem refazer).
// O webDir é o build Vite normal; scripts/prepare-mobile.mjs troca a
// home pública (index.html) pela entrada do app (app.html) antes do
// `cap sync`, então o APK abre direto no app, não no site.
const config: CapacitorConfig = {
  appId: "com.spacetruckapp.app",
  appName: "Space Truck",
  webDir: "dist",
};

export default config;

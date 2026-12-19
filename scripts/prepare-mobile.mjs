// Prepara o dist/ pro Capacitor: a raiz do APK precisa abrir o app
// (app.html), não a home pública do site (index.html). Roda depois do
// `vite build` e antes do `cap sync` (ver script build:mobile).
import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";

const dist = path.resolve(process.cwd(), "dist");
const appHtml = path.join(dist, "app.html");
const indexHtml = path.join(dist, "index.html");

if (!existsSync(appHtml)) {
  console.error("dist/app.html não existe — rode `npm run build` antes.");
  process.exit(1);
}

copyFileSync(appHtml, indexHtml);
console.log("dist/index.html agora é a entrada do app (mobile).");

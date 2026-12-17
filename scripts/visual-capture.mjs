// Captura de telas para o teste visual proprio (substituto do Chromatic,
// sem cota e sem custo). Uso: node scripts/visual-capture.mjs <pasta-saida>
// Espera o app servido em http://127.0.0.1:4173 (vite preview).
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const outDir = process.argv[2] || "visual-screenshots";
const baseUrl = process.env.VISUAL_BASE_URL || "http://127.0.0.1:4173";
const routes = [
  ["inicio", "/"],
  ["login", "/login"],
  ["cadastro", "/register"],
];
const viewports = [
  ["celular", { width: 390, height: 844 }],
  ["desktop", { width: 1366, height: 768 }],
];

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch(
  process.env.PLAYWRIGHT_USE_SYSTEM_CHROME === "1" ? { channel: "chrome" } : {},
);
try {
  for (const [vpName, viewport] of viewports) {
    const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
    for (const [name, route] of routes) {
      await page.goto(`${baseUrl}${route}`, { waitUntil: "networkidle" });
      // Congela animacao/transicao para a foto ser comparavel entre execucoes.
      await page.addStyleTag({
        content: "*,*::before,*::after{animation:none!important;transition:none!important}",
      });
      await page.waitForFunction(
        () => (document.querySelector("#root")?.textContent?.trim().length ?? 0) > 20,
        { timeout: 15000 },
      );
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${outDir}/${name}-${vpName}.png` });
      console.log(`capturado ${name}-${vpName}`);
    }
    await page.close();
  }
} finally {
  await browser.close();
}

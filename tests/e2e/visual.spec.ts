import { expect, test } from "@playwright/test";
import { resetBrowserState } from "./helpers/browserState";

// Teste visual proprio e gratuito (substitui o Chromatic, sem cota):
// captura as telas publicas em celular e desktop, anexa as fotos ao
// relatorio do Playwright (artefato do CI) e reprova tela em branco,
// quebrada ou com rolagem horizontal. Comparacao pixel a pixel base x PR
// fica em scripts/visual-capture.mjs + scripts/visual-compare.py.
const routes = [
  { name: "inicio", path: "/", content: /saiba se a viagem deu lucro|fila do acesso antecipado/i, root: "body" },
  { name: "login", path: "/login", content: /esqueci minha senha/i, root: "#root" },
  { name: "cadastro", path: "/register", content: /fila do acesso antecipado|e-mail/i, root: "#root" },
];
const viewports = [
  { name: "celular", width: 390, height: 844 },
  { name: "desktop", width: 1366, height: 768 },
];

test.describe("Space Truck visual (gratis, sem Chromatic)", () => {
  for (const viewport of viewports) {
    for (const route of routes) {
      test(`${route.name} ${viewport.name} renderiza sem quebrar`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await resetBrowserState(page);
        await page.goto(route.path, { waitUntil: "networkidle" });
        await page.addStyleTag({
          content: "*,*::before,*::after{animation:none!important;transition:none!important}",
        });
        await expect(page).toHaveURL(new RegExp(`${route.path.replace("/", "\\/")}$`));
        await expect(page.locator(route.root).first()).toBeVisible();
        await expect(page.locator(route.root).first()).toContainText(route.content);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, "rolagem horizontal inesperada").toBeLessThanOrEqual(1);
        const shot = await page.screenshot();
        expect(shot.byteLength, "captura vazia ou tela em branco").toBeGreaterThan(10_000);
        await testInfo.attach(`${route.name}-${viewport.name}`, {
          body: shot,
          contentType: "image/png",
        });
      });
    }
  }
});

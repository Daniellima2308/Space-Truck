import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block", reducedMotion: "reduce", hasTouch: true });

test.beforeEach(async ({ page, baseURL }) => {
  const server = new URL(baseURL ?? "");
  if (!["127.0.0.1", "localhost", "[::1]"].includes(server.hostname)) {
    throw new Error("A simulação de seleção de carga exige servidor local.");
  }
  const user = { id: "00000000-0000-4000-8000-000000000099", email: "px@example.invalid", role: "authenticated" };
  const profile = { user_id: user.id, role: "user", access_status: "approved", has_seen_tutorial: true };

  // Isola a navegação. Não transmitir dados de teste ao backend.
  await page.routeWebSocket("**/*", () => {});
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/auth/v1/token") {
      return route.fulfill({ json: { access_token: "local", refresh_token: "local", expires_in: 3600, token_type: "bearer", user } });
    }
    if (url.pathname === "/auth/v1/user") return route.fulfill({ json: user });
    if (url.pathname.startsWith("/rest/v1/")) {
      const rows = url.pathname === "/rest/v1/profiles" ? [profile] : [];
      return route.fulfill({ json: request.headers().accept?.includes("pgrst.object") ? rows[0] ?? null : rows });
    }
    if (url.origin === server.origin && request.method() === "GET") return route.continue();
    return route.abort();
  });
  await page.goto("/login");
  await page.getByLabel("E-mail", { exact: true }).fill(user.email);
  await page.getByLabel("Senha", { exact: true }).fill("exemplo-local");
  await page.getByRole("button", { name: "Acessar minha conta" }).click();
  await expect(page).toHaveURL(/\/app\/?$/);
});

for (const width of [320, 390]) {
  test(`tipo de carga e eixos pelo app em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await page.goto("/app/freight-analysis");
    const cargo = page.getByRole("combobox", { name: "Tipo de Carga" });
    const axles = page.getByRole("combobox", { name: "Nº de Eixos" });
    const list = page.getByRole("listbox");
    await expect(cargo).toHaveText("Carga Geral");
    await expect(axles).toHaveText("3 eixos");
    await cargo.tap();
    await expect(list).toHaveAttribute("data-state", "open");
    await expect(list).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(cargo).toHaveText("Carga Geral");
    await cargo.tap();
    await page.getByRole("option", { name: "Carga Perigosa" }).tap();
    await expect(cargo).toHaveText("Carga Perigosa");
    await axles.focus();
    await page.keyboard.press("Enter");
    await expect(list).toBeVisible();
    await page.keyboard.press("End");
    await expect(page.getByRole("option", { name: "9 eixos" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(axles).toHaveText("9 eixos");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

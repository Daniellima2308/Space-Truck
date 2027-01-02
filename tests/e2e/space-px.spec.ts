import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block", reducedMotion: "reduce", hasTouch: true });

test.beforeEach(async ({ page, baseURL }) => {
  const server = new URL(baseURL ?? "");
  if (!["127.0.0.1", "localhost", "[::1]"].includes(server.hostname)) {
    throw new Error("A simulação de navegação do Space PX exige servidor local.");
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
  test(`busca e abas do Space PX a ${width}px ficam livres e a posição do Bino é preservada`, async ({ page }) => {
    await page.setViewportSize({ width, height: 750 });
    const saved = width === 320 ? null : JSON.stringify({ x: 16, y: 596 });
    if (saved) await page.evaluate(pos => localStorage.setItem("bino-medallion-pos", pos), saved);
    await page.goto("/app/px/comunidades");

    const nav = page.getByRole("navigation", { name: "Navegação do Space PX" });
    const bino = page.getByTestId("bino-medallion-wrap");
    const search = page.getByRole("searchbox", { name: "Buscar comunidade" });
    await expect(bino).toBeVisible();
    await expect(nav.getByRole("link")).toHaveCount(5);
    const gap = await search.evaluate(input => {
      const icon = input.parentElement!.querySelector("svg")!;
      const textStart = input.getBoundingClientRect().left + parseFloat(getComputedStyle(input).paddingLeft);
      return textStart - icon.getBoundingClientRect().right;
    });
    expect(gap).toBeGreaterThanOrEqual(6);
    await search.fill("frete");
    await search.blur();
    await expect(bino).toBeVisible();
    const bottom = await bino.evaluate(el => el.getBoundingClientRect().bottom);
    expect(bottom).toBeLessThan(await nav.evaluate(el => el.getBoundingClientRect().top));
    await nav.getByRole("link", { name: "Perfil" }).click();
    await expect(page).toHaveURL(/\/px\/perfil$/);
    await page.locator("#nav-home").click();
    await expect(nav).toHaveCount(0);
    await expect(bino).toBeVisible();
    expect(await bino.evaluate(el => innerHeight - el.getBoundingClientRect().bottom)).toBe(84);
    expect(await page.evaluate(() => localStorage.getItem("bino-medallion-pos"))).toBe(saved);

    // A posição salva sob a barra só deve mudar quando o usuário reposiciona o Bino.
    await page.goto("/app/px/comunidades");
    await expect(nav).toBeVisible();
    const button = page.getByTestId("bino-chat-button");
    const top = () => button.evaluate(el => el.getBoundingClientRect().top);
    const start = await top();
    await button.press("ArrowUp");
    await expect.poll(top).toBe(start - 16);
    await button.press("ArrowUp");
    await expect.poll(top).toBe(start - 32);
  });
}

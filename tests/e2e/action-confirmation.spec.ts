import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block", reducedMotion: "reduce", hasTouch: true, viewport: { width: 390, height: 760 } });

async function openHistory(page: Page, baseURL: string | undefined, theme: string) {
  const server = new URL(baseURL ?? "");
  if (!["127.0.0.1", "localhost", "[::1]"].includes(server.hostname)) {
    throw new Error("A simulação do histórico exige servidor local.");
  }

  const user = { id: "00000000-0000-4000-8000-000000000042", email: "diario@example.invalid", role: "authenticated" };
  const created_at = "2026-01-02T12:00:00Z";
  const vehicle = { id: "vehicle-1", user_id: user.id, brand: "Marca", model: "Teste", plate: "LAB0000", current_km: 1000, created_at };
  const deletions: string[] = [];
  const tables: Record<string, unknown[]> = {
    profiles: [{ user_id: user.id, role: "user", access_status: "approved", has_seen_tutorial: true, personal_expenses_enabled: true }],
    vehicles: [vehicle],
    trips: [{ id: "trip-1", vehicle_id: vehicle.id, user_id: user.id, status: "finished", created_at, finished_at: created_at }],
  };
  await page.routeWebSocket("**/*", () => {});
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/auth/v1/token") {
      return route.fulfill({ json: { access_token: "local", refresh_token: "local", expires_in: 3600, token_type: "bearer", user } });
    }
    if (url.pathname === "/auth/v1/user") return route.fulfill({ json: user });
    if (url.pathname === "/rest/v1/trips" && request.method() === "DELETE") {
      deletions.push(url.searchParams.get("id") ?? "");
      tables.trips = [];
      return route.fulfill({ status: 204 });
    }
    if (url.pathname.startsWith("/rest/v1/")) {
      const rows = tables[url.pathname.slice("/rest/v1/".length)] ?? [];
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
  await page.evaluate(value => localStorage.setItem("theme", value), theme);
  await page.goto("/app/history");
  return deletions;
}

for (const [width, theme] of [[320, "light"], [390, "dark"]] as const) {
  test(`limpeza do histórico no próprio app, ${width}px, tema ${theme}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 640 });
    await page.emulateMedia({ reducedMotion: width === 320 ? "reduce" : "no-preference" });
    const native: string[] = [];
    page.on("dialog", async event => { native.push(event.type()); await event.dismiss(); });
    const deletions = await openHistory(page, baseURL, theme);
    const start = page.getByRole("button", { name: "Limpar", exact: true });
    const dialog = page.getByRole("alertdialog", { name: "Limpar o histórico?" });
    const cancel = dialog.getByRole("button", { name: "Cancelar" });
    const erase = dialog.getByRole("button", { name: "Apagar histórico" });
    await start.click();
    await expect(cancel).toBeFocused();
    await expect(erase).toBeInViewport({ ratio: 1 });
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(start).toBeFocused();
    await start.tap();
    await cancel.tap();
    await expect(dialog).toHaveCount(0);
    expect(deletions).toEqual([]);
    await start.tap();
    await erase.tap();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => deletions.length).toBe(1);
    await expect(start).toHaveCount(0);
    expect(deletions).toEqual(["in.(trip-1)"]);
    expect(native).toEqual([]);
  });
}

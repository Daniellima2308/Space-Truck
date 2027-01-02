import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block", reducedMotion: "reduce", hasTouch: true });

async function prepareDashboard(page: Page, baseURL: string | undefined) {
  const server = new URL(baseURL ?? "");
  if (!["127.0.0.1", "localhost", "[::1]"].includes(server.hostname)) {
    throw new Error("O cenário fictício de viagem só roda em servidor local.");
  }

  const created_at = new Date().toISOString();
  const user_id = "00000000-0000-4000-8000-000000000001";
  const vehicle_id = "00000000-0000-4000-8000-000000000002";
  const email = "painel@example.invalid";
  const user = { id: user_id, email, role: "authenticated", aud: "authenticated", created_at, app_metadata: {}, user_metadata: {} };
  const tables: Record<string, object[]> = {
    profiles: [{ user_id, access_status: "approved", approved_at: created_at, role: "user", has_seen_tutorial: true }],
    vehicles: [{
      id: vehicle_id, user_id, brand: "Veículo", model: "Teste", plate: "LAB0000", current_km: 15_000,
      operation_profile: "driver_owner", is_fleet_owner: true, created_at, st245_revision: 0,
    }],
    trips: [{
      id: "00000000-0000-4000-8000-000000000003", user_id, vehicle_id, status: "open",
      created_at, finished_at: null, st245_revision: 0,
    }],
    maintenance_services: [{
      id: "00000000-0000-4000-8000-000000000004", user_id, vehicle_id, service_name: "Óleo do motor",
      last_change_km: 5230, interval_km: 10_000, created_at,
    }],
  };

  // Não encaminhar autenticação, dados de teste ou assinaturas de tempo real.
  await page.routeWebSocket("**/*", () => {});
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path === "/auth/v1/token") {
      return route.fulfill({ json: { access_token: "local", refresh_token: "local", expires_in: 3600, token_type: "bearer", user } });
    }
    if (path === "/auth/v1/user") return route.fulfill({ json: user });
    if (path.startsWith("/rest/v1/")) {
      const rows = tables[path.slice("/rest/v1/".length)] ?? [];
      const single = request.headers().accept?.includes("pgrst.object");
      return route.fulfill({ json: single ? rows[0] ?? null : rows });
    }
    if (url.origin === server.origin && request.method() === "GET") return route.continue();
    return route.abort();
  });
  await page.goto("/login");
  await page.getByLabel("E-mail", { exact: true }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("exemplo-local");
  await page.getByRole("button", { name: "Acessar minha conta" }).click();
  await expect(page.getByText(/230 km/)).toBeVisible();
}

for (const width of [320, 390]) {
  test(`painel a ${width}px mantém a ação de viagem, os períodos e o PDF acessíveis`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: width === 320 ? 750 : 844 });
    await prepareDashboard(page, baseURL);
    const action = page.getByRole("button", { name: "Continuar Operação", exact: true });
    const bino = page.getByTestId("bino-medallion-wrap");
    await expect(bino).toBeVisible();
    const right = await action.evaluate(el => el.getBoundingClientRect().right);
    expect(right).toBeLessThan(await bino.evaluate(el => el.getBoundingClientRect().left));

    const group = page.getByRole("group", { name: "Período do resumo" });
    await group.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const pdf = page.getByRole("button", { name: "PDF", exact: true });
    await expect(pdf).toBeInViewport({ ratio: 1 });
    const all = group.getByRole("button", { name: "Todos", exact: true });
    await all.click();
    await expect(all).toHaveAttribute("aria-pressed", "true");
    expect(await group.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
    await expect(pdf).toBeInViewport({ ratio: 1 });
    const download = page.waitForEvent("download");
    await pdf.click();
    const file = await download;
    expect(await file.failure()).toBeNull();
    expect(file.suggestedFilename()).toMatch(/todos-os-periodos\.pdf$/);
  });
}

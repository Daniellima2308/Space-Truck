import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block", reducedMotion: "reduce", hasTouch: true, viewport: { width: 390, height: 760 } });

async function openDiary(page: Page, baseURL: string | undefined, loseResponse = false) {
  const server = new URL(baseURL ?? "");
  if (!["127.0.0.1", "localhost", "[::1]"].includes(server.hostname)) {
    throw new Error("A simulação do Diário de Gastos exige servidor local.");
  }

  const user = { id: "00000000-0000-4000-8000-000000000042", email: "diario@example.invalid", role: "authenticated" };
  const created_at = "2026-01-02T12:00:00Z";
  const vehicle = { id: "vehicle-1", user_id: user.id, model: "Teste", plate: "LAB0000", current_km: 1000, created_at };
  const entries: { id: string; value: number; date: string }[] = [];
  const tables: Record<string, unknown[]> = {
    profiles: [{ user_id: user.id, role: "user", access_status: "approved", has_seen_tutorial: true, personal_expenses_enabled: true }],
    vehicles: [vehicle],
    trips: [{ id: "trip-1", vehicle_id: vehicle.id, user_id: user.id, status: "open", created_at, finished_at: null }],
    personal_expenses: entries,
  };
  await page.routeWebSocket("**/*", () => {});
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/auth/v1/token") {
      return route.fulfill({ json: { access_token: "local", refresh_token: "local", expires_in: 3600, token_type: "bearer", user } });
    }
    if (url.pathname === "/auth/v1/user") return route.fulfill({ json: user });
    if (url.pathname === "/rest/v1/personal_expenses" && request.method() === "POST") {
      const row = { ...request.postDataJSON(), id: String(entries.length + 1), created_at };
      entries.push(row);
      // A gravação ocorreu. O retorno pode demorar ou se perder no caminho.
      await new Promise(resolve => setTimeout(resolve, 800));
      if (loseResponse) return route.fulfill({ status: 504, json: { message: "LAB_internal_error" } });
      return route.fulfill({ status: 201, json: [row] });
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
  await page.goto("/app/personal-expenses");
  return entries;
}

async function fillExpense(page: Page) {
  await page.getByRole("button", { name: "Novo Gasto Pessoal" }).click();
  await page.getByPlaceholder("Descrição (opcional)").fill("Janta LAB");
  await page.getByPlaceholder("Valor (R$)").fill("37.50");
  return page.getByRole("button", { name: "Salvar", exact: true });
}

test("dois toques enquanto o diário salva geram só uma despesa", async ({ page, baseURL }) => {
  const entries = await openDiary(page, baseURL);
  const save = await fillExpense(page);
  await save.dblclick();
  await expect(page.getByRole("button", { name: "Novo Gasto Pessoal" })).toBeVisible();
  expect(entries.map(item => item.value)).toEqual([37.5]);
  await expect(page.getByText("Janta LAB", { exact: true })).toHaveCount(1);
});

test("resposta incerta mantém o rascunho e consultar a lista não repete a gravação", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const entries = await openDiary(page, baseURL, true);
  await (await fillExpense(page)).click();
  await expect(page.getByText("Confira a lista antes de repetir.")).toBeVisible();
  const draft = page.getByRole("group", { name: "Rascunho" });
  await expect(draft).toContainText("Janta LAB");
  await expect(draft).toContainText("37,50");
  await expect(page.getByRole("link", { name: "Suporte" })).toHaveAttribute("href", "/app/help/solicitacao/problema");
  await expect(page.getByRole("button", { name: "Salvar", exact: true })).toHaveCount(0);
  await expect(page.getByText("Gasto pessoal salvo")).toHaveCount(0);
  await expect(page.getByText(/LAB_internal_error/)).toHaveCount(0);
  await page.getByRole("button", { name: "Atualizar lista" }).click();
  await expect(page.getByRole("list", { name: "Gastos da viagem" }).getByText("Janta LAB")).toHaveCount(1);
  await expect(page.getByText("Compare com a lista")).toBeVisible();
  await expect(page.getByText("Descartar só remove o rascunho.")).toBeVisible();
  await expect(draft).toBeVisible();
  const discard = page.getByRole("button", { name: "Descartar rascunho" });
  const bino = page.getByTestId("bino-medallion-wrap");
  await expect(bino).toBeVisible();
  const top = await bino.evaluate(el => el.getBoundingClientRect().top);
  expect(await discard.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(top);
  await discard.click();
  await expect(page.getByText("Janta LAB", { exact: true })).toHaveCount(1);
  expect(entries.map(item => item.value)).toEqual([37.5]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("dois gastos iguais e intencionais continuam possíveis", async ({ page, baseURL }) => {
  const entries = await openDiary(page, baseURL);
  for (let count = 1; count <= 2; count++) {
    await (await fillExpense(page)).click();
    await expect(page.getByText("Janta LAB", { exact: true })).toHaveCount(count);
  }
  expect(entries.map(item => item.value)).toEqual([37.5, 37.5]);
});

test("sem sinal, o toque duplo cria um só item na fila da conta", async ({ page, baseURL }) => {
  const entries = await openDiary(page, baseURL);
  const save = await fillExpense(page);
  await page.getByLabel("Data do gasto").fill("2026-02-28");
  await page.context().setOffline(true);
  await save.dblclick();
  await expect(page.getByRole("button", { name: "Novo Gasto Pessoal" })).toBeVisible();
  const queue = await page.evaluate(() => JSON.parse(
    localStorage.getItem("copiloto-offline-queue:v2:00000000-0000-4000-8000-000000000042") || "[]",
  ));
  expect(queue).toHaveLength(1);
  expect(queue[0]).toMatchObject({ type: "addPersonalExpense", payload: { trip_id: "trip-1", value: 37.5, date: "2026-02-28" } });
  expect(entries).toHaveLength(0);
});

test.describe("calendário do motorista", () => {
  test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR" });

  test("sugere o dia local ao abrir e preserva a data escolhida após a virada", async ({ page, baseURL }) => {
    await page.clock.setFixedTime(new Date("2026-12-30T16:30:00-03:00"));
    const entries = await openDiary(page, baseURL);
    await expect(page.getByRole("button", { name: "Novo Gasto Pessoal" })).toBeVisible();
    await page.clock.setFixedTime(new Date("2026-12-31T22:30:00-03:00"));
    const save = await fillExpense(page);
    const date = page.getByLabel("Data do gasto");
    await expect(date).toHaveValue("2026-12-31");
    await date.fill("2026-12-29");
    await page.clock.setFixedTime(new Date("2027-01-01T00:05:00-03:00"));
    await save.click();
    await expect(page.getByText("Janta LAB", { exact: true })).toBeVisible();
    expect(entries.map(entry => entry.date)).toEqual(["2026-12-29"]);
    await page.getByRole("button", { name: "Novo Gasto Pessoal" }).click();
    await expect(date).toHaveValue("2027-01-01");
  });
});

test("escolhe a categoria sem abrir uma janela nativa", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const entries = await openDiary(page, baseURL);
  const save = await fillExpense(page);
  const category = page.getByRole("combobox", { name: "Categoria" });
  await category.tap();
  await expect(page.getByRole("listbox")).toBeInViewport({ ratio: 1 });
  await page.getByRole("option", { name: /Banho/ }).tap();
  await expect(category).toContainText("Banho");
  await save.click();
  await expect(category).toBeDisabled();
  await expect(page.getByRole("button", { name: "Novo Gasto Pessoal" })).toBeVisible();
  expect(entries).toMatchObject([{ category: "banho" }]);
});

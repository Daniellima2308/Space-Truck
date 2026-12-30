import { expect, test } from "@playwright/test";
import { resetBrowserState } from "./helpers/browserState";

test.describe("Space Truck app smoke", () => {
  test("loads the static public home without the SPA", async ({ page }) => {
    await resetBrowserState(page);
    await page.goto("/");

    await expect(page).toHaveTitle(/space truck/i);
    await expect(page.locator("body")).toContainText(/saiba se a viagem deu lucro/i);
    await expect(page.locator("body")).toContainText(/fila do acesso antecipado/i);
    await expect(page.locator("#root")).toHaveCount(0);
  });

  test("unknown route answers a real 404 in pt-BR", async ({ page }) => {
    await resetBrowserState(page);
    const response = await page.goto("/rota-que-nao-existe");

    expect(response?.status()).toBe(404);
    await expect(page.locator("body")).toContainText(/essa página saiu da rota/i);
  });

  test("/inicio redirects to the public home", async ({ page }) => {
    await resetBrowserState(page);
    await page.goto("/inicio");

    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("body")).toContainText(/fila do acesso antecipado/i);
  });

  test("redirects a signed-out trip link to login and opens password recovery", async ({ page }) => {
    await resetBrowserState(page);
    await page.goto("/trip/ativa");
    await expect(page).toHaveURL(/\/login$/);
    await page.getByRole("link", { name: "Esqueci minha senha" }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await expect(page.getByRole("button", { name: "Enviar link de recuperação" })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/login$/);
  });
});

test("simula pelo login sem cadastro e só leva valores com consentimento", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await resetBrowserState(page);
  await page.goto("/login");
  await page.getByRole("link", { name: /Simular sem cadastro/i }).click();
  await expect(page).toHaveURL(/\/#instrumento$/);

  const consent = page.locator(".cta .ponte-check");
  const saved = () => page.evaluate(() => sessionStorage.getItem("space-truck:simulacao-ponte:v1"));
  await expect(consent).toBeHidden();
  await page.locator("#ajustar").click();
  await page.locator("#num-frete").fill("6200");
  await page.getByRole("button", { name: "Ver resultado" }).press("Enter");
  await expect(page.locator("#controles")).toBeHidden();
  await expect(page.locator("#instrumento .resultado")).toBeFocused();
  await expect(page.locator("#saldo")).toContainText("2.061");
  await expect(consent).toBeVisible();
  await expect(consent).not.toBeChecked();
  expect(await saved()).toBeNull();

  await consent.check();
  await page.locator('[data-preset="curta"]').click();
  await expect(consent).toBeHidden();
  await page.locator("#ajustar").click();
  await page.locator("#num-frete").fill("3100");
  await page.locator("#verResultado").click();
  await expect(consent).not.toBeChecked();
  await consent.check();
  await page.locator(".cta .cta-fila").click();
  await expect(page).toHaveURL(/\/register$/);
  expect(JSON.parse((await saved()) ?? "null")).toMatchObject({ v: 1, carga: 3100 });
});

test("entrar na fila sem marcar a opção mantém a simulação fora da conta", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await resetBrowserState(page);
  await page.locator("#ajustar").click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.locator("#num-frete").fill("3900");
  await page.locator("#verResultado").click();
  await page.locator(".cta .cta-fila").click();
  await expect(page).toHaveURL(/\/register$/);
  expect(await page.evaluate(() => sessionStorage.getItem("space-truck:simulacao-ponte:v1"))).toBeNull();
});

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

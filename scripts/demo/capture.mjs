// Captura da UI real do Space Truck com fixture local, sem rede de produção.
import { chromium, expect } from "@playwright/test";

import { randomBytes } from "node:crypto";
import { mkdir, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createFixtureApi, DEMO_ORIGIN, DEMO_EMAIL } from "./fixture-api.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const APP_ORIGIN = "http://127.0.0.1:4178";
const output = path.resolve(process.argv[2] ?? path.join(tmpdir(), "space-truck-demo-captures-" + Date.now()));
const password = randomBytes(18).toString("hex");
const fixture = createFixtureApi({ password });
const recordings = [];
const blocked = new Map();
const errors = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const viewport = { width: 390, height: 844 };
await mkdir(output, { recursive: true });
const appEnv = {
  ...process.env,
  VITE_SUPABASE_URL: DEMO_ORIGIN,
  VITE_SUPABASE_PUBLISHABLE_KEY: "demo-local-only-not-a-key",
  VITE_TOMTOM_API_KEY: "",
  VITE_ENABLE_DEV_PREVIEW: "false",
  VITE_RECEIPT_REFERENCE_FORMAT: "legacy-url",
};
// O build usa valores exclusivamente locais; o script não reutiliza dist de produção.
const build = spawnSync(process.execPath, [path.join(root, "node_modules/vite/bin/vite.js"), "build", "--mode", "development"], {
  cwd: root, env: appEnv, stdio: "inherit",
});
if (build.status !== 0) throw new Error("Não foi possível compilar a UI real.");
let browser;
let server;
let context;
try {
  // Serve o build usando a configuração oficial de rotas da aplicação.
  // Importa preview depois de preparar o ambiente, sem expor o servidor.
  const { preview } = await import("vite");
  server = await preview({ root, preview: { host: "127.0.0.1", port: 4178, strictPort: true } });
  const browserArgs = process.env.DEMO_CHROMIUM_PATH ? { executablePath: process.env.DEMO_CHROMIUM_PATH } : {};
  browser = await chromium.launch({ ...browserArgs, headless: true, args: ["--no-sandbox"] });
  context = await browser.newContext({
    viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "pt-BR", colorScheme: "dark",
    timezoneId: "America/Sao_Paulo", serviceWorkers: "block", recordVideo: { dir: output, size: viewport },
  });
  // Fail closed: só o localhost do build e o simulador em memória são acessíveis.
  // A origem fake não tem servidor escutando e todas as respostas são locais.
  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === APP_ORIGIN) return route.continue();
    if (url.origin !== DEMO_ORIGIN) {
      blocked.set(url.origin, (blocked.get(url.origin) ?? 0) + 1);
      return route.abort("blockedbyclient");
    }
    let body;
    try { body = req.postDataJSON(); } catch { body = undefined; }
    const result = fixture({ url: req.url(), method: req.method(), headers: await req.allHeaders(), body });
    if (!result) return route.abort("blockedbyclient");
    return route.fulfill({
      status: result.status,
      headers: {
        "Access-Control-Allow-Origin": APP_ORIGIN,
        "Access-Control-Allow-Headers": "*",
        "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
        "Access-Control-Expose-Headers": "Content-Range",
        "Content-Type": "application/json",
      },
      body: result.body === null ? "" : JSON.stringify(result.body),
    });
  });
  await context.routeWebSocket("**/*", (socket) => socket.close());
  // Suppress optional notification prompt in this clean demo only.
  await context.addInitScript(() => { sessionStorage.setItem("notif-dismissed", "1"); });
  const makePage = async () => {
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    return page;
  };
  const finish = async (page, name) => {
    const video = page.video();
    await page.close();
    const dest = path.join(output, name + ".webm");
    await video.saveAs(dest);
    await video.delete();
    recordings.push({ name, file: path.basename(dest), bytes: (await stat(dest)).size });
  };
  const screenshot = (page, name) => page.screenshot({ path: path.join(output, name + ".png"), scale: "device" });
  const start = async (page, route, text) => {
    await page.goto(APP_ORIGIN + route, { waitUntil: "domcontentloaded" });
    await expect(page.getByText(text, { exact: false }).first()).toBeVisible({ timeout: 20000 });
    await sleep(800);
  };
  // Login normal pela tela real. Nenhuma flag de bypass de autenticação.
  const login = await makePage();
  await start(login, "/login", "Bem-vindo de volta");
  await screenshot(login, "00-login");
  await login.getByLabel("E-mail", { exact: true }).fill(DEMO_EMAIL);
  await login.getByLabel("Senha", { exact: true }).fill(password);
  await login.getByRole("button", { name: "Acessar minha conta" }).click();
  // O login pode navegar para a home estática. Abrir o app com a sessão normal emitida.
  await sleep(900);
  await login.goto(APP_ORIGIN + "/app", { waitUntil: "domcontentloaded" });
  await expect(login.getByText(/troca|manutenção/i).first()).toBeVisible({ timeout: 20000 });
  await expect(login.getByRole("button", { name: "Operação", exact: true })).toBeVisible();
  await screenshot(login, "01-painel");
  await sleep(1250);
  // A gravação de login é comprovação privada, não é material para Reels.
  await finish(login, "00-login-demo");
  const dashboard = await makePage();
  await start(dashboard, "/app", /manutenção/i);
  await sleep(1000);
  await dashboard.mouse.wheel(0, 420);
  await sleep(1200);
  await screenshot(dashboard, "01-painel-resultado");
  await dashboard.mouse.wheel(0, -420);
  await sleep(900);
  await finish(dashboard, "01-painel");
  const maintenance = await makePage();
  await start(maintenance, "/app/maintenance", "Óleo de Motor");
  await expect(maintenance.getByText(/572[.\s]480/)).toBeVisible();
  await screenshot(maintenance, "02-manutencao");
  await sleep(1700);
  await maintenance.getByRole("button", { name: "Adicionar Serviço de Manutenção" }).click();
  await maintenance.getByRole("combobox").click();
  await maintenance.getByRole("option", { name: "Filtro de Combustível", exact: true }).click();
  await maintenance.getByPlaceholder("KM da Última Troca").fill("572000");
  await maintenance.getByPlaceholder("Intervalo (KM)").fill("15000");
  await screenshot(maintenance, "03-manutencao-formulario");
  await sleep(1300);
  await maintenance.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(maintenance.getByRole("button", { name: "Adicionar Serviço de Manutenção" })).toBeVisible({ timeout: 15000 });
  await expect(maintenance.getByText("Filtro de Combustível", { exact: true })).toBeVisible({ timeout: 15000 });
  await expect(maintenance.getByText("Faltam 14.520 km", { exact: true })).toBeVisible();
  await screenshot(maintenance, "04-manutencao-salva");
  await sleep(1300);
  await finish(maintenance, "02-manutencao");
  const history = await makePage();
  await start(history, "/app/history", "Histórico");
  await screenshot(history, "05-historico");
  await sleep(1900);
  await finish(history, "03-historico");
  const tools = await makePage();
  await start(tools, "/app/tools", "Ferramentas");
  await screenshot(tools, "06-ferramentas");
  await sleep(1300);
  await finish(tools, "04-ferramentas");
  const operation = await makePage();
  await start(operation, "/app/operation", "Cockpit operacional");
  await screenshot(operation, "07-operacao");
  await sleep(1600);
  await finish(operation, "05-operacao");
  if (errors.length) throw new Error("Erros JavaScript na captura: " + errors.join("; "));
  await writeFile(path.join(output, "manifesto.json"), JSON.stringify({
    viewport, demo: true, origin: APP_ORIGIN, reference: "UI real; dados e autenticação simulados exclusivamente em memória",
    recordings, blockedExternalOrigins: [...blocked.entries()],
    commit: spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).stdout.trim(),
  }, null, 2));
  console.log("Capturas validadas:", recordings, "em", output);
} finally {
  await context?.close();
  await browser?.close();
  await new Promise((resolve) => server?.httpServer.close(resolve) ?? resolve());
}

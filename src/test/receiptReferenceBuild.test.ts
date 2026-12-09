import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const require = createRequire(import.meta.url);
const viteCli = join(dirname(require.resolve("vite/package.json")), "bin/vite.js");
// npm test runs at the repository root; do not resolve through the jsdom URL.
const configPath = resolve(process.cwd(), "vite.config.ts");
const variable = "VITE_RECEIPT_REFERENCE_FORMAT";
const diagnostic = "VITE_RECEIPT_REFERENCE_FORMAT inválido";
const workspaces: string[] = [];

afterEach(() => {
  for (const root of workspaces.splice(0)) rmSync(root, { recursive: true, force: true });
});

function runBuild(options: { value?: string; envFile?: string; mode?: string } = {}) {
  const root = mkdtempSync(join(tmpdir(), "receipt-format-build-"));
  workspaces.push(root);
  writeFileSync(join(root, "index.html"), '<script type="module" src="/main.js"></script>');
  writeFileSync(join(root, "main.js"), 'document.body.textContent = import.meta.env.VITE_RECEIPT_REFERENCE_FORMAT ?? "legacy-url";');
  const mode = options.mode ?? "production";
  if (options.envFile !== undefined) {
    writeFileSync(join(root, ".env." + mode), variable + "=" + options.envFile + "\n");
  }

  const env = { ...process.env };
  delete env[variable];
  if (options.value !== undefined) env[variable] = options.value;
  const result = spawnSync(process.execPath, [viteCli, "build", "--config", configPath, "--mode", mode], {
    cwd: root, env, encoding: "utf8", timeout: 30_000,
  });
  if (result.error) throw result.error;
  const dist = join(root, "dist");
  const output = result.stdout + result.stderr;
  const assets = resolve(dist, "assets");
  const bundle = existsSync(assets)
    ? readdirSync(assets).filter(name => name.endsWith(".js")).map(name => readFileSync(join(assets, name), "utf8")).join("\n")
    : "";
  return { status: result.status, output, bundle, published: existsSync(join(dist, "index.html")) };
}

describe("validação do formato de comprovantes no build Vite", () => {
  it.each([
    { label: "ausente", value: undefined, expected: "legacy-url" },
    { label: "legado", value: "legacy-url", expected: "legacy-url" },
    { label: "canônico", value: "canonical", expected: "canonical" },
  ])("aceita formato $label e gera o bundle correto", ({ value, expected }) => {
    const result = runBuild({ value });
    expect(result.status, result.output).toBe(0);
    expect(result.published).toBe(true);
    expect(result.bundle).toContain(expected);
  }, 40_000);

  it.each(["", "canoncial", "CANONICAL", " canonical ", "public-url"])("rejeita formato inválido %j sem gerar build", value => {
    const result = runBuild({ value });
    expect(result.status).not.toBe(0);
    expect(result.output).toContain(diagnostic);
    expect(result.published).toBe(false);
  }, 40_000);

  it("valida o arquivo .env do modo selecionado", () => {
    const valid = runBuild({ mode: "development", envFile: "canonical" });
    expect(valid.status, valid.output).toBe(0);
    expect(valid.bundle).toContain("canonical");

    const invalid = runBuild({ mode: "development", envFile: "invalid" });
    expect(invalid.status).not.toBe(0);
    expect(invalid.output).toContain(diagnostic);
    expect(invalid.published).toBe(false);
  }, 80_000);

  it("respeita a precedência da variável de processo sobre .env", () => {
    const valid = runBuild({ envFile: "invalid", value: "legacy-url" });
    expect(valid.status, valid.output).toBe(0);
    expect(valid.bundle).toContain("legacy-url");

    const invalid = runBuild({ envFile: "canonical", value: "" });
    expect(invalid.status).not.toBe(0);
    expect(invalid.output).toContain(diagnostic);
    expect(invalid.published).toBe(false);
  }, 80_000);
});

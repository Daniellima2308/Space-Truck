// Publica o pacote OTA do APK junto do deploy de produção.
//
// Roda depois do `vite build` (script "build"): monta
// dist/ota/bundle-<versão>.zip só com o que o aplicativo usa
// (entrada do app, assets e arquivos públicos referenciados pelo
// código) e dist/ota/stable.json com versão, URL, checksum SHA-256
// e o APK mínimo compatível. O app confere esse manifesto na
// abertura (src/lib/otaUpdate.ts) e baixa o pacote sozinho.
//
// Fora de produção (dev, CI, preview) não faz nada: pacote OTA só
// nasce de deploy aprovado na main. Pra gerar localmente:
//   OTA_PACKAGE=1 OTA_VERSION=<versão> npm run build
//
// Mudança nativa (plugin/permissão nova) exige subir
// OTA_MIN_NATIVE_VERSION_CODE no mesmo PR: APK antigo demais ignora
// o pacote em vez de quebrar.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { zipSync } from "fflate";

const PUBLIC_ORIGIN = "https://spacetruckapp.com";
// Versão é "9.0.0-<commit>": URL do pacote única e imutável, e o
// prefixo numérico alto impede o plugin de recusar o pacote por
// comparar a versão com a do APK (builtinMinimum): um commit
// começando com 0 ou 1 seria lido como versão menor que a nativa
// e o download seria bloqueado sem aviso.
const VERSION_PATTERN = /^[a-f0-9]{40}$/;

function shouldPackage() {
  return process.env.OTA_PACKAGE === "1" || process.env.VERCEL_ENV === "production";
}

function walk(dir, base, out) {
  for (const entry of readdirSync(dir).sort()) {
    const full = path.join(dir, entry);
    const relative = path.relative(base, full).split(path.sep).join("/");
    if (statSync(full).isDirectory()) walk(full, base, out);
    else out.push(relative);
  }
  return out;
}

/** Arquivos públicos (/branding/..., /site/...) citados no código do app. */
function referencedPublicFiles(dist, textFiles) {
  const found = new Set();
  const pattern = /["'`](\/(?:branding|site)\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]+)["'`]/g;
  for (const file of textFiles) {
    const content = readFileSync(path.join(dist, file), "utf8");
    for (const match of content.matchAll(pattern)) {
      const relative = match[1].slice(1);
      if (existsSync(path.join(dist, relative))) found.add(relative);
    }
  }
  return found;
}

function collectBundleFiles(dist) {
  const files = new Set();
  for (const dir of ["assets", "branding/bino/animacoes"]) {
    const full = path.join(dist, dir);
    if (existsSync(full)) for (const file of walk(full, dist, [])) files.add(file);
  }
  // Logos montados dinamicamente (useBrandAsset) que o scanner de
  // referências não enxerga: sem eles, login/dashboard ficam sem logo.
  for (const file of [
    "favicon.ico",
    "logo.png",
    "manifest.webmanifest",
    "placeholder.svg",
    "branding/space-truck/logo/space-truck-logo-principal-com-slogan-branco.png",
    "branding/space-truck/logo/space-truck-logo-principal-com-slogan-preto.png",
    "branding/space-truck/wordmark/space-truck-wordmark-horizontal-preto.png",
  ]) {
    if (existsSync(path.join(dist, file))) files.add(file);
  }
  const textFiles = [...files].filter((file) => /\.(js|css|html|json|webmanifest)$/.test(file));
  textFiles.push("app.html");
  for (const file of referencedPublicFiles(dist, textFiles)) files.add(file);
  return [...files].sort();
}

function main() {
  if (!shouldPackage()) {
    console.log("OTA: fora de produção, pacote não gerado.");
    return;
  }
  const commit =
    process.env.OTA_VERSION || process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || "";
  const version = VERSION_PATTERN.test(commit) ? `9.0.0-${commit}` : commit;
  if (!/^9\.0\.0-[a-f0-9]{40}$/.test(version)) {
    console.error("OTA: versão ausente ou inválida (defina OTA_VERSION).");
    process.exit(1);
  }
  const minNativeVersionCode = Number(process.env.OTA_MIN_NATIVE_VERSION_CODE || "2");
  if (!Number.isInteger(minNativeVersionCode) || minNativeVersionCode < 1) {
    console.error("OTA: OTA_MIN_NATIVE_VERSION_CODE inválido.");
    process.exit(1);
  }

  const dist = path.resolve(process.cwd(), "dist");
  const appHtml = path.join(dist, "app.html");
  if (!existsSync(appHtml)) {
    console.error("OTA: dist/app.html não existe — rode o build antes.");
    process.exit(1);
  }

  const entries = { "index.html": new Uint8Array(readFileSync(appHtml)) };
  for (const file of collectBundleFiles(dist)) {
    entries[file] = new Uint8Array(readFileSync(path.join(dist, file)));
  }
  const zip = zipSync(entries, { level: 6 });
  const checksum = createHash("sha256").update(zip).digest("hex");

  const otaDir = path.join(dist, "ota");
  mkdirSync(otaDir, { recursive: true });
  const bundleName = `bundle-${version}.zip`;
  writeFileSync(path.join(otaDir, bundleName), zip);
  const manifest = {
    version,
    url: `${PUBLIC_ORIGIN}/ota/${bundleName}`,
    checksum,
    minNativeVersionCode,
  };
  writeFileSync(path.join(otaDir, "stable.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(
    `OTA: ${bundleName} (${(zip.byteLength / 1024 / 1024).toFixed(1)} MB, ` +
      `${Object.keys(entries).length} arquivos, APK mínimo ${minNativeVersionCode}).`,
  );
}

main();

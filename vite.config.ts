import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import crypto from "crypto";
import fs from "fs";
import path from "path";

// As animações do Bino vivem no repositório em base64
// (.github/bino-animacoes-b64/*.b64): o conector do GitHub só grava
// texto e o app não tem permissão de workflow pra decodificar no CI.
// Este plugin decodifica no build (dist/branding/bino/animacoes/) e
// serve decodificado no dev, então o app sempre recebe imagem real.
const BINO_ANIMACOES_B64_DIR = path.resolve(
  import.meta.dirname,
  ".github/bino-animacoes-b64",
);
const BINO_ANIMACOES_URL_PREFIX = "/branding/bino/animacoes/";

// Assets da home pública (Bino, símbolo, fontes) vivem em base64 pelo
// mesmo motivo das animações: o conector do GitHub só grava texto.
// O build decodifica pra dist/site/ e o dev serve decodificado.
const SITE_ASSETS_B64_DIR = path.resolve(
  import.meta.dirname,
  ".github/site-assets-b64",
);
const SITE_ASSETS_URL_PREFIX = "/site/";

function readSiteAssets(): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  if (!fs.existsSync(SITE_ASSETS_B64_DIR)) return files;
  for (const entry of fs.readdirSync(SITE_ASSETS_B64_DIR).sort()) {
    if (!entry.endsWith(".b64")) continue;
    const name = entry.slice(0, -".b64".length);
    const encoded = fs.readFileSync(path.join(SITE_ASSETS_B64_DIR, entry), "utf8");
    files.set(name, Buffer.from(encoded.trim(), "base64"));
  }
  return files;
}

function siteAssetContentType(name: string): string {
  if (name.endsWith(".webp")) return "image/webp";
  if (name.endsWith(".jpg")) return "image/jpeg";
  if (name.endsWith(".woff2")) return "font/woff2";
  return "application/octet-stream";
}

// Rotas do domínio, espelhando o vercel.json pro dev e pro preview:
// SPA só em /app/* e nas telas de auth; legadas redirecionam pra /app/*;
// /inicio volta pra home pública; o resto sem arquivo é 404 de verdade.
const SPA_ROUTES = new Set([
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/aguardando",
]);
const LEGACY_ROUTES = new Set([
  "/vehicles",
  "/new-trip",
  "/freight-analysis",
  "/history",
  "/perfil",
  "/operation",
  "/tools",
  "/more",
  "/menu",
  "/maintenance",
  "/personal-expenses",
  "/help",
  "/px",
]);
const LEGACY_PREFIXES = ["/trip/", "/help/", "/px/"];
// Páginas públicas estáticas (Bloco B PR-A4): URL limpa no dev/preview
// igual ao cleanUrls da Vercel.
const PUBLIC_PAGES = new Map([
  ["/historia", "/historia.html"],
  ["/termos", "/termos.html"],
  ["/privacidade", "/privacidade.html"],
  ["/cookies", "/cookies.html"],
  ["/ferramentas/custo-km", "/ferramentas/custo-km.html"],
]);

type RouteRequest = { url?: string };
type RouteResponse = {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (body?: string | Buffer) => void;
};

function routeSiteRequest(
  req: RouteRequest,
  res: RouteResponse,
  next: () => void,
  notFoundBody: () => string | undefined,
) {
  const [pathname, query] = (req.url ?? "/").split("?", 2);
  const suffix = query ? `?${query}` : "";
  const redirect = (to: string) => {
    res.statusCode = 301;
    res.setHeader("Location", `${to}${suffix}`);
    res.end();
  };
  if (pathname === "/inicio") return redirect("/");
  const publicPage = PUBLIC_PAGES.get(pathname);
  if (publicPage) {
    req.url = publicPage + suffix;
    return next();
  }
  if (pathname === "/app.html") return redirect("/app");
  if (LEGACY_ROUTES.has(pathname)) return redirect(`/app${pathname}`);
  if (LEGACY_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return redirect(`/app${pathname}`);
  }
  if (pathname === "/app" || pathname.startsWith("/app/") || SPA_ROUTES.has(pathname)) {
    req.url = "/app.html";
    return next();
  }
  // Arquivo (tem extensão), home e entradas conhecidas seguem o fluxo.
  if (pathname === "/" || pathname.includes(".")) return next();
  const body = notFoundBody();
  if (!body) return next();
  res.statusCode = 404;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(body);
}

function siteAssetsPlugin(): Plugin {
  return {
    name: "site-publico-assets-e-rotas",
    generateBundle() {
      for (const [name, source] of readSiteAssets()) {
        this.emitFile({ type: "asset", fileName: `site/${name}`, source });
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split("?")[0] ?? "";
        if (url.startsWith(SITE_ASSETS_URL_PREFIX)) {
          const name = decodeURIComponent(url.slice(SITE_ASSETS_URL_PREFIX.length));
          const source = readSiteAssets().get(name);
          if (source) {
            res.setHeader("Content-Type", siteAssetContentType(name));
            res.end(source);
            return;
          }
        }
        routeSiteRequest(req, res, next, () => {
          const file = path.resolve(import.meta.dirname, "404.html");
          return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined;
        });
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        routeSiteRequest(req, res, next, () => {
          const file = path.resolve(process.cwd(), "dist/404.html");
          return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined;
        });
      });
    },
  };
}

const BINO_ANIMACOES_OFICIAIS = new Set([
  "00_poster_bino.webp",
  "01_idle_neutro.mp4",
  "02_ouvindo.mp4",
  "03_pensando_velhinho.mp4",
  "04_respondendo.mp4",
]);

function binoContentType(name: string): string {
  if (name.endsWith(".mp4")) return "video/mp4";
  if (name.endsWith(".webp")) return "image/webp";
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
  if (name.endsWith(".png")) return "image/png";
  return "application/octet-stream";
}

let binoAnimationsCache: Map<string, Buffer> | undefined;
let binoAnimationsStamp = "";
let binoAnimationsCheckedAt = 0;

function readBinoAnimations(): Map<string, Buffer> {
  // Middleware de dev chama isto a cada requisição: dentro de 1s,
  // devolve o cache sem reler a pasta do disco.
  const now = Date.now();
  if (binoAnimationsCache && now - binoAnimationsCheckedAt < 1000) {
    return binoAnimationsCache;
  }
  binoAnimationsCheckedAt = now;
  // Invalida se a pasta mudar (arquivo novo/editado no dev sem reiniciar).
  const stamp = fs.existsSync(BINO_ANIMACOES_B64_DIR)
    ? fs
        .readdirSync(BINO_ANIMACOES_B64_DIR)
        .sort()
        .map((entry) => {
          try {
            return `${entry}:${fs.statSync(path.join(BINO_ANIMACOES_B64_DIR, entry)).mtimeMs}`;
          } catch {
            return `${entry}:missing`;
          }
        })
        .join("|")
    : "";
  if (binoAnimationsCache && stamp === binoAnimationsStamp) {
    return binoAnimationsCache;
  }
  binoAnimationsStamp = stamp;
  const files = new Map<string, Buffer>();
  try {
    if (fs.existsSync(BINO_ANIMACOES_B64_DIR)) {
      for (const entry of fs.readdirSync(BINO_ANIMACOES_B64_DIR).sort()) {
        if (!entry.endsWith(".b64")) continue;
        const name = entry.slice(0, -".b64".length);
        if (!BINO_ANIMACOES_OFICIAIS.has(name)) continue;
        const encoded = fs.readFileSync(
          path.join(BINO_ANIMACOES_B64_DIR, entry),
          "utf8",
        );
        files.set(name, Buffer.from(encoded.trim(), "base64"));
      }
    }
  } catch {
    // Arquivo sumiu no meio da leitura (dev): reaproveita o cache
    // anterior em vez de derrubar a requisição/build.
    if (binoAnimationsCache) return binoAnimationsCache;
    throw new Error("Não consegui ler as animações do Bino em base64.");
  }
  binoAnimationsCache = files;
  return files;
}

// O sw.js final é gerado aqui: nome do cache = hash do pacote (mudou
// qualquer animação, o cache antigo é apagado no activate e o pacote
// novo baixa) e lista de arquivos derivada da pasta, sem duplicar à mão.
function renderServiceWorker(files: Map<string, Buffer>): string {
  const template = fs.readFileSync(
    path.resolve(import.meta.dirname, "public/sw.js"),
    "utf8",
  );
  const hash = crypto.createHash("sha256");
  for (const [name, source] of files) hash.update(name).update(source);
  const version = hash.digest("hex").slice(0, 12);
  const list = [...files.keys()].map(
    (name) => `${BINO_ANIMACOES_URL_PREFIX}${name}`,
  );
  return template
    .replace("__BINO_CACHE_VERSION__", version)
    .replace("__BINO_FILES__", JSON.stringify(list, null, 2));
}

function binoAnimationsPlugin(): Plugin {
  return {
    name: "bino-animations-base64",
    generateBundle() {
      const files = readBinoAnimations();
      for (const [name, source] of files) {
        this.emitFile({
          type: "asset",
          fileName: `branding/bino/animacoes/${name}`,
          source,
        });
      }
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: renderServiceWorker(files),
      });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split("?")[0] ?? "";
        if (!url.startsWith(BINO_ANIMACOES_URL_PREFIX)) return next();
        const name = decodeURIComponent(
          url.slice(BINO_ANIMACOES_URL_PREFIX.length),
        );
        const source = readBinoAnimations().get(name);
        if (!source) return next();
        res.setHeader("Content-Type", binoContentType(name));
        res.setHeader("Accept-Ranges", "bytes");
        // Safari/iOS pede Range pra tocar <video>: responde 206 com
        // o trecho fatiado, igual ao service worker em produção.
        const range = req.headers.range;
        const match =
          typeof range === "string" ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
        if (match && (match[1] !== "" || match[2] !== "")) {
          const total = source.length;
          let start: number;
          let end: number;
          if (match[1] === "") {
            // Sufixo: últimos N bytes.
            const suffix = Number(match[2]);
            start = Math.max(0, total - suffix);
            end = total - 1;
          } else {
            start = Number(match[1]);
            end = match[2] === "" ? total - 1 : Math.min(Number(match[2]), total - 1);
          }
          if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
            res.statusCode = 416;
            res.setHeader("Content-Range", `bytes */${total}`);
            res.end();
            return;
          }
          const slice = source.subarray(start, end + 1);
          res.statusCode = 206;
          res.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
          res.setHeader("Content-Length", String(slice.length));
          res.end(slice);
          return;
        }
        res.setHeader("Content-Length", String(source.length));
        res.end(source);
      });
    },
  };
}

// Validate the same resolved environment that Vite embeds into the client.
// An unset value preserves the legacy compatibility phase.
function validateReceiptReferenceFormat(): Plugin {
  return {
    name: "validate-receipt-reference-format",
    apply: "build",
    configResolved(config) {
      const format = config.env.VITE_RECEIPT_REFERENCE_FORMAT;
      if (format !== undefined && format !== "legacy-url" && format !== "canonical") {
        throw new Error("VITE_RECEIPT_REFERENCE_FORMAT inválido. Use legacy-url ou canonical, ou deixe a variável ausente.");
      }
    },
  };
}

// Entradas HTML que existem na raiz atual do Vite. No repositório são
// index.html + app.html; na fixture de teste (raiz temporária com só
// index.html) a entrada app não existe e não pode derrubar o build.
const htmlInputs = Object.fromEntries(
  (
    [
      ["main", "index.html"],
      ["app", "app.html"],
      ["404", "404.html"],
      ["historia", "historia.html"],
      ["termos", "termos.html"],
      ["privacidade", "privacidade.html"],
      ["cookies", "cookies.html"],
      ["ferramentas/custo-km", "ferramentas/custo-km.html"],
    ] as const
  ).filter(([, file]) => fs.existsSync(path.resolve(process.cwd(), file))),
);

export default defineConfig({
  define: {
    // Versão do pacote OTA deste build (commit do deploy): o app
    // compara com o manifesto pra não baixar o que já tem embutido.
    "import.meta.env.VITE_OTA_VERSION": JSON.stringify(
      process.env.OTA_VERSION ||
        (process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA
          ? `9.0.0-${process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA}`
          : ""),
    ),
  },
  server: {
    host: "0.0.0.0",
    port: 5000,
    allowedHosts: true,
    strictPort: true,
    hmr: {
      overlay: false,
    },
  },
  plugins: [validateReceiptReferenceFormat(), binoAnimationsPlugin(), siteAssetsPlugin(), react()],
  build: {
    rollupOptions: {
      // Home pública estática em index.html (zero React/Supabase),
      // SPA em app.html e 404.html real (Bloco B, rodada 3). Só
      // entram os HTML que existem na raiz atual (ver htmlInputs).
      input: htmlInputs,
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});

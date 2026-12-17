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

let binoAnimationsCache: Map<string, Buffer> | undefined;
let binoAnimationsStamp = "";

function readBinoAnimations(): Map<string, Buffer> {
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
        res.setHeader(
          "Content-Type",
          name.endsWith(".webp") ? "image/webp" : "image/png",
        );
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
    ] as const
  ).filter(([, file]) => fs.existsSync(path.resolve(process.cwd(), file))),
);

export default defineConfig({
  server: {
    host: "0.0.0.0",
    port: 5000,
    allowedHosts: true,
    strictPort: true,
    hmr: {
      overlay: false,
    },
  },
  plugins: [validateReceiptReferenceFormat(), binoAnimationsPlugin(), react()],
  build: {
    rollupOptions: {
      // Entrada dupla (Bloco B, rodada 1): index.html segue servindo
      // tudo como hoje e app.html nasce idêntico, pronto pra virar a
      // entrada da SPA quando a home pública assumir a raiz. Nenhum
      // comportamento muda nesta rodada. Só entram os HTML que
      // existem na raiz atual (ver htmlInputs acima).
      input: htmlInputs,
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});

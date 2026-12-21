/* Service worker do Space Truck — pacote de animações do Bino.
   Baixa os 4 MP4 3D + pôster uma vez na instalação e serve do
   cache depois: sem internet, o Bino continua animado.
   Só intercepta a pasta de animações; o resto do app passa direto.

   Safari/iOS só toca <video> com resposta a Range: quando o pedido
   traz Range, fatia o arquivo completo do cache e responde 206. */
const CACHE = "bino-animacoes-__BINO_CACHE_VERSION__";
const FILES = __BINO_FILES__;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("bino-animacoes-") && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function contentTypeFor(pathname) {
  if (pathname.endsWith(".mp4")) return "video/mp4";
  if (pathname.endsWith(".webp")) return "image/webp";
  if (pathname.endsWith(".jpg") || pathname.endsWith(".jpeg")) return "image/jpeg";
  if (pathname.endsWith(".png")) return "image/png";
  return "application/octet-stream";
}

async function fullResponse(request, waitUntil) {
  // Busca por URL (sem Range): o cache guarda sempre o arquivo
  // completo, nunca um trecho 206.
  const cached = await caches.match(request.url);
  if (cached) return cached;
  const response = await fetch(request.url);
  if (response.ok) {
    // Guardar no cache fora do caminho da resposta: o vídeo não
    // espera a escrita terminar pra começar a tocar.
    const copy = response.clone();
    waitUntil(
      caches.open(CACHE).then((cache) => cache.put(request.url, copy)),
    );
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (!url.pathname.startsWith("/branding/bino/animacoes/")) return;
  event.respondWith(
    (async () => {
      const range = event.request.headers.get("range");
      const full = await fullResponse(event.request, (promise) => event.waitUntil(promise));
      if (!full.ok) return full;
      if (!range) {
        const headers = new Headers(full.headers);
        headers.set("Accept-Ranges", "bytes");
        if (!headers.has("Content-Type")) {
          headers.set("Content-Type", contentTypeFor(url.pathname));
        }
        return new Response(full.body, {
          status: full.status,
          statusText: full.statusText,
          headers,
        });
      }
      const blob = await full.blob();
      const total = blob.size;
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      let start;
      let end;
      if (match && match[1] === "" && match[2] !== "") {
        // Sufixo: últimos N bytes.
        start = Math.max(0, total - Number(match[2]));
        end = total - 1;
      } else if (match && match[1] !== "") {
        start = Number(match[1]);
        end = match[2] === "" ? total - 1 : Math.min(Number(match[2]), total - 1);
      }
      if (
        start === undefined ||
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start > end ||
        start >= total
      ) {
        return new Response(null, {
          status: 416,
          statusText: "Range Not Satisfiable",
          headers: { "Content-Range": "bytes */" + total },
        });
      }
      // Blob.slice é preguiçoso: não copia o arquivo inteiro pra
      // memória a cada Range que o Safari pede.
      const slice = blob.slice(start, end + 1);
      return new Response(slice, {
        status: 206,
        statusText: "Partial Content",
        headers: {
          "Content-Type": contentTypeFor(url.pathname),
          "Content-Range": "bytes " + start + "-" + end + "/" + total,
          "Accept-Ranges": "bytes",
          "Content-Length": String(slice.size),
        },
      });
    })(),
  );
});

/* Service worker do Space Truck — pacote de animações do Bino.
   Baixa os 22 GIFs (WebP animado + pôster) uma vez na instalação e
   serve do cache depois: sem internet, o Bino continua animado.
   Só intercepta a pasta de animações; o resto do app passa direto. */
const CACHE = "bino-animacoes-v1";
const FILES = [
  "/branding/bino/animacoes/bino-01-idle-piscando-close.png",
  "/branding/bino/animacoes/bino-01-idle-piscando-close.webp",
  "/branding/bino/animacoes/bino-02-idle-piscando-close-v2.png",
  "/branding/bino/animacoes/bino-02-idle-piscando-close-v2.webp",
  "/branding/bino/animacoes/bino-03-idle-piscando.png",
  "/branding/bino/animacoes/bino-03-idle-piscando.webp",
  "/branding/bino/animacoes/bino-04-virando-cabeca-lado.png",
  "/branding/bino/animacoes/bino-04-virando-cabeca-lado.webp",
  "/branding/bino/animacoes/bino-05-inclinando-cabeca.png",
  "/branding/bino/animacoes/bino-05-inclinando-cabeca.webp",
  "/branding/bino/animacoes/bino-06-piscando-lento.png",
  "/branding/bino/animacoes/bino-06-piscando-lento.webp",
  "/branding/bino/animacoes/bino-07-piscando.png",
  "/branding/bino/animacoes/bino-07-piscando.webp",
  "/branding/bino/animacoes/bino-08-inclinando-piscando.png",
  "/branding/bino/animacoes/bino-08-inclinando-piscando.webp",
  "/branding/bino/animacoes/bino-09-idle-neutro.png",
  "/branding/bino/animacoes/bino-09-idle-neutro.webp",
  "/branding/bino/animacoes/bino-10-inclinando-cabeca-v2.png",
  "/branding/bino/animacoes/bino-10-inclinando-cabeca-v2.webp",
  "/branding/bino/animacoes/bino-11-apontando-tempora.png",
  "/branding/bino/animacoes/bino-11-apontando-tempora.webp",
  "/branding/bino/animacoes/bino-12-dedo-pra-cima.png",
  "/branding/bino/animacoes/bino-12-dedo-pra-cima.webp",
  "/branding/bino/animacoes/bino-13-pensando-mao-cabeca.png",
  "/branding/bino/animacoes/bino-13-pensando-mao-cabeca.webp",
  "/branding/bino/animacoes/bino-14-joinha-piscando.png",
  "/branding/bino/animacoes/bino-14-joinha-piscando.webp",
  "/branding/bino/animacoes/bino-15-acenando-falando.png",
  "/branding/bino/animacoes/bino-15-acenando-falando.webp",
  "/branding/bino/animacoes/bino-16-comemorando.png",
  "/branding/bino/animacoes/bino-16-comemorando.webp",
  "/branding/bino/animacoes/bino-17-rindo.png",
  "/branding/bino/animacoes/bino-17-rindo.webp",
  "/branding/bino/animacoes/bino-18-surpreso.png",
  "/branding/bino/animacoes/bino-18-surpreso.webp",
  "/branding/bino/animacoes/bino-19-concordando.png",
  "/branding/bino/animacoes/bino-19-concordando.webp",
  "/branding/bino/animacoes/bino-20-negando.png",
  "/branding/bino/animacoes/bino-20-negando.webp",
  "/branding/bino/animacoes/bino-21-digitando.png",
  "/branding/bino/animacoes/bino-21-digitando.webp",
  "/branding/bino/animacoes/bino-22-ouvindo.png",
  "/branding/bino/animacoes/bino-22-ouvindo.webp"
];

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

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (!url.pathname.startsWith("/branding/bino/animacoes/")) return;
  event.respondWith(
    caches.match(event.request).then(
      (cached) =>
        cached ??
        fetch(event.request).then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          return response;
        }),
    ),
  );
});

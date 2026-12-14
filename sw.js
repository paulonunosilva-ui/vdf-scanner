/* Guarda a app no telemóvel para abrir depressa e sem rede.
   Ao publicar uma versão nova, aumente o número em VERSAO. */
const VERSAO = "vdf-scanner-v7";
const FICHEIROS = [
  "./", "index.html", "estilos.css", "config.js", "manifest.webmanifest",
  "js/app.js", "js/api.js", "js/desenhos.js", "js/visao.js", "js/visao-worker.js", "js/camara.js", "js/armazem.js", "js/leitura.js", "js/pdf.js", "vendor/jsQR.js",
  "vendor/jspdf.umd.min.js", "vendor/opencv.js",
  "icones/icone-192.png", "icones/icone-512.png", "icones/apple-touch-icon.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(FICHEIROS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Rede primeiro (para receber atualizações); se falhar, usa a cópia guardada.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(VERSAO).then((c) => c.put(e.request, copia)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

/* Guarda a app no telemóvel para abrir depressa e sem rede.
   Ao publicar uma versão nova, aumente o número em VERSAO. */
const VERSAO = "vdf-scanner-v8";
// As bibliotecas (vendor/) ficam numa cópia à parte, que não se apaga a cada versão nova.
const BIBLIOTECAS = "vdf-scanner-bibliotecas-1";
const FICHEIROS = [
  "./", "index.html", "estilos.css", "config.js", "manifest.webmanifest",
  "js/app.js", "js/api.js", "js/desenhos.js", "js/visao.js", "js/visao-worker.js", "js/camara.js", "js/armazem.js", "js/leitura.js", "js/pdf.js", "vendor/jsQR.js",
  "vendor/jspdf.umd.min.js", "vendor/opencv.js",
  "icones/icone-192.png", "icones/icone-512.png", "icones/apple-touch-icon.png"
];

self.addEventListener("install", (e) => {
  const app = FICHEIROS.filter((f) => !f.startsWith("vendor/"));
  // o OpenCV (~10 MB) não se descarrega aqui: fica guardado da primeira vez que a câmara o usa
  // (assim não se descarrega duas vezes ao mesmo tempo)
  const libs = FICHEIROS.filter((f) => f.startsWith("vendor/") && f !== "vendor/opencv.js");
  e.waitUntil(Promise.all([
    caches.open(VERSAO).then((c) => c.addAll(app)),
    caches.open(BIBLIOTECAS).then((c) => Promise.all(libs.map((f) => c.match(f).then((g) => g || c.add(f).catch(() => {})))))
  ]).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO && k !== BIBLIOTECAS).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Rede primeiro (para receber atualizações); se falhar, usa a cópia guardada.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // Bibliotecas grandes (OpenCV ~10 MB, OCR): nunca mudam, por isso usa a cópia guardada primeiro.
  if (url.pathname.includes("/vendor/")) {
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((g) => g || fetch(e.request).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(BIBLIOTECAS).then((c) => c.put(e.request, copia)); }
      return r;
    })));
    return;
  }
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(VERSAO).then((c) => c.put(e.request, copia)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

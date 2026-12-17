/* Guarda a app no telemóvel para abrir depressa e sem rede.
   Ao publicar uma versão nova, aumente o número em VERSAO.
   A app abre com a cópia guardada; a versão nova chega em segundo plano e fica ativa na abertura seguinte.
   IMPORTANTE: sem mudar VERSAO, os telemóveis continuam com a versão antiga. */
const VERSAO = "vdf-scanner-v32-leitura-reforcada";
// As bibliotecas (vendor/) ficam numa cópia à parte, que não se apaga a cada versão nova.
const BIBLIOTECAS = "vdf-scanner-bibliotecas-1";
const FICHEIROS = [
  "./", "index.html", "estilos.css", "config.js", "manifest.webmanifest",
  "js/app.js", "js/api.js", "js/desenhos.js", "js/visao.js", "js/visao-worker.js", "js/camara.js", "js/armazem.js", "js/leitura.js", "js/pdf.js", "js/qr-worker.js", "vendor/jsQR.js",
  "vendor/jspdf.umd.min.js", "vendor/opencv.js",
  "icones/icone-192.png", "icones/icone-512.png", "icones/apple-touch-icon.png"
];

self.addEventListener("install", (e) => {
  const app = FICHEIROS.filter((f) => !f.startsWith("vendor/"));
  // o OpenCV (~10 MB) não se descarrega aqui: fica guardado da primeira vez que a câmara o usa
  // (assim não se descarrega duas vezes ao mesmo tempo)
  const libs = FICHEIROS.filter((f) => f.startsWith("vendor/") && f !== "vendor/opencv.js");
  e.waitUntil(Promise.all([
    // cache: "reload" — não usar cópias antigas da cache do navegador (o GitHub guarda 10 min)
    caches.open(VERSAO).then((c) => c.addAll(app.map((f) => new Request(f, { cache: "reload" })))),
    caches.open(BIBLIOTECAS).then((c) => Promise.all(libs.map((f) => c.match(f).then((g) => g || c.add(f).catch(() => {})))))
  ]).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO && k !== BIBLIOTECAS).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("message", (e) => {
  // o rodapé da app pergunta a versão que está guardada no telemóvel
  if (e.data && e.data.tipo === "versao" && e.source) e.source.postMessage({ tipo: "versao", versao: VERSAO });
});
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
  // Ficheiros da app: abre logo com a cópia guardada (todas da mesma versão, guardadas juntas no
  // "install"). A versão nova chega quando este sw.js muda: o telemóvel guarda o conjunto novo
  // em segundo plano e usa-o na abertura seguinte. Sem cópia guardada, vai à rede.
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((g) => g || fetch(e.request).catch(() => caches.match("index.html")))
  );
});

/* Leitura do código QR (jsQR) fora do ecrã, para a app não ficar parada enquanto procura. */
/* global jsQR */
importScripts("../vendor/jsQR.js");
const PT = /(^|\*)A:\d{9}/;
self.onmessage = (e) => {
  const { id, largura, altura, dados } = e.data;
  let texto = null;
  try {
    const d = new Uint8ClampedArray(dados);
    const tentar = (y0, y1) => {
      const a = Math.round(altura * y0), b = Math.round(altura * y1);
      const r = jsQR(d.subarray(a * largura * 4, b * largura * 4), largura, b - a, { inversionAttempts: "dontInvert" });
      return r && PT.test(r.data) ? r.data : null;
    };
    // imagem inteira; depois metade de baixo e de cima (QR pequeno em página grande)
    texto = tentar(0, 1) || tentar(0.45, 1) || tentar(0, 0.55);
  } catch (err) { texto = null; }
  postMessage({ id, texto });
};

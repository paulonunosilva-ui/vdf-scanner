/* Leitura do código QR (jsQR) fora do ecrã, para a app não ficar parada enquanto procura. */
/* global jsQR */
importScripts("../vendor/jsQR.js");
const PT = /(^|\*)A:\s*(?:\d[ .]?){8}\d/i;
self.onmessage = (e) => {
  const { id, largura, altura, dados } = e.data;
  let texto = null;
  try {
    const d = new Uint8ClampedArray(dados);
    const procurar = (img, w, h, inverter) => {
      const r = jsQR(img, w, h, { inversionAttempts: inverter ? "attemptBoth" : "dontInvert" });
      return r && PT.test(r.data) ? r.data : null;
    };
    const tentar = (y0, y1, inverter) => {
      const a = Math.round(altura * y0), b = Math.round(altura * y1);
      return procurar(d.subarray(a * largura * 4, b * largura * 4), largura, b - a, inverter);
    };
    // metade do tamanho (média de 2x2): ajuda quando o QR é pequeno numa página grande
    // e torna a procura muito mais leve
    const metade = (y0, y1) => {
      const a = Math.round(altura * y0), b = Math.round(altura * y1);
      const w2 = Math.floor(largura / 2), h2 = Math.floor((b - a) / 2);
      if (w2 < 40 || h2 < 40) return null;
      const o = new Uint8ClampedArray(w2 * h2 * 4);
      for (let y = 0; y < h2; y++) {
        let i = (a + y * 2) * largura * 4, j = y * w2 * 4;
        for (let x = 0; x < w2; x++, i += 8, j += 4) {
          o[j] = (d[i] + d[i + 4] + d[i + largura * 4] + d[i + largura * 4 + 4]) >> 2;
          o[j + 1] = (d[i + 1] + d[i + 5] + d[i + largura * 4 + 1] + d[i + largura * 4 + 5]) >> 2;
          o[j + 2] = (d[i + 2] + d[i + 6] + d[i + largura * 4 + 2] + d[i + largura * 4 + 6]) >> 2;
          o[j + 3] = 255;
        }
      }
      return procurar(o, w2, h2, false);
    };
    // ampliar (interpolação bilinear): QRs muito pequenos (poucos pixels por módulo)
    // ficam legíveis para o jsQR
    const ampliada = (fator) => {
      const w2 = Math.round(largura * fator), h2 = Math.round(altura * fator);
      if (w2 * h2 > 16e6) return null;
      const o = new Uint8ClampedArray(w2 * h2 * 4);
      for (let y = 0; y < h2; y++) {
        const fy = Math.min(altura - 1.001, y / fator), y0 = fy | 0, wy = fy - y0;
        const r0 = y0 * largura * 4, r1 = r0 + largura * 4;
        let j = y * w2 * 4;
        for (let x = 0; x < w2; x++, j += 4) {
          const fx = Math.min(largura - 1.001, x / fator), x0 = fx | 0, wx = fx - x0;
          const a = x0 * 4, b = a + 4;
          const w00 = (1 - wx) * (1 - wy), w10 = wx * (1 - wy), w01 = (1 - wx) * wy, w11 = wx * wy;
          o[j] = (d[r0 + a] * w00 + d[r0 + b] * w10 + d[r1 + a] * w01 + d[r1 + b] * w11) | 0;
          o[j + 1] = (d[r0 + a + 1] * w00 + d[r0 + b + 1] * w10 + d[r1 + a + 1] * w01 + d[r1 + b + 1] * w11) | 0;
          o[j + 2] = (d[r0 + a + 2] * w00 + d[r0 + b + 2] * w10 + d[r1 + a + 2] * w01 + d[r1 + b + 2] * w11) | 0;
          o[j + 3] = 255;
        }
      }
      return procurar(o, w2, h2, false);
    };
    // imagem inteira; metades; metade da resolução; QR invertido; ampliada (QR muito pequeno)
    texto = tentar(0, 1) || tentar(0.45, 1) || tentar(0, 0.55) ||
      metade(0, 1) || metade(0.45, 1) || metade(0, 0.55) ||
      tentar(0, 1, true) ||
      (Math.max(largura, altura) <= 1600 ? ampliada(1.8) : null);
  } catch (err) { texto = null; }
  postMessage({ id, texto });
};

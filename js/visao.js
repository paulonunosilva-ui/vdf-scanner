/* Ligação ao "worker" de visão (OpenCV.js) e utilitários de imagem. */
(function () {
  "use strict";
  const URL_WORKER = document.currentScript.src.replace(/visao\.js(\?.*)?$/, "visao-worker.js");
  let worker = null, seq = 0, prontoP = null;
  const pendentes = new Map();

  function iniciar() {
    if (prontoP) return prontoP;
    prontoP = new Promise((resolve, reject) => {
      worker = new Worker(URL_WORKER);
      worker.onmessage = (e) => {
        const m = e.data;
        if (m.acao === "pronto") return resolve();
        const p = pendentes.get(m.id);
        if (!p) return;
        pendentes.delete(m.id);
        m.ok ? p.resolve(m.r) : p.reject(new Error(m.erro));
      };
      worker.onerror = (e) => reject(e);
    });
    return prontoP;
  }

  function pedir(acao, dados, transferir) {
    return iniciar().then(() => new Promise((resolve, reject) => {
      const id = ++seq;
      pendentes.set(id, { resolve, reject });
      worker.postMessage(Object.assign({ id, acao }, dados), transferir || []);
    }));
  }

  // Desenha uma fonte (vídeo, imagem, canvas) numa tela com o lado maior <= maxLado
  function obterImagem(fonte, maxLado) {
    const w = fonte.videoWidth || fonte.naturalWidth || fonte.width;
    const h = fonte.videoHeight || fonte.naturalHeight || fonte.height;
    const f = Math.min(1, maxLado / Math.max(w, h));
    const cv = document.createElement("canvas");
    cv.width = Math.round(w * f); cv.height = Math.round(h * f);
    const cx = cv.getContext("2d", { willReadFrequently: true });
    cx.drawImage(fonte, 0, 0, cv.width, cv.height);
    return cx.getImageData(0, 0, cv.width, cv.height);
  }

  function copia(img) { return new ImageData(new Uint8ClampedArray(img.data), img.width, img.height); }

  // ImageData -> JPEG abaixo de ~500 KB
  async function paraJpeg(img, maxKB) {
    maxKB = maxKB || 500;
    const cv = document.createElement("canvas");
    cv.width = img.width; cv.height = img.height;
    cv.getContext("2d").putImageData(img, 0, 0);
    const blob = (q, c) => new Promise((r) => (c || cv).toBlob(r, "image/jpeg", q));
    let q = 0.7, b = await blob(q);
    while (b.size > maxKB * 1024 && q > 0.45) { q -= 0.1; b = await blob(q); }
    let c = cv;
    while (b.size > maxKB * 1024 && c.width > 600) {
      const n = document.createElement("canvas");
      n.width = Math.round(c.width * 0.85); n.height = Math.round(c.height * 0.85);
      const nx = n.getContext("2d"); nx.imageSmoothingQuality = "high";
      nx.drawImage(c, 0, 0, n.width, n.height);
      c = n; b = await blob(q, c);
    }
    return { blob: b, largura: c.width, altura: c.height, qualidade: Math.round(q * 100) / 100 };
  }

  window.Visao = {
    iniciar,
    detetar: (imagem, opcoes) => pedir("detetar", { imagem, opcoes }, [imagem.data.buffer]),
    processar: (imagem, cantos, opcoes) => pedir("processar", { imagem: copia(imagem), cantos, opcoes }),
    juntar: (partes) => pedir("juntar", { partes: partes.map(copia) }),
    obterImagem, paraJpeg, copia
  };
})();

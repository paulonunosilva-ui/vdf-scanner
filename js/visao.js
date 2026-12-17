/* Ligação ao "worker" de visão (OpenCV.js) e utilitários de imagem. */
(function () {
  "use strict";
  const URL_WORKER = document.currentScript.src.replace(/visao\.js(\?.*)?$/, "visao-worker.js");
  let worker = null, seq = 0, prontoP = null;
  const pendentes = new Map();

  // Espera no máximo isto pelo OpenCV (descarregar ~10 MB num telemóvel lento) e por cada pedido.
  const ESPERA_INICIO_MS = 90000, ESPERA_PEDIDO_MS = 30000;

  function falhar(motivo) {
    try { if (worker) worker.terminate(); } catch (e) {}
    worker = null; prontoP = null;
    pendentes.forEach((p) => p.reject(new Error(motivo)));
    pendentes.clear();
  }

  function iniciar() {
    if (prontoP) return prontoP;
    const p = new Promise((resolve, reject) => {
      const limite = setTimeout(() => { reject(new Error("demorou")); falhar("demorou"); }, ESPERA_INICIO_MS);
      try { worker = new Worker(URL_WORKER); } catch (e) { clearTimeout(limite); reject(e); return; }
      worker.onmessage = (e) => {
        const m = e.data;
        if (m.acao === "pronto") { clearTimeout(limite); return resolve(); }
        if (m.acao === "falhou") { clearTimeout(limite); reject(new Error(m.erro || "falhou")); return falhar("falhou"); }
        const q = pendentes.get(m.id);
        if (!q) return;
        pendentes.delete(m.id);
        m.ok ? q.resolve(m.r) : q.reject(new Error(m.erro));
      };
      worker.onerror = (e) => { clearTimeout(limite); reject(new Error((e && e.message) || "erro no worker")); falhar("erro"); };
    });
    prontoP = p;
    return p;
  }

  function pedir(acao, dados, transferir) {
    return iniciar().then(() => new Promise((resolve, reject) => {
      const id = ++seq;
      const limite = setTimeout(() => { pendentes.delete(id); reject(new Error("demorou")); }, ESPERA_PEDIDO_MS);
      pendentes.set(id, { resolve: (r) => { clearTimeout(limite); resolve(r); }, reject: (e) => { clearTimeout(limite); reject(e); } });
      worker.postMessage(Object.assign({ id, acao }, dados), transferir || []);
    }));
  }

  // Desenha uma fonte (vídeo, imagem, canvas) numa tela com o lado maior <= maxLado
  // (a tela é reaproveitada de frame para frame)
  let telaTrabalho = null;
  function obterImagem(fonte, maxLado) {
    const w = fonte.videoWidth || fonte.naturalWidth || fonte.width;
    const h = fonte.videoHeight || fonte.naturalHeight || fonte.height;
    const f = Math.min(1, maxLado / Math.max(w, h));
    const lw = Math.round(w * f), lh = Math.round(h * f);
    if (!telaTrabalho) telaTrabalho = document.createElement("canvas");
    if (telaTrabalho.width !== lw || telaTrabalho.height !== lh) { telaTrabalho.width = lw; telaTrabalho.height = lh; }
    const cx = telaTrabalho.getContext("2d", { willReadFrequently: true });
    cx.drawImage(fonte, 0, 0, lw, lh);
    return cx.getImageData(0, 0, lw, lh);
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

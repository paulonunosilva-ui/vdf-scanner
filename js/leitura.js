/* Identificar o fornecedor de uma fatura:
   1) código QR português (BarcodeDetector ou jsQR)
   2) OCR (Tesseract.js) à procura de um NIF válido
   Devolve { origem: "qr"|"ocr"|null, nif, numero, data, total, adquirente, atcud } */
(function () {
  "use strict";

  // ---------- NIF ----------
  function nifValido(n) {
    n = String(n || "");
    if (!/^\d{9}$/.test(n)) return false;
    if (!/^(1|2|3|5|6|7|8|9|45)/.test(n)) return false;
    let s = 0;
    for (let i = 0; i < 8; i++) s += +n[i] * (9 - i);
    const r = s % 11;
    return +n[8] === (r < 2 ? 0 : 11 - r);
  }
  const CONSUMIDOR_FINAL = "999999990";

  // ---------- QR das faturas portuguesas (Portaria 195/2020) ----------
  function lerTextoQR(t) {
    if (!t || !/(^|\*)A:\d{9}/.test(t)) return null;
    const c = {};
    t.split("*").forEach((p) => { const i = p.indexOf(":"); if (i > 0) c[p.slice(0, i)] = p.slice(i + 1); });
    if (!/^\d{9}$/.test(c.A) || c.A === CONSUMIDOR_FINAL) return null;
    const f = c.F || "";
    return {
      origem: "qr",
      nif: c.A,
      adquirente: c.B || null,
      tipoDoc: c.D || null,
      data: /^\d{8}$/.test(f) ? `${f.slice(0, 4)}-${f.slice(4, 6)}-${f.slice(6, 8)}` : null,
      numero: c.G || null,
      atcud: c.H || null,
      total: c.O ? Number(c.O) : null
    };
  }

  async function imagemDe(blob, maxLado) {
    const bmp = await createImageBitmap(blob);
    const f = Math.min(1, (maxLado || 4000) / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    return { canvas: c, dados: x.getImageData(0, 0, c.width, c.height) };
  }

  async function procurarQR(blob) {
    // 2200 px chega e sobra para o QR (fazê-lo a 4000 px só gasta memória e tempo no telemóvel)
    const { canvas, dados } = await imagemDe(blob, 2200);
    // 1) Leitor do próprio telemóvel (Android/Chrome), rápido
    if ("BarcodeDetector" in window) {
      try {
        const bd = new window.BarcodeDetector({ formats: ["qr_code"] });
        for (const r of await bd.detect(canvas)) {
          const q = lerTextoQR(r.rawValue);
          if (q) return q;
        }
      } catch (e) { /* segue para o jsQR */ }
    }
    // 2) jsQR num "worker" (o ecrã não fica parado); se não der, aqui mesmo
    try { const t = await qrNoWorker(dados); return t ? lerTextoQR(t) : null; }
    catch (e) { console.warn("worker QR", e); }
    if (!window.jsQR) { try { await window.carregarScript("vendor/jsQR.js"); } catch (e) { return null; } }
    const tentar = (img) => { const r = window.jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" }); return r && lerTextoQR(r.data); };
    let q = tentar(dados);
    if (q) return q;
    const x = canvas.getContext("2d");
    const h = canvas.height;
    for (const [y0, y1] of [[0.45, 1], [0, 0.55]]) {
      q = tentar(x.getImageData(0, Math.round(h * y0), canvas.width, Math.round(h * (y1 - y0))));
      if (q) return q;
    }
    return null;
  }

  let qrWorker = null, qrSeq = 0;
  const qrPendentes = new Map();
  function qrNoWorker(dados) {
    if (!qrWorker) {
      qrWorker = new Worker(new URL("js/qr-worker.js", document.baseURI).href);
      qrWorker.onmessage = (e) => { const p = qrPendentes.get(e.data.id); if (p) { qrPendentes.delete(e.data.id); p.ok(e.data.texto); } };
      qrWorker.onerror = (e) => { qrPendentes.forEach((p) => p.falha(new Error("worker QR"))); qrPendentes.clear(); try { qrWorker.terminate(); } catch (x) {} qrWorker = null; e.preventDefault && e.preventDefault(); };
    }
    return new Promise((ok, falha) => {
      const id = ++qrSeq;
      qrPendentes.set(id, { ok, falha });
      setTimeout(() => { if (qrPendentes.delete(id)) falha(new Error("demorou")); }, 30000);
      const copia = new Uint8ClampedArray(dados.data);
      qrWorker.postMessage({ id, largura: dados.width, altura: dados.height, dados: copia.buffer }, [copia.buffer]);
    });
  }

  // ---------- OCR ----------
  let ocrP = null;
  function ocr() {
    if (ocrP) return ocrP;
    const base = new URL("vendor/tesseract/", document.baseURI).href;
    ocrP = (async () => {
      if (!window.Tesseract) {
        await new Promise((ok, falha) => {
          const s = document.createElement("script");
          s.src = base + "tesseract.min.js"; s.onload = ok; s.onerror = falha;
          document.head.appendChild(s);
        });
      }
      return window.Tesseract.createWorker("por", 1, {
        workerPath: base + "worker.min.js", corePath: base, langPath: base + "lang", gzip: true,
        cacheMethod: "write", workerBlobURL: false
      });
    })();
    ocrP.catch(() => { ocrP = null; });
    return ocrP;
  }

  function nifsNoTexto(texto, nifFirma) {
    const linhas = texto.split(/\n/);
    const achados = [];
    let cliente = false;
    nifFirma = String(nifFirma).replace(/\D/g, "");
    linhas.forEach((l, i) => {
      if (/\b(cliente|adquirente|comprador|destinatário|consumidor|exmo)\b/i.test(l)) cliente = true;
      if (/\b(emitente|fornecedor|vendedor)\b/i.test(l)) cliente = false;
      if (cliente || i >= 18) return;
      // 9 dígitos, aceitando espaços ou pontos entre eles (ex.: 500 123 458)
      const re = /(?:^|[^\d])((?:\d[ .]?){8}\d)(?!\d)/g;
      let m;
      while ((m = re.exec(l))) {
        const n = m[1].replace(/[ .]/g, "");
        if (!nifValido(n) || n === nifFirma || n === CONSUMIDOR_FINAL) continue;
        const chave = /\bN\s?\.?\s?[IP1l]\s?\.?\s?[FPCÇ1]|contrib|identifica[çc][ãa]o\s*fiscal|emitente|fornecedor|VAT|PT\s*\d/i.test(l);
        if (!chave && (i > 7 || /tel|fax|contacto|móvel/i.test(l))) continue;
        achados.push({ nif: n, linha: i, chave });
      }
    });
    // o emitente costuma estar no topo; dá prioridade às linhas com "NIF"/"Contribuinte"
    achados.sort((a, b) => (b.chave - a.chave) || (a.linha - b.linha));
    return [...new Set(achados.map((a) => a.nif))];
  }

  // Nome do emitente: costuma estar nas primeiras linhas, muitas vezes com "Lda", "S.A.", "Unipessoal"…
  const SOCIEDADE = /\b(L\.?\s?da|Lda|S\.\s?A\.?|SA|Unipessoal|SGPS|ACE|CRL|E\.?\s?I\.?\s?R\.?\s?L|ENI)\b\.?/i;
  const NAO_NOME = /fatura|factura|recibo|original|duplicado|cópia|copia|n\.?\s?i\.?\s?f|n\.?\s?p\.?\s?c|nipc|contribuinte|morada|telef|tel\.|e-?mail|www\.|http|data|página|pagina|cliente|capital social|conservat|matr[ií]cula|^\s*rua\b|^\s*av\.?\b|\d{4}-\d{3}/i;
  // Linhas que são morada (nunca são o nome do emitente)
  const MORADA = /^\s*(rua|av\.?|avenida|urb\.?|urbanização|travessa|largo|praça|praca|estrada|alameda|quinta|bairro|rotunda|calçada|calcada|beco|praceta|caminho|parque|edif[ií]cio)\b|\b\d{4}-\d{3}\b/i;
  function nomeNoTexto(texto, nif) {
    const linhas = String(texto || "").split(/\b(?:cliente|adquirente|comprador|destinatário)\b/i)[0].split(/\n/).map((l) => l.replace(/[|_~=*#]+/g, " ").replace(/\s+/g, " ").trim()).filter((l) => l.length >= 3);
    const limpa = (l) => l.replace(/^[^A-Za-zÀ-ÿ0-9&]+|[^A-Za-zÀ-ÿ0-9.)]+$/g, "").slice(0, 70);
    const letras = (l) => (l.match(/[A-Za-zÀ-ÿ]/g) || []).length;
    // linha do NIF do emitente: o nome dele está no topo, acima dela (o do cliente vem depois)
    const iNif = nif ? linhas.findIndex((l) => l.replace(/[ .]/g, "").includes(nif)) : -1;
    const topo = iNif >= 0 ? linhas.slice(0, iNif) : linhas.slice(0, 15);
    // 1) linha com forma de sociedade (Lda, S.A., …) nas primeiras 15 linhas do topo
    for (const l of topo.slice(0, 15)) if (SOCIEDADE.test(l) && !NAO_NOME.test(l.replace(SOCIEDADE, "")) && letras(l) >= 4) return limpa(l);
    // 2) linha logo acima da que tem o NIF do emitente, saltando moradas
    if (iNif >= 0) {
      for (let j = iNif - 1; j >= 0 && j >= iNif - 5; j--) if (letras(linhas[j]) >= 4 && !NAO_NOME.test(linhas[j]) && !MORADA.test(linhas[j])) return limpa(linhas[j]);
    }
    // 3) primeira linha com texto a sério
    for (const l of linhas.slice(0, 6)) if (letras(l) >= 5 && letras(l) / l.length > 0.6 && !NAO_NOME.test(l) && !MORADA.test(l)) return limpa(l);
    return null;
  }

  // Lê só o topo da primeira página e devolve uma sugestão de nome (ou null)
  async function lerNome(blob, nif) {
    try {
      const w = await ocr();
      const { canvas } = await imagemDe(blob, 2000);
      const topo = document.createElement("canvas");
      topo.width = canvas.width; topo.height = Math.round(canvas.height * 0.35);
      topo.getContext("2d").drawImage(canvas, 0, 0);
      const { data } = await w.recognize(topo);
      return nomeNoTexto(data.text, nif);
    } catch (e) { console.warn("OCR nome", e); return null; }
  }

  async function procurarNifOCR(blob, nifFirma) {
    const w = await ocr();
    const { canvas } = await imagemDe(blob, 2000);
    // só a metade de cima (onde está o emitente) — mais rápido
    const topo = document.createElement("canvas");
    topo.width = canvas.width; topo.height = Math.round(canvas.height * 0.5);
    topo.getContext("2d").drawImage(canvas, 0, 0);
    let { data } = await w.recognize(topo);
    let nifs = nifsNoTexto(data.text, nifFirma);
    if (!nifs.length) {
      ({ data } = await w.recognize(canvas));
      nifs = nifsNoTexto(data.text, nifFirma);
    }
    const t = data.text;
    const m = t.match(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2})\b/);
    const dataDoc = m ? [m[3], m[2].padStart(2,"0"), m[1].padStart(2,"0")].join("-") : null;
    const tipoDoc = /fa[ct]t?ura[\s-]*recibo/i.test(t) ? "FR" : /\brecibo\b/i.test(t) ? "RG" : null;
    return { origem: "ocr", nif: nifs[0] || "", candidatos: nifs, adquirente: null, data: dataDoc,
      tipoDoc, numero: null, total: null, nomeSugerido: nomeNoTexto(t, nifs[0]) };
  }

  // ---------- Fatura inteira ----------
  // QR em qualquer página (muitas vezes está só na última); OCR só na 1.ª página
  async function identificar(paginas, nifFirma) {
    for (let i = paginas.length - 1; i >= 0; i--) {
      try { const q = await procurarQR(paginas[i].blob); if (q && q.nif !== String(nifFirma) && q.nif !== q.adquirente) return Object.assign(q, { paginaQR: i }); }
      catch (e) { console.warn("QR", e); }
    }
    try { return await procurarNifOCR(paginas[0].blob, nifFirma); }
    catch (e) { console.warn("OCR", e); return null; }
  }

  window.Leitura = { identificar, procurarQR, lerTextoQR, nifValido, nifsNoTexto, nomeNoTexto, lerNome, CONSUMIDOR_FINAL };
})();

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
    t = String(t || "").replace(/[\r\n]+/g, "").trim();
    if (!/(^|\*)A:\s*(?:\d[ .]?){8}\d/i.test(t)) return null;
    const c = {};
    t.split("*").forEach((p) => { const i = p.indexOf(":"); if (i > 0) c[p.slice(0, i).trim().toUpperCase()] = p.slice(i + 1).trim(); });
    const a = (c.A || "").replace(/[ .]/g, "");
    if (!/^\d{9}$/.test(a) || a === CONSUMIDOR_FINAL) return null;
    const f = (c.F || "").replace(/[^\d]/g, "");
    const b = (c.B || "").replace(/[ .]/g, "");
    return {
      origem: "qr",
      nif: a,
      adquirente: /^\d{9}$/.test(b) ? b : null,
      tipoDoc: c.D ? c.D.toUpperCase() : null,
      data: f.length === 8 ? `${f.slice(0, 4)}-${f.slice(4, 6)}-${f.slice(6, 8)}` : null,
      numero: c.G || null,
      atcud: c.H || null,
      total: c.O ? Number(String(c.O).replace(",", ".")) : null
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

  // Num talão estreito a foto fica com poucos pixels de largura: aumentar antes do OCR ajuda
  // o Tesseract a ler letras pequenas (NIF, nome). Só amplia imagens pequenas.
  function ampliarParaOCR(canvas, larguraMin) {
    const w = canvas.width, h = canvas.height;
    let f = Math.min(3, Math.max(1, larguraMin / w));
    if (f <= 1.05) return canvas;
    let w2 = Math.round(w * f), h2 = Math.round(h * f);
    const maxLado = 3000;
    if (Math.max(w2, h2) > maxLado) { const k = maxLado / Math.max(w2, h2); w2 = Math.round(w2 * k); h2 = Math.round(h2 * k); }
    const c = document.createElement("canvas");
    c.width = w2; c.height = h2;
    const x = c.getContext("2d");
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
    x.drawImage(canvas, 0, 0, w2, h2);
    return c;
  }

  // O OCR às vezes troca 0↔O, 1↔I/l, 5↔S, 8↔B, 6↔G, 2↔Z. Corrige e confirma com o dígito de controlo.
  function nifTolerante(l) {
    const re = /(?:^|[^0-9A-Za-zÀ-ÿ])((?:[0-9OoIl|][ .\-]?){8}[0-9OoIl|])(?![0-9A-Za-zÀ-ÿ])/g;
    const out = [];
    let m;
    while ((m = re.exec(l))) {
      const bruto = m[1].replace(/[ .\-]/g, "");
      if ((bruto.match(/\d/g) || []).length < 6) continue;   // precisa de ser quase todo algarismos
      const n = bruto.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1");
      if (nifValido(n)) out.push(n);
    }
    return out;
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
      const chave = /\bN\s?\.?\s?[IP1l]\s?\.?\s?[FPCÇ1]|contrib|identifica[çc][ãa]o\s*fiscal|emitente|fornecedor|VAT|PT\s*\d/i.test(l);
      // 9 dígitos, aceitando espaços ou pontos entre eles (ex.: 500 123 458)
      const re = /(?:^|[^\d])((?:\d[ .]?){8}\d)(?!\d)/g;
      let m;
      while ((m = re.exec(l))) {
        const n = m[1].replace(/[ .]/g, "");
        if (!nifValido(n) || n === nifFirma || n === CONSUMIDOR_FINAL) continue;
        if (!chave && (i > 7 || /tel|fax|contacto|móvel/i.test(l))) continue;
        achados.push({ nif: n, linha: i, chave });
      }
      // segunda tentativa: letras parecidas com algarismos (só onde faria sentido haver NIF)
      if (chave || i <= 8) {
        for (const n of nifTolerante(l)) {
          if (n === nifFirma || n === CONSUMIDOR_FINAL) continue;
          achados.push({ nif: n, linha: i, chave: chave || achados.some((a) => a.nif === n) });
        }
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
    const grande = ampliarParaOCR(canvas, 1500);
    // só a metade de cima (onde está o emitente) — mais rápido
    const topo = document.createElement("canvas");
    topo.width = grande.width; topo.height = Math.round(grande.height * 0.5);
    topo.getContext("2d").drawImage(grande, 0, 0);
    let { data } = await w.recognize(topo);
    let nifs = nifsNoTexto(data.text, nifFirma);
    if (!nifs.length) {
      ({ data } = await w.recognize(grande));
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

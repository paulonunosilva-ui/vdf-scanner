/* =====================================================================
   Visão (OpenCV.js) — corre num "worker" para não bloquear o ecrã.
   Mensagens:  {id, acao: "detetar"|"processar"|"juntar", ...}
   ===================================================================== */
/* global cv */
self.Module = {
  locateFile: (f) => "../vendor/" + f,
  onAbort: (w) => postMessage({ acao: "falhou", erro: "OpenCV: " + w })
};
try { importScripts("../vendor/opencv.js"); }
catch (e) { postMessage({ acao: "falhou", erro: "OpenCV não carregou: " + (e && e.message) }); }

let pronto = null;
function esperarOpenCV() {
  if (pronto) return pronto;
  pronto = new Promise((resolve) => {
    const verificar = () => (self.cv && self.cv.Mat ? resolve() : setTimeout(verificar, 30));
    if (self.cv instanceof Promise) self.cv.then((m) => { self.cv = m; resolve(); });
    else if (self.cv && !self.cv.Mat) self.cv.onRuntimeInitialized = () => resolve();
    else verificar();
  });
  return pronto;
}
esperarOpenCV().then(() => postMessage({ acao: "pronto" }));

self.onmessage = async (e) => {
  await esperarOpenCV();
  const m = e.data;
  try {
    let r;
    if (m.acao === "detetar") r = detetar(m.imagem, m.opcoes || {});
    else if (m.acao === "processar") r = processar(m.imagem, m.cantos, m.opcoes || {});
    else if (m.acao === "juntar") r = juntar(m.partes);
    else if (m.acao === "ping") r = { ok: true };
    const transf = [];
    if (r && r.imagem) transf.push(r.imagem.data.buffer);
    postMessage({ id: m.id, ok: true, r }, transf);
  } catch (err) {
    postMessage({ id: m.id, ok: false, erro: String(err && err.message || err) });
  }
};

// ---------------------------------------------------------------------
// Utilitários geométricos
// ---------------------------------------------------------------------
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function ordenarCantos(pts) {
  // devolve [TL, TR, BR, BL]
  const c = pts.reduce((s, p) => ({ x: s.x + p.x / pts.length, y: s.y + p.y / pts.length }), { x: 0, y: 0 });
  const ord = pts.slice().sort((a, b) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x));
  // ord está no sentido dos ponteiros (y para baixo) começando em ângulo mais negativo
  let iTL = 0, melhor = Infinity;
  ord.forEach((p, i) => { const s = p.x + p.y; if (s < melhor) { melhor = s; iTL = i; } });
  return [0, 1, 2, 3].map((k) => ord[(iTL + k) % 4]);
}

function areaPoligono(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const j = (i + 1) % p.length; a += p[i].x * p[j].y - p[j].x * p[i].y; }
  return Math.abs(a) / 2;
}

function angulosOk(q) {
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4];
    const v1 = { x: a.x - b.x, y: a.y - b.y }, v2 = { x: c.x - b.x, y: c.y - b.y };
    const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y) + 1e-9);
    const ang = Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
    if (ang < 50 || ang > 130) return false;
  }
  return true;
}

function matParaPontos(mat) {
  const p = [];
  for (let i = 0; i < mat.rows; i++) p.push({ x: mat.data32S[i * 2], y: mat.data32S[i * 2 + 1] });
  return p;
}

// ---------------------------------------------------------------------
// Deteção do papel
// ---------------------------------------------------------------------
function quadDoContorno(cnt, W, H) {
  const hull = new cv.Mat();
  cv.convexHull(cnt, hull, false, true);
  const peri = cv.arcLength(hull, true);
  let quad = null;
  for (const f of [0.015, 0.02, 0.03, 0.045, 0.06, 0.08]) {
    const ap = new cv.Mat();
    cv.approxPolyDP(hull, ap, f * peri, true);
    if (ap.rows === 4) { quad = matParaPontos(ap); ap.delete(); break; }
    ap.delete();
  }
  if (!quad) {
    // Papel com cantos dobrados ou cortados: retângulo mínimo, encostado ao contorno
    const r = cv.minAreaRect(hull);
    const v = cv.RotatedRect.points(r);
    const hp = matParaPontos(hull);
    quad = v.map((p) => hp.reduce((m, h) => (dist(h, p) < dist(m, p) ? h : m), hp[0]));
  }
  hull.delete();
  quad = ordenarCantos(quad);
  return quad;
}

function candidatos(bin, W, H, lista, origem) {
  const cnts = new cv.MatVector(), hier = new cv.Mat();
  cv.findContours(bin, cnts, hier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
  const total = W * H;
  for (let i = 0; i < cnts.size(); i++) {
    const c = cnts.get(i);
    const a = cv.contourArea(c);
    if (a > total * 0.03 && a < total * 0.985) {
      const q = quadDoContorno(c, W, H);
      const aq = areaPoligono(q);
      if (aq > total * 0.03 && angulosOk(q)) {
        const preenche = Math.min(1, a / aq);
        lista.push({ q, area: aq / total, preenche, origem });
      }
    }
    c.delete();
  }
  cnts.delete(); hier.delete();
}

function detetar(imagem, opcoes) {
  const src = cv.matFromImageData(imagem);
  const W = src.cols, H = src.rows;
  const gray = new cv.Mat(), blur = new cv.Mat();
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
  const brilho = cv.mean(gray)[0];
  cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0);

  const lista = [];
  const k3 = cv.Mat.ones(3, 3, cv.CV_8U);
  const k5 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
  const ctx = { lista, gray, W, H, opcoes, mb: 0.015 * Math.max(W, H) };

  // A) Arestas (Canny) — bom com mesa de cor diferente do papel
  const arestas = (t1, t2) => {
    const ed = new cv.Mat();
    cv.Canny(blur, ed, t1, t2);
    cv.dilate(ed, ed, k3, new cv.Point(-1, -1), 2);
    cv.morphologyEx(ed, ed, cv.MORPH_CLOSE, k5);
    candidatos(ed, W, H, lista, "arestas" + t1);
    // D) Zonas fechadas pelas arestas (papel claro em mesa clara; talão que sai da foto)
    cv.bitwise_not(ed, ed);
    cv.erode(ed, ed, k3);
    candidatos(ed, W, H, lista, "zonas" + t1);
    ed.delete();
  };
  // B) Papel mais claro do que a mesa (Otsu) — bom em mesa escura e para talões
  const claro = () => {
    const th = new cv.Mat();
    cv.threshold(blur, th, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
    cv.morphologyEx(th, th, cv.MORPH_OPEN, k5);
    cv.morphologyEx(th, th, cv.MORPH_CLOSE, k5, new cv.Point(-1, -1), 2);
    candidatos(th, W, H, lista, "claro");
    th.delete();
  };
  // C) Claridade local: papel branco sobre mesa clara (compara com a vizinhança)
  const local = () => {
    const ad = new cv.Mat();
    cv.adaptiveThreshold(blur, ad, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY, (Math.round(Math.min(W, H) / 6) | 1), -4);
    cv.morphologyEx(ad, ad, cv.MORPH_CLOSE, k5, new cv.Point(-1, -1), 3);
    cv.morphologyEx(ad, ad, cv.MORPH_OPEN, k5, new cv.Point(-1, -1), 2);
    candidatos(ad, W, H, lista, "local");
    ad.delete();
  };

  // Etapas por ordem de custo: mal apareça um bom candidato (folha grande, bem
  // preenchida e com contraste) as seguintes não correm. Sem folha à vista,
  // correm todas, como antes.
  let melhor = null;
  for (const etapa of [() => arestas(30, 90), claro, () => arestas(12, 40), local]) {
    etapa();
    const m = escolher(ctx);
    if (m && m.area >= 0.12 && m.preenche >= 0.9 && m.contraste >= 8) { melhor = m; break; }
  }
  if (!melhor) melhor = escolher(ctx);
  src.delete(); gray.delete(); blur.delete(); k3.delete(); k5.delete();
  const depurar = opcoes.depurar ? lista.map((c) => ({ o: c.origem, a: +c.area.toFixed(3), p: +c.preenche.toFixed(2), ct: c.contraste && +c.contraste.toFixed(1), q: c.q.map((v) => [Math.round(v.x), Math.round(v.y)]) })) : undefined;

  if (!melhor) return { cantos: null, brilho, largura: W, altura: H, depurar };
  const m = 0.012 * Math.max(W, H);
  const tocaBorda = melhor.q.some((p) => p.x < m || p.y < m || p.x > W - m || p.y > H - m);
  const lados = ladosQuad(melhor.q);
  return {
    cantos: melhor.q, brilho, largura: W, altura: H, area: melhor.area, tocaBorda,
    proporcao: lados.w / lados.h, origem: melhor.origem, depurar
  };
}

// Escolhe o melhor candidato: grande, bem preenchido, mais claro por dentro do que à volta
function escolher(ctx) {
  const { lista, gray, W, H, opcoes, mb } = ctx;
  let melhor = null;
  for (const c of lista) {
    if (c.preenche < 0.8) continue;
    // lados da foto em que o quadrilátero encosta
    const enc = { e: 0, d: 0, c: 0, b: 0 };
    c.q.forEach((p) => { if (p.x < mb) enc.e = 1; if (p.x > W - mb) enc.d = 1; if (p.y < mb) enc.c = 1; if (p.y > H - mb) enc.b = 1; });
    const nEnc = enc.e + enc.d + enc.c + enc.b;
    // a própria foto inteira não é papel
    if (nEnc >= 3 || c.area > 0.93) continue;
    // fora do modo "talão por partes", o papel tem de caber todo na foto
    if (!opcoes.partes && nEnc >= 2) continue;
    if (opcoes.partes && (enc.e || enc.d)) continue;
    if (c.contraste == null) c.contraste = contrasteInterior(gray, c.q);
    if (c.contraste < 4) continue;
    c.pontos = c.area * Math.pow(c.preenche, 4) * Math.min(1, c.contraste / 12);
    if (!melhor || c.pontos > melhor.pontos) melhor = c;
  }
  return melhor;
}

function contrasteInterior(gray, q) {
  // média dentro do quadrilátero menos a média numa faixa exterior.
  // Só se olha para a zona à volta do quadrilátero (dá o mesmo valor e é muito mais rápido).
  const W = gray.cols, H = gray.rows, m = 16;   // 15 = kernel da dilatação + 1 de folga
  const xs = q.map((p) => p.x), ys = q.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - m), y0 = Math.max(0, Math.floor(Math.min(...ys)) - m);
  const x1 = Math.min(W, Math.ceil(Math.max(...xs)) + m), y1 = Math.min(H, Math.ceil(Math.max(...ys)) + m);
  const w = x1 - x0, h = y1 - y0;
  if (w < 8 || h < 8) return 0;
  const roi = gray.roi(new cv.Rect(x0, y0, w, h));
  const mask = cv.Mat.zeros(h, w, cv.CV_8U);
  const pts = cv.matFromArray(4, 1, cv.CV_32SC2, q.flatMap((p) => [Math.round(p.x) - x0, Math.round(p.y) - y0]));
  const mv = new cv.MatVector(); mv.push_back(pts);
  cv.fillPoly(mask, mv, new cv.Scalar(255));
  const fora = new cv.Mat();
  const k = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(15, 15));
  cv.dilate(mask, fora, k);
  cv.subtract(fora, mask, fora);
  const dentro = cv.mean(roi, mask)[0];
  const exterior = cv.countNonZero(fora) > 50 ? cv.mean(roi, fora)[0] : 0;
  mask.delete(); pts.delete(); mv.delete(); fora.delete(); k.delete(); roi.delete();
  return dentro - exterior;
}

function ladosQuad(q) {
  const [tl, tr, br, bl] = q;
  return { w: (dist(tl, tr) + dist(bl, br)) / 2, h: (dist(tl, bl) + dist(tr, br)) / 2 };
}

// ---------------------------------------------------------------------
// Recortar, endireitar e melhorar (cinzento com bom contraste)
// ---------------------------------------------------------------------
const LARG_FATURA = 1600;
const LARG_TALAO = 1100;

function decidirTipo(escolha, proporcao) {
  // muito estreito e comprido = talão
  if (proporcao < 0.6) return "talao";
  if (proporcao > 0.68) return "fatura";
  return escolha === "talao" ? "talao" : "fatura";
}

function processar(imagem, cantos, opcoes) {
  const src = cv.matFromImageData(imagem);
  const [tl, tr, br, bl] = cantos;
  const larg = Math.max(dist(tl, tr), dist(bl, br));
  const alt = Math.max(dist(tl, bl), dist(tr, br));
  const tipo = opcoes.tipoFixo || decidirTipo(opcoes.escolha, larg / alt);

  let alvoW = opcoes.largura || Math.round(Math.min(larg, tipo === "talao" ? LARG_TALAO : LARG_FATURA));
  let alvoH = Math.round(alt * alvoW / larg);
  const maxPx = 14e6;                         // limite de memória dos telemóveis
  if (alvoW * alvoH > maxPx) { const f = Math.sqrt(maxPx / (alvoW * alvoH)); alvoW = Math.round(alvoW * f); alvoH = Math.round(alvoH * f); }

  // endireitar primeiro em resolução nativa (até 2x o alvo) e só depois reduzir — mantém o QR nítido
  const f1 = Math.min(1, (2 * alvoW) / larg);
  const w1 = Math.max(alvoW, Math.round(larg * f1)), h1 = Math.max(alvoH, Math.round(alt * f1));
  const M = cv.getPerspectiveTransform(
    cv.matFromArray(4, 1, cv.CV_32FC2, cantos.flatMap((p) => [p.x, p.y])),
    cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, w1, 0, w1, h1, 0, h1]));
  const cinza = new cv.Mat();
  cv.cvtColor(src, cinza, cv.COLOR_RGBA2GRAY);
  src.delete();
  const dir = new cv.Mat();
  cv.warpPerspective(cinza, dir, M, new cv.Size(w1, h1), cv.INTER_LINEAR, cv.BORDER_REPLICATE);
  cinza.delete(); M.delete();
  const g = new cv.Mat();
  if (w1 !== alvoW) cv.resize(dir, g, new cv.Size(alvoW, alvoH), 0, 0, cv.INTER_AREA); else dir.copyTo(g);
  dir.delete();

  // medições antes de melhorar
  const brilho = cv.mean(g)[0];
  const nit = medirNitidez(g);

  const out = melhorar(g);
  g.delete();
  const rgba = new cv.Mat();
  cv.cvtColor(out, rgba, cv.COLOR_GRAY2RGBA);
  out.delete();
  const imagemOut = new ImageData(new Uint8ClampedArray(rgba.data), rgba.cols, rgba.rows);
  rgba.delete();
  return { imagem: imagemOut, tipo, brilho, desfoque: nit, largura: alvoW, altura: alvoH };
}

function melhorar(g) {
  // 1) tirar sombras e luz desigual: dividir pela "cor do papel" estimada
  const W = g.cols, H = g.rows;
  const f = 4;
  const peq = new cv.Mat();
  cv.resize(g, peq, new cv.Size(Math.max(8, Math.round(W / f)), Math.max(8, Math.round(H / f))), 0, 0, cv.INTER_AREA);
  const kd = Math.max(3, Math.round(Math.min(W, H) / f / 60) | 1);
  const k = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(kd, kd));
  cv.dilate(peq, peq, k);                       // apaga as letras -> só o papel
  cv.medianBlur(peq, peq, 21);
  const fundo = new cv.Mat();
  cv.resize(peq, fundo, new cv.Size(W, H), 0, 0, cv.INTER_LINEAR);
  peq.delete(); k.delete();
  const norm = new cv.Mat();
  cv.divide(g, fundo, norm, 255);
  fundo.delete();

  // 2) níveis: papel branco, tinta escura, meios-tons mais escuros (gama)
  const d = norm.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i++) hist[d[i]]++;
  const perc = (p) => { let s = 0, alvo = d.length * p; for (let v = 0; v < 256; v++) { s += hist[v]; if (s >= alvo) return v; } return 255; };
  const preto = Math.min(perc(0.005), 120);
  const branco = Math.max(preto + 60, Math.min(235, perc(0.5) - 6));
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    let t = (v - preto) / (branco - preto);
    t = Math.max(0, Math.min(1, t));
    lut[v] = Math.round(255 * Math.pow(t, 1.6));
  }
  for (let i = 0; i < d.length; i++) d[i] = lut[d[i]];
  return norm;
}

// Medida de desfoque (Crété-Roffet et al., 2007): 0 = nítido, 1 = muito desfocado
function medirNitidez(g) {
  const W0 = g.cols, H0 = g.rows;
  const f = Math.min(1, 900 / W0);
  const m = new cv.Mat();
  cv.resize(g, m, new cv.Size(Math.round(W0 * f), Math.round(H0 * f)), 0, 0, cv.INTER_AREA);
  const W = m.cols, H = m.rows;
  const bV = new cv.Mat(), bH = new cv.Mat();
  cv.blur(m, bV, new cv.Size(1, 9));
  cv.blur(m, bH, new cv.Size(9, 1));
  const F = m.data, V = bV.data, Hh = bH.data;
  let sFv = 0, sVv = 0, sFh = 0, sVh = 0;
  for (let y = 1; y < H; y++) {
    for (let x = 1; x < W; x++) {
      const i = y * W + x;
      const dFv = Math.abs(F[i] - F[i - W]), dBv = Math.abs(V[i] - V[i - W]);
      const dFh = Math.abs(F[i] - F[i - 1]), dBh = Math.abs(Hh[i] - Hh[i - 1]);
      if (dFv > 2) { sFv += dFv; sVv += Math.max(0, dFv - dBv); }
      if (dFh > 2) { sFh += dFh; sVh += Math.max(0, dFh - dBh); }
    }
  }
  m.delete(); bV.delete(); bH.delete();
  const bv = sFv ? (sFv - sVv) / sFv : 1, bh = sFh ? (sFh - sVh) / sFh : 1;
  return Math.max(bv, bh);
}

// ---------------------------------------------------------------------
// Juntar as partes de um talão comprido (de cima para baixo)
// ---------------------------------------------------------------------
function juntar(partes) {
  // partes: ImageData já processadas (cinzento em RGBA), mesma largura
  let res = cv.matFromImageData(partes[0]);
  cv.cvtColor(res, res, cv.COLOR_RGBA2GRAY);
  const juncoes = [];
  for (let k = 1; k < partes.length; k++) {
    let cur = cv.matFromImageData(partes[k]);
    cv.cvtColor(cur, cur, cv.COLOR_RGBA2GRAY);
    if (cur.cols !== res.cols) {
      const t = new cv.Mat();
      cv.resize(cur, t, new cv.Size(res.cols, Math.round(cur.rows * res.cols / cur.cols)), 0, 0, cv.INTER_AREA);
      cur.delete(); cur = t;
    }
    // pedaço do topo da parte nova (sem a margem cortada pela foto)
    const inicioT = Math.round(cur.rows * 0.03);
    const altT = Math.max(60, Math.round(cur.rows * 0.12));
    const tmpl = cur.roi(new cv.Rect(0, inicioT, cur.cols, altT));
    // procurar na metade de baixo do resultado
    const y0 = Math.round(res.rows * 0.35);
    const zona = res.roi(new cv.Rect(0, y0, res.cols, res.rows - y0));
    let corte = res.rows, score = 0;
    if (zona.rows > tmpl.rows) {
      const r = new cv.Mat();
      cv.matchTemplate(zona, tmpl, r, cv.TM_CCOEFF_NORMED);
      const mm = cv.minMaxLoc(r);
      score = mm.maxVal;
      if (score > 0.45) corte = y0 + mm.maxLoc.y - inicioT;
      r.delete();
    }
    tmpl.delete(); zona.delete();
    juncoes.push({ score: Math.round(score * 100) / 100, sobreposicao: res.rows - corte });
    const topo = res.roi(new cv.Rect(0, 0, res.cols, corte));
    const mv = new cv.MatVector(); mv.push_back(topo); mv.push_back(cur);
    const novo = new cv.Mat();
    cv.vconcat(mv, novo);
    topo.delete(); mv.delete(); cur.delete(); res.delete();
    res = novo;
  }
  const rgba = new cv.Mat();
  cv.cvtColor(res, rgba, cv.COLOR_GRAY2RGBA);
  res.delete();
  const out = new ImageData(new Uint8ClampedArray(rgba.data), rgba.cols, rgba.rows);
  rgba.delete();
  return { imagem: out, juncoes, largura: out.width, altura: out.height };
}

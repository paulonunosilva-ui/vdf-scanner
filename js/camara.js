/* =====================================================================
   Câmara ao vivo, contorno, foto automática, revisão e recorte.
   Uso: Camara.abrir({ firma, aoTerminar(pagina), aoCancelar() })
   ===================================================================== */
(function () {
  "use strict";

  // ---- Afinações ----
  const LADO_DETECAO = 480;        // tamanho da imagem analisada ao vivo
  const LADO_CAPTURA = 2560;       // tamanho máximo da foto trabalhada (chega para 1600 px de largura final, com o QR nítido)
  const INTERVALO_MS = 75;        // pausa entre análises ao vivo
  const MOVIMENTO_MAX = 0.02;      // quanto os cantos podem mexer (fração da foto)
  const VERDE_APOS_MS = 170;       // parado durante… fica verde
  const AUTO_APOS_MS = 340;       // parado durante… tira a foto
  const FALHA_MS = 350;
  const MUDOU_MIN = 0.06;          // um canto mexeu mais do que isto (fração da imagem): é outra folha
  let ultimoContorno = null;       // contorno da última folha fotografada
  const BRILHO_MIN_VIVO = 45;      // abaixo disto: "Pouca luz"
  const DESFOQUE_MAX = 0.45;       // acima disto a foto está tremida/desfocada
  const BRILHO_MIN_FOTO = 60;      // abaixo disto a foto está escura
  const OCUPA_MIN = 0.5;           // o papel tem de ocupar pelo menos metade da foto
  const MAX_PARTES = 4;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const lerEscolha = () => { try { return localStorage.getItem("vdf_tipo") || null; } catch (e) { return null; } };
  const gravarEscolha = (v) => { try { v ? localStorage.setItem("vdf_tipo", v) : localStorage.removeItem("vdf_tipo"); } catch (e) {} };

  let E = null; // estado da sessão de câmara aberta

  // ------------------------------------------------------------------
  // Abrir / fechar
  // ------------------------------------------------------------------
  function abrir(opcoes, modo) {
    fechar();
    E = {
      op: opcoes,
      escolha: lerEscolha(),
      partes: null,            // array quando está no modo "talão comprido"
      historico: [],
      estavelDesde: null,
      ultimaDet: null,
      ocupado: false,
      ativo: false,
      aCapturar: false,
      rejeicoes: 0,
      captura: null,
      fantasma: null,
      somCtx: null,
      aoVivo: false,
      armado: !ultimoContorno, // depois de uma foto, só volta a tirar sozinho quando a folha mudar
      semPapel: 0,
      contornoAtual: null
    };
    try { E.somCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}

    const el = document.createElement("div");
    el.id = "camara";
    el.className = "camara";
    el.innerHTML = `
      <div class="cam-topo">
        <div class="cam-firma"><strong>${esc(opcoes.firma.nome)}</strong><span>NIF ${esc(String(opcoes.firma.nif).replace(/(\d{3})(\d{3})(\d{3})/, "$1 $2 $3"))}</span></div>
        <button type="button" class="cam-fechar" data-acao="fechar">Fechar</button>
      </div>
      <div class="cam-modo" hidden></div>
      <div class="cam-corpo">
        <video playsinline muted autoplay></video>
        <img class="cam-fantasma" alt="" hidden>
        <canvas class="cam-contorno"></canvas>
        <div class="cam-dicas"><div class="cam-dica">A preparar a câmara…</div><div class="cam-dica2" hidden></div></div>
        <div class="cam-flash"></div>
      </div>
      <button class="cam-nativa" type="button" data-acao="nativa">Usar câmara do telemóvel</button>
      <div class="cam-baixo">
        <div class="cam-tipos" role="group" aria-label="Tipo de documento">
          <button type="button" data-tipo="fatura">Fatura</button>
          <button type="button" data-tipo="talao">Talão</button>
        </div>
        <button type="button" class="cam-disparo" disabled data-acao="disparar" aria-label="Tirar foto"><span></span></button>
        <div class="cam-direita"><button type="button" class="cam-luz" data-acao="luz" hidden>Luz</button></div>
      </div>
      <div class="cam-painel" hidden></div>
      <input type="file" accept="image/*" capture="environment" hidden>`;
    document.body.appendChild(el);
    document.body.classList.add("com-camara");
    E.el = el;
    E.video = el.querySelector("video");
    E.tela = el.querySelector(".cam-contorno");
    E.painel = el.querySelector(".cam-painel");
    E.input = el.querySelector("input[type=file]");

    el.addEventListener("click", aoClicar);
    E.input.addEventListener("change", aoEscolherFicheiro);
    desenharTipos();
    window.addEventListener("resize", ajustarTela);

    Visao.iniciar().catch(() => {});
    if (modo === "nativa" || (!modo && /SamsungBrowser/i.test(navigator.userAgent))) {
      return semCamaraAoVivo(false, true);
    }
    ligarCamara();
  }

  function fechar() {
    if (!E) return;
    E.ativo = false;
    clearTimeout(E.timer);
    if (E.stream) E.stream.getTracks().forEach((t) => t.stop());
    if (E.somCtx && E.somCtx.close) E.somCtx.close().catch(() => {});
    window.removeEventListener("resize", ajustarTela);
    E.el.remove();
    document.body.classList.remove("com-camara");
    E = null;
  }

  function aoClicar(e) {
    const b = e.target.closest("button");
    if (!b || !E) return;
    const tipo = b.dataset.tipo;
    if (tipo) {
      E.escolha = E.escolha === tipo ? null : tipo;   // carregar outra vez desliga
      gravarEscolha(E.escolha);
      desenharTipos();
      return;
    }
    const acao = b.dataset.acao;
    const f = ACOES[acao];
    if (f) f(b);
  }

  const ACOES = {
    nativa: () => { if (!E.aCapturar) { abrir(E.op, "nativa"); E.input.click(); } },
    direta: () => abrir(E.op, "direta"),
    fechar: () => { const c = E.op.aoCancelar; fechar(); c && c(); },
    disparar: () => capturar("mao"),
    luz: alternarLuz,
    repetir: () => { E.captura = null; esquecerFoto(); voltarAoVivo(); },
    ajustar: () => editarCantos(),
    aceitar: () => aceitar(),
    usarMesmo: () => (E.partes ? revisaoParte() : E.captura.encontrou ? mostrarRevisao() : editarCantos(true)),
    partes: () => iniciarPartes(),
    maisParte: () => { E.captura = null; voltarAoVivo(); },
    terminarTalao: () => terminarTalao(),
    repetirParte: () => { E.partes.pop(); atualizarFantasma(); E.captura = null; esquecerFoto(); voltarAoVivo(); },
    galeria: () => { E.input.removeAttribute("capture"); E.input.click(); },
    escolherFicheiro: () => { E.input.setAttribute("capture","environment"); E.input.click(); },
    cantosPronto: () => aplicarCantos(),
    cantosCancelar: () => mostrarRevisao()
  };

  function desenharTipos() {
    E.el.querySelectorAll("[data-tipo]").forEach((b) => {
      const sel = E.escolha === b.dataset.tipo;
      b.classList.toggle("ativo", sel);
      b.setAttribute("aria-pressed", sel);
    });
    E.el.querySelector(".cam-tipos").hidden = !!E.partes;
  }

  // ------------------------------------------------------------------
  // Câmara ao vivo (ou alternativa: câmara normal do telemóvel)
  // ------------------------------------------------------------------
  async function ligarCamara() {
    const sessao = E;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return semCamaraAoVivo();
    let expirou = false, limite;
    const iniciarVideo = async () => {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: {ideal:"environment"}, width:{ideal:2048}, height:{ideal:1536} }
      });
      if (expirou || E !== sessao) return stream.getTracks().forEach(t => t.stop());
      sessao.stream = stream;
      const v = sessao.video, track = sessao.track = stream.getVideoTracks()[0];
      v.muted = true;
      v.playsInline = true;
      v.srcObject = stream;
      await v.play();
      while (!expirou && E === sessao && (v.readyState < 2 || !v.videoWidth || !v.videoHeight)) {
        await new Promise(resolve => setTimeout(resolve, 60));
      }
    };
    try {
      await Promise.race([iniciarVideo(), new Promise((_, rejeitar) => {
        limite = setTimeout(() => rejeitar(new Error("Sem imagem")), 6500);
      })]);
    } catch (e) {
      expirou = true;
      if (E !== sessao) return;
      if (E.stream) E.stream.getTracks().forEach(t => t.stop());
      E.stream = null;
      E.video.srcObject = null;
      return semCamaraAoVivo(e.name === "NotAllowedError");
    } finally { clearTimeout(limite); }
    if (E !== sessao) return;
    try {
      const cap = E.track.getCapabilities ? E.track.getCapabilities() : {};
      if (cap.torch) E.el.querySelector(".cam-luz").hidden = false;
      if (cap.focusMode && cap.focusMode.includes("continuous"))
        E.track.applyConstraints({advanced:[{focusMode:"continuous"}]}).catch(()=>{});
    } catch(e) {}
    E.aoVivo = true;
    E.el.querySelector(".cam-disparo").disabled = false;
    ajustarTela();
    dica("Aponte para a fatura");
    try { await Visao.iniciar(); } catch (e) { if (E === sessao && E.painel.hidden) dica("Tire a foto com a tecla redonda"); return; }
    if (E !== sessao || E.aCapturar || !E.painel.hidden || E.ativo) return;
    E.ativo = true;
    ciclo();
  }

  function semCamaraAoVivo(recusada, nativa) {
    E.el.querySelector(".cam-nativa").hidden = true;
    E.aoVivo = false;
    E.el.classList.add("sem-video");
    mostrarPainel(`
      <div class="cam-msg">
        <h2>${nativa ? "Fotografar documento" : recusada ? "A câmara não foi autorizada" : "Câmara ao vivo indisponível"}</h2>
        <p>${recusada ? "Pode autorizar a câmara nas definições do navegador. Entretanto, use a câmara normal do telemóvel." : "Neste telemóvel vamos usar a câmara normal."}</p>
        <p>Fotografe a fatura de cima, com boa luz, e com a folha inteira na foto.</p>
      </div>
      <div class="cam-botoes">
        <button type="button" class="botao" data-acao="escolherFicheiro">Tirar fotografia</button>
        <button type="button" class="botao secundario" data-acao="galeria">Escolher da galeria</button>
        <button type="button" class="botao secundario" data-acao="direta">Tentar digitalização automática</button>
      </div>`);
  }

  async function aoEscolherFicheiro() {
    const sessao = E;
    const f = E.input.files && E.input.files[0];
    E.input.value = "";
    if (!f) return;
    mostrarPainel(`<div class="cam-msg"><div class="roda"></div><p>A preparar a foto…</p></div>`);
    try {
      let fonte;
      try { fonte = await createImageBitmap(f, { imageOrientation: "from-image" }); }
      catch (e) { fonte = new Image(); fonte.src = URL.createObjectURL(f); await fonte.decode(); }
      const tela = paraTela(fonte, LADO_CAPTURA);
      if (fonte.close) fonte.close();
      else URL.revokeObjectURL(fonte.src);
      if (E !== sessao) return;
      await tratarFoto(tela, null);
    } catch (e) {
      if (E !== sessao) return;
      console.error(e);
      mostrarPainel(`<div class="cam-msg"><h2>Não foi possível abrir a foto</h2></div>
        <div class="cam-botoes"><button type="button" class="botao" data-acao="escolherFicheiro">Tentar outra vez</button></div>`);
    }
  }

  function paraTela(fonte, maxLado) {
    const w = fonte.videoWidth || fonte.naturalWidth || fonte.width;
    const h = fonte.videoHeight || fonte.naturalHeight || fonte.height;
    const f = Math.min(1, maxLado / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.round(w * f); c.height = Math.round(h * f);
    c.getContext("2d").drawImage(fonte, 0, 0, c.width, c.height);
    return c;
  }

  async function alternarLuz(b) {
    if (!E.track) return;
    E.luz = !E.luz;
    try { await E.track.applyConstraints({ advanced: [{ torch: E.luz }] }); b.classList.toggle("ativo", E.luz); }
    catch (e) { E.luz = false; }
  }

  // ------------------------------------------------------------------
  // Análise ao vivo
  // ------------------------------------------------------------------
  async function ciclo() {
    const sessao = E;
    if (!E || !E.ativo) return;
    if (!E.ocupado && !E.aCapturar && E.video.readyState >= 2) {
      E.ocupado = true;
      try {
        const img = Visao.obterImagem(E.video, LADO_DETECAO);
        const det = await Visao.detetar(img, { partes: !!E.partes });
        if (E === sessao && E.ativo && !E.aCapturar) tratarDetecao(det);
      } catch (e) { console.error(e); }
      if (E === sessao) E.ocupado = false;
    }
    if (E === sessao && E.ativo) E.timer = setTimeout(ciclo, INTERVALO_MS);
  }

  function quatro(det) {
    return det && Array.isArray(det.cantos) && det.cantos.length === 4 &&
      det.cantos.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y)) &&
      new Set(det.cantos.map(p => p.x + "," + p.y)).size === 4;
  }

  function tratarDetecao(det) {
    const agora = performance.now();
    E.ultimaDet = quatro(det) && det.largura > 0 && det.altura > 0 ? det : null;
    const q = E.ultimaDet && det.cantos.map((p) => ({ x: p.x / det.largura, y: p.y / det.altura }));
    E.historico = E.historico.filter((h) => agora - h.t < 1500);

    const talao = E.partes || E.escolha === "talao" || (det.proporcao && det.proporcao < 0.6);
    dica2(talao ? "Para melhor resultado, ponha o talão em cima de uma superfície escura." : "");

    if (det.brilho < BRILHO_MIN_VIVO) {
      E.historico = []; E.estavelDesde = null;
      desenharContorno(q, "amarelo");
      return dica(E.track && !E.el.querySelector(".cam-luz").hidden ? "Pouca luz — carregue em Luz" : "Pouca luz");
    }
    if (!q) {
      E.contornoAtual = null;
      if (E.semPapel === 0) E.falhaDesde = agora;
      E.semPapel++;
      if (agora - E.falhaDesde >= 900 && E.semPapel >= 4) E.armado = true;
      desenharContorno(null);
      return dica(E.partes ? `Aponte para o talão (parte ${E.partes.length + 1})` : "Aponte para a fatura");
    }
    const anterior = E.historico[E.historico.length - 1];
    if (anterior && (agora - anterior.t > 700 || (E.semPapel && (agora - anterior.t > FALHA_MS || distanciaNorm(q, anterior.q) > MOVIMENTO_MAX)))) {
      E.historico = []; E.estavelDesde = null;
    }
    E.historico.push({ t: agora, q });
    E.semPapel = 0;

    // tamanho do papel na foto
    const lados = medir(q);
    const ocupa = Math.max(lados.w, lados.h);
    let movimento = 0;
    for (const h of E.historico) {
      if (agora - h.t > 420) continue;
      for (let i = 0; i < 4; i++) movimento = Math.max(movimento, Math.hypot(h.q[i].x - q[i].x, h.q[i].y - q[i].y));
    }

    let aviso = null;
    if (!E.partes && ocupa < OCUPA_MIN) aviso = "Aproxime-se";
    else if (!E.partes && det.tocaBorda) aviso = "Afaste-se";
    else if (movimento > MOVIMENTO_MAX || E.historico.length < 3) aviso = "Segure firme";

    if (aviso) {
      E.estavelDesde = null;
      desenharContorno(q, "amarelo");
      return dica(aviso);
    }
    // Ainda é a folha que acabou de fotografar, no mesmo sítio? Não tira outra foto sozinho.
    // Volta a tirar quando a folha sai da imagem ou é mexida (ao trocar de folha ou virar a página).
    if (!E.armado && (!ultimoContorno || distanciaNorm(q, ultimoContorno) > MUDOU_MIN)) E.armado = true;
    if (!E.armado) {
      E.estavelDesde = null;
      desenharContorno(q, "amarelo");
      return dica(E.partes ? "Puxe o talão para a parte seguinte" : "Esta já está. Ponha a seguinte ou carregue no botão redondo");
    }
    E.contornoAtual = q;
    if (E.estavelDesde == null) E.estavelDesde = Math.max(agora - 140, E.historico[E.historico.length - 3].t);
    const parado = agora - E.estavelDesde;
    desenharContorno(q, parado >= VERDE_APOS_MS ? "verde" : "amarelo");
    dica(parado >= VERDE_APOS_MS ? "Não mexa…" : "Segure firme");
    if (parado >= AUTO_APOS_MS) capturar("auto");
  }

  function distanciaNorm(a, b) {
    let m = 0;
    for (let i = 0; i < 4; i++) m = Math.max(m, Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y));
    return m;
  }

  function medir(q) {
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    return { w: Math.max(d(q[0], q[1]), d(q[3], q[2])), h: Math.max(d(q[0], q[3]), d(q[1], q[2])) };
  }

  function dica(t) {
    const d = E.el.querySelector(".cam-dica");
    if (d.textContent !== t) d.textContent = t;
    d.hidden = !t;
  }
  function dica2(t) {
    const d = E.el.querySelector(".cam-dica2");
    if (d.textContent !== t) d.textContent = t;
    d.hidden = !t;
  }

  // posição do vídeo dentro da caixa (object-fit: contain)
  function areaVideo() {
    const caixa = E.el.querySelector(".cam-corpo").getBoundingClientRect();
    const vw = E.video.videoWidth || 3, vh = E.video.videoHeight || 4;
    const s = Math.min(caixa.width / vw, caixa.height / vh);
    const w = vw * s, h = vh * s;
    return { x: (caixa.width - w) / 2, y: (caixa.height - h) / 2, w, h, cw: caixa.width, ch: caixa.height };
  }

  function ajustarTela() {
    if (!E) return;
    const a = areaVideo();
    const dpr = window.devicePixelRatio || 1;
    E.tela.width = Math.round(a.cw * dpr); E.tela.height = Math.round(a.ch * dpr);
    E.tela.style.width = a.cw + "px"; E.tela.style.height = a.ch + "px";
    const f = E.el.querySelector(".cam-fantasma");
    Object.assign(f.style, { left: a.x + "px", top: a.y + "px", width: a.w + "px", height: a.h * 0.25 + "px" });
  }

  function desenharContorno(q, cor) {
    const c = E.tela.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, E.tela.width, E.tela.height);
    E.el.dataset.contorno = q ? cor : "nenhum";
    if (!q) return;
    const a = areaVideo();
    const p = q.map((v) => ({ x: a.x + v.x * a.w, y: a.y + v.y * a.h }));
    const rgb = cor === "verde" ? "46,224,107" : "255,212,0";
    c.beginPath();
    p.forEach((v, i) => (i ? c.lineTo(v.x, v.y) : c.moveTo(v.x, v.y)));
    c.closePath();
    c.fillStyle = `rgba(${rgb},0.16)`; c.fill();
    c.lineWidth = 4; c.strokeStyle = `rgb(${rgb})`; c.lineJoin = "round"; c.stroke();
    // cantos marcados
    p.forEach((v, i) => {
      const ant = p[(i + 3) % 4], seg = p[(i + 1) % 4];
      c.lineWidth = 8; c.lineCap = "round";
      c.beginPath();
      const l = 26;
      const u1 = unit(v, ant), u2 = unit(v, seg);
      c.moveTo(v.x + u1.x * l, v.y + u1.y * l); c.lineTo(v.x, v.y); c.lineTo(v.x + u2.x * l, v.y + u2.y * l);
      c.stroke();
    });
  }
  const unit = (a, b) => { const d = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (b.x - a.x) / d, y: (b.y - a.y) / d }; };

  // ------------------------------------------------------------------
  // Captura
  // ------------------------------------------------------------------
  function sinal() {
    try { navigator.vibrate && navigator.vibrate(80); } catch (e) {}
    try {
      const ctx = E.somCtx;
      if (!ctx) return;
      if (ctx.state === "suspended") ctx.resume();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 1050; g.gain.value = 0.18;
      o.connect(g); g.connect(ctx.destination);
      o.start(); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15); o.stop(ctx.currentTime + 0.16);
    } catch (e) {}
  }

  async function capturar(origem) {
    if (!E || E.aCapturar || !E.painel.hidden || (origem === "auto" && !quatro(E.ultimaDet))) return;
    const sessao = E;
    if (!E.aoVivo) { semCamaraAoVivo(false, true); return ACOES.escolherFicheiro(); }
    if (E.video.readyState < 2) return;
    E.aCapturar = true;
    E.ativo = false;
    clearTimeout(E.timer);
    E.ultimaOrigem = origem;
    E.contornoAnterior = ultimoContorno;
    ultimoContorno = E.contornoAtual || null;
    sinal();
    const flash = E.el.querySelector(".cam-flash");
    flash.classList.remove("ativo"); void flash.offsetWidth; flash.classList.add("ativo");

    const det = E.ultimaDet;
    const doVideo = paraTela(E.video, LADO_CAPTURA);
    // vídeo fraco (muitos Android dão só 1920×1080): tira uma foto a sério, com a resolução da câmara,
    // para o código QR ficar legível. Se demorar ou falhar, fica a imagem do vídeo.
    const alta = await Promise.race([fotoAltaResolucao(), new Promise(resolve => setTimeout(()=>resolve(null), 1200))]);
    if (E !== sessao) return;
    const tela = alta || doVideo;
    // contorno ao vivo, para usar se a nova análise falhar (só se a imagem tiver a mesma forma do vídeo)
    const mesmaForma = Math.abs(tela.width / tela.height - doVideo.width / doVideo.height) < 0.02;
    const vivo = det && det.cantos && E.historico.length && mesmaForma
      ? det.cantos.map((p) => ({ x: p.x / det.largura * tela.width, y: p.y / det.altura * tela.height })) : null;
    E.fonteFoto = alta ? "foto" : "vídeo";
    await tratarFoto(tela, vivo);
    if (E === sessao) E.aCapturar = false;
  }

  let fotoAltaFalhou = false;  // se falhar uma vez, não volta a tentar enquanto a app estiver aberta
  const LADO_FOTO = 3264;      // foto tirada com takePhoto: um pouco maior, para o QR ficar nítido
  async function fotoAltaResolucao() {
    const v = E.video;
    if (Math.min(v.videoWidth, v.videoHeight) >= 1500) return null;   // o vídeo já chega
    if (!("ImageCapture" in window) || !E.track || fotoAltaFalhou) return null;
    try {
      const ic = E.imageCapture || (E.imageCapture = new window.ImageCapture(E.track));
      const op = {};
      if (!E.luz) {
        try { const c = await ic.getPhotoCapabilities(); if (c.fillLightMode && c.fillLightMode.includes("off")) op.fillLightMode = "off"; } catch (e) {}
      }
      dica("A tirar a foto…");
      const blob = await Promise.race([ic.takePhoto(op), new Promise((_, falha) => setTimeout(() => falha(new Error("demorou")), 3500))]);
      if (!E) return null;
      let bmp;
      try { bmp = await createImageBitmap(blob, { imageOrientation: "from-image" }); }
      catch (e) { bmp = await createImageBitmap(blob); }
      // a foto tem de estar virada como o vídeo (ao alto ou deitada); se não, não se arrisca
      if ((bmp.width > bmp.height) !== (v.videoWidth > v.videoHeight)) { fotoAltaFalhou = true; return null; }
      if (Math.max(bmp.width, bmp.height) <= Math.max(v.videoWidth, v.videoHeight)) { fotoAltaFalhou = true; return null; }
      const tela = paraTela(bmp, LADO_FOTO);
      if (bmp.close) bmp.close();
      return tela;
    } catch (e) {
      console.warn("takePhoto", e);
      fotoAltaFalhou = true;        // não volta a tentar nesta câmara (fica a imagem do vídeo)
      return null;
    }
  }

  async function tratarFoto(tela, vivo) {
    E.ativo = false;
    clearTimeout(E.timer);
    // mostra já a foto tirada, enquanto o recorte (OpenCV) carrega e trabalha
    mostrarPainel(`<div class="cam-espera"><div class="cam-espera-foto"></div><div class="cam-msg"><div class="roda"></div><p>A recortar…</p></div></div>`);
    try {
      const f = Math.min(1, 900 / Math.max(tela.width, tela.height));
      const v = document.createElement("canvas");
      v.width = Math.round(tela.width * f); v.height = Math.round(tela.height * f);
      v.getContext("2d").drawImage(tela, 0, 0, v.width, v.height);
      const sitio = E.painel.querySelector(".cam-espera-foto");
      if (sitio) sitio.appendChild(v);
    } catch (e) {}
    const sessao = E;
    let det, med;
    try {
      await Promise.race([Visao.iniciar(), new Promise((_,fail)=>setTimeout(()=>fail(new Error("demorou")),6000))]);
      if (E !== sessao) return;
      med = Visao.obterImagem(tela, 1280);
      det = await Visao.detetar(med, { partes: !!E.partes });
    } catch (e) { if (E === sessao) semVisao(tela); return; }
    if (E !== sessao) return;

    const original = tela.getContext("2d").getImageData(0, 0, tela.width, tela.height);
    const f = tela.width / med.width;
    let cantos = quatro(det) ? det.cantos.map((p) => ({ x: p.x * f, y: p.y * f })) : null;
    if (vivo && (!cantos || distanciaQuads(cantos, vivo) > 0.06 * Math.max(tela.width, tela.height))) cantos = vivo;
    const encontrou = !!cantos;
    if (!cantos) {
      const mx = tela.width * 0.06, my = tela.height * 0.06;
      cantos = [{ x: mx, y: my }, { x: tela.width - mx, y: my }, { x: tela.width - mx, y: tela.height - my }, { x: mx, y: tela.height - my }];
    }

    E.captura = { tela, original, cantos, encontrou, vivoOk: !!vivo };
    window.__ultimaCaptura = { cantos, largura: tela.width, altura: tela.height, encontrou };
    if (E.partes) E.captura.fantasma = faixaDeBaixo(tela);
    await processarCaptura(true);
  }

  // O OpenCV não arrancou (telemóvel lento, sem memória…): fica a foto inteira, sem recorte,
  // para a pessoa poder continuar.
  function semVisao(tela) {
    if (!E) return;
    const f = Math.min(1, 2200 / Math.max(tela.width, tela.height));
    const c = document.createElement("canvas");
    c.width = Math.round(tela.width * f); c.height = Math.round(tela.height * f);
    const cx = c.getContext("2d");
    cx.drawImage(tela, 0, 0, c.width, c.height);
    const imagem = cx.getImageData(0, 0, c.width, c.height);
    const cantos = [{ x: 0, y: 0 }, { x: tela.width, y: 0 }, { x: tela.width, y: tela.height }, { x: 0, y: tela.height }];
    E.captura = { tela, original: null, cantos, encontrou: false, semVisao: true,
      resultado: { imagem, tipo: c.height / c.width > 2.2 ? "talao" : "fatura", brilho: 128, desfoque: 0, largura: c.width, altura: c.height } };
    window.__ultimoResultado = { semVisao: true };
    mostrarRevisao();
  }

  function distanciaQuads(a, b) {
    return Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));
  }

  function faixaDeBaixo(tela) {
    const c = document.createElement("canvas");
    const w = Math.min(720, tela.width), f = w / tela.width;
    c.width = w; c.height = Math.round(tela.height * 0.25 * f);
    c.getContext("2d").drawImage(tela, 0, tela.height * 0.75, tela.width, tela.height * 0.25, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.6);
  }

  async function processarCaptura(verificar) {
    const cap = E.captura;
    const op = { escolha: E.escolha };
    if (E.partes) { op.tipoFixo = "talao"; if (E.partes.length) op.largura = E.partes[0].imagem.width; }
    try { cap.resultado = await Visao.processar(cap.original, cap.cantos, op); }
    catch (e) { if (E && E.captura === cap) semVisao(cap.tela); return; }
    if (!E || E.captura !== cap) return;
    window.__ultimoResultado = { tipo: cap.resultado.tipo, desfoque: cap.resultado.desfoque, brilho: cap.resultado.brilho, encontrou: cap.encontrou };

    if (verificar) {
      const r = cap.resultado;
      let motivo = null;
      if (r.brilho < BRILHO_MIN_FOTO) motivo = "escura";
      else if (r.desfoque > DESFOQUE_MAX) motivo = "tremida";
      if (motivo) return rejeitar(motivo);
    }
    E.rejeicoes = 0;
    if (!cap.encontrou) return editarCantos(true);
    if (E.partes) return revisaoParte();
    mostrarRevisao();
  }

  function rejeitar(motivo) {
    E.rejeicoes++;
    window.__ultimaRejeicao = motivo;
    const textos = {
      tremida: ["A foto ficou tremida", "Segure o telemóvel firme, com as duas mãos, e tente outra vez."],
      escura: ["A foto ficou escura", "Procure um sítio com mais luz e tente outra vez."]
    };
    mostrarPainel(`
      <div class="cam-msg rejeitada">
        <div class="cam-icone-aviso">!</div>
        <h2>${textos[motivo][0]}</h2>
        <p>${textos[motivo][1]}</p>
      </div>
      <div class="cam-botoes">
        <button type="button" class="botao" data-acao="repetir">Tirar outra foto</button>
        ${E.rejeicoes >= 2 ? `<button type="button" class="botao secundario" data-acao="usarMesmo">Usar esta foto mesmo assim</button>` : ""}
      </div>`, "rejeitada");
  }

  // ------------------------------------------------------------------
  // Revisão
  // ------------------------------------------------------------------
  function imagemParaURL(img) {
    const c = document.createElement("canvas");
    c.width = img.width; c.height = img.height;
    c.getContext("2d").putImageData(img, 0, 0);
    return c.toDataURL("image/jpeg", 0.8);
  }

  function mostrarRevisao() {
    const r = E.captura.resultado;
    const talao = r.tipo === "talao";
    // talão muito comprido e estreito na foto: as letras ficam pequenas
    const larguraNaFoto = Math.min(
      Math.hypot(E.captura.cantos[1].x - E.captura.cantos[0].x, E.captura.cantos[1].y - E.captura.cantos[0].y),
      Math.hypot(E.captura.cantos[2].x - E.captura.cantos[3].x, E.captura.cantos[2].y - E.captura.cantos[3].y));
    const pequeno = talao && r.altura / r.largura > 3.2 && larguraNaFoto < 650;
    mostrarPainel(`
      <h2 class="cam-titulo">Ficou bem?</h2>
      ${pequeno ? `<p class="cam-aviso-partes">O talão ficou pequeno para ler bem. Fotografe-o por partes, de cima para baixo.</p>` : ""}
      <div class="cam-resultado ${talao ? "talao" : ""}"><img alt="Fatura digitalizada"></div>
      <div class="cam-botoes">
        ${pequeno ? `<button type="button" class="botao" data-acao="partes">Fotografar por partes</button>` : ""}
        <button type="button" class="botao ${pequeno ? "secundario" : ""}" data-acao="aceitar">Está bem</button>
        <div class="cam-botoes-lado">
          ${E.captura.semVisao ? "" : `<button type="button" class="botao secundario" data-acao="ajustar">Ajustar cantos</button>`}
          <button type="button" class="botao secundario" data-acao="repetir">Repetir foto</button>
        </div>
        ${talao && !pequeno ? `<button type="button" class="ligacao" data-acao="partes">Talão comprido? Fotografar por partes</button>` : ""}
      </div>`, "revisao");
    const cap = E.captura;
    jpegDaCaptura().then((j) => {
      const img = E && E.captura === cap && E.painel.querySelector(".cam-resultado img");
      if (!img) return;
      const url = URL.createObjectURL(j.blob);
      img.onload = () => URL.revokeObjectURL(url);
      img.src = url;
    }).catch((e) => console.warn(e));
  }

  // O JPEG final é feito logo ao mostrar "Ficou bem?": serve para a pré-visualização
  // e fica pronto para quando a pessoa carregar em "Está bem".
  function jpegDaCaptura() {
    const cap = E.captura, r = cap.resultado;
    if (cap.jpgDe !== r) { cap.jpgDe = r; cap.jpgP = Visao.paraJpeg(r.imagem, 500); }
    return cap.jpgP;
  }

  async function aceitar() {
    mostrarPainel(`<div class="cam-msg"><div class="roda"></div><p>A guardar…</p></div>`);
    const r = E.captura.resultado;
    const jpg = await jpegDaCaptura();
    terminar({ blob: jpg.blob, largura: jpg.largura, altura: jpg.altura, tipo: r.tipo, partes: 1 });
  }

  function terminar(pagina) {
    pagina.kb = Math.round(pagina.blob.size / 1024);
    // de onde veio a foto (para diagnóstico): vídeo da câmara ao vivo ou ficheiro, e o tamanho
    const t = E.captura && E.captura.tela;
    pagina.fonte = (E.aoVivo ? (E.fonteFoto || "vídeo") + " " + E.video.videoWidth + "×" + E.video.videoHeight + " → " : "ficheiro ") + (t ? t.width + "×" + t.height : "?");
    const fn = E.op.aoTerminar;
    fechar();
    fn && fn(pagina);
  }

  // ------------------------------------------------------------------
  // Talão comprido (2, 3 ou 4 fotos, de cima para baixo)
  // ------------------------------------------------------------------
  function iniciarPartes() {
    E.partes = [];
    E.captura = null;
    desenharTipos();
    atualizarFantasma();
    voltarAoVivo();
  }

  function atualizarFantasma() {
    const f = E.el.querySelector(".cam-fantasma");
    const modo = E.el.querySelector(".cam-modo");
    if (!E.partes) { f.hidden = true; modo.hidden = true; return; }
    const n = E.partes.length;
    modo.hidden = false;
    modo.textContent = n === 0
      ? "Talão comprido — parte 1: comece pelo cimo do talão"
      : `Talão comprido — parte ${n + 1}: encaixe o fim da parte anterior no topo`;
    const ult = E.partes[n - 1];
    f.hidden = !ult;
    if (ult) f.src = ult.fantasma;
  }

  async function revisaoParte() {
    const cap = E.captura;
    E.partes.push({ imagem: cap.resultado.imagem, fantasma: cap.fantasma });
    let img = cap.resultado.imagem, info = null;
    if (E.partes.length > 1) {
      mostrarPainel(`<div class="cam-msg"><div class="roda"></div><p>A juntar as partes…</p></div>`);
      const j = await Visao.juntar(E.partes.map((p) => p.imagem));
      img = j.imagem; info = j.juncoes;
      window.__ultimaJuncao = j.juncoes;
    }
    E.juntado = img;
    const n = E.partes.length;
    const falhou = info && info.some((j) => j.score < 0.45);
    mostrarPainel(`
      <h2 class="cam-titulo">Talão comprido — ${n} ${n === 1 ? "parte" : "partes"}</h2>
      ${falhou ? `<p class="cam-aviso-partes">Não consegui encaixar bem as partes. Repita a última, deixando um bocado repetido no topo.</p>` : ""}
      <div class="cam-resultado talao"><img alt="Talão" src="${imagemParaURL(img)}"></div>
      <div class="cam-botoes">
        ${n < MAX_PARTES ? `<button type="button" class="botao ${n >= 2 ? "secundario" : ""}" data-acao="maisParte">Fotografar a parte seguinte</button>` : ""}
        ${n >= 2 ? `<button type="button" class="botao" data-acao="terminarTalao">Terminar talão</button>` : ""}
        <button type="button" class="botao secundario" data-acao="repetirParte">Repetir esta parte</button>
      </div>`, "revisao");
    atualizarFantasma();
  }

  async function terminarTalao() {
    mostrarPainel(`<div class="cam-msg"><div class="roda"></div><p>A guardar…</p></div>`);
    const jpg = await Visao.paraJpeg(E.juntado, 800);
    terminar({ blob: jpg.blob, largura: jpg.largura, altura: jpg.altura, tipo: "talao", partes: E.partes.length });
  }

  // ------------------------------------------------------------------
  // Ajustar os 4 cantos com o dedo
  // ------------------------------------------------------------------
  function editarCantos(naoEncontrou) {
    const cap = E.captura;
    mostrarPainel(`
      <h2 class="cam-titulo">${naoEncontrou ? "Não encontrei a folha. Arraste os cantos" : "Arraste os cantos"}</h2>
      <div class="cam-editor"><canvas></canvas><canvas class="cam-lupa" width="240" height="240" hidden></canvas></div>
      <div class="cam-botoes">
        <button type="button" class="botao" data-acao="cantosPronto">Pronto</button>
        <button type="button" class="botao secundario" data-acao="${naoEncontrou ? "repetir" : "cantosCancelar"}">${naoEncontrou ? "Repetir foto" : "Cancelar"}</button>
      </div>`, "cantos");

    const caixa = E.painel.querySelector(".cam-editor");
    const tela = caixa.querySelector("canvas");
    const lupa = caixa.querySelector(".cam-lupa");
    const maxW = caixa.clientWidth, maxH = Math.max(260, window.innerHeight * 0.62);
    const s = Math.min(maxW / cap.tela.width, maxH / cap.tela.height);
    const w = Math.round(cap.tela.width * s), h = Math.round(cap.tela.height * s);
    const dpr = window.devicePixelRatio || 1;
    tela.width = w * dpr; tela.height = h * dpr;
    tela.style.width = w + "px"; tela.style.height = h + "px";
    const ctx = tela.getContext("2d");
    E.cantosEdit = cap.cantos.map((p) => ({ x: p.x, y: p.y }));

    function desenhar() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.drawImage(cap.tela, 0, 0, w, h);
      const p = E.cantosEdit.map((v) => ({ x: v.x * s, y: v.y * s }));
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.beginPath(); ctx.rect(0, 0, w, h);
      p.slice().reverse().forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
      ctx.closePath(); ctx.fill("evenodd");
      ctx.beginPath(); p.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y))); ctx.closePath();
      ctx.lineWidth = 3; ctx.strokeStyle = "#2EE06B"; ctx.stroke();
      p.forEach((v) => {
        ctx.beginPath(); ctx.arc(v.x, v.y, 16, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,255,255,0.35)"; ctx.fill();
        ctx.lineWidth = 4; ctx.strokeStyle = "#2EE06B"; ctx.stroke();
      });
    }
    function desenharLupa(px, py) {
      const lx = lupa.getContext("2d");
      const z = 2.5 / s;               // zoom em relação à foto original
      const r = 120;
      lx.save(); lx.clearRect(0, 0, 240, 240);
      lx.beginPath(); lx.arc(r, r, r - 2, 0, Math.PI * 2); lx.clip();
      const tam = 240 / (2.5);         // pixels do ecrã mostrados
      lx.drawImage(cap.tela, px / s - tam / 2 / s, py / s - tam / 2 / s, tam / s, tam / s, 0, 0, 240, 240);
      lx.restore();
      lx.strokeStyle = "#2EE06B"; lx.lineWidth = 3;
      lx.beginPath(); lx.moveTo(r - 18, r); lx.lineTo(r + 18, r); lx.moveTo(r, r - 18); lx.lineTo(r, r + 18); lx.stroke();
      lx.beginPath(); lx.arc(r, r, r - 2, 0, Math.PI * 2); lx.lineWidth = 4; lx.strokeStyle = "#fff"; lx.stroke();
      // a lupa fica no lado oposto ao dedo
      lupa.style.left = px < w / 2 ? "auto" : "8px";
      lupa.style.right = px < w / 2 ? "8px" : "auto";
      void z;
    }
    desenhar();

    let ativo = -1;
    const pos = (e) => { const r = tela.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    tela.addEventListener("pointerdown", (e) => {
      const p = pos(e);
      let melhor = -1, dmin = 48;
      E.cantosEdit.forEach((v, i) => { const d = Math.hypot(v.x * s - p.x, v.y * s - p.y); if (d < dmin) { dmin = d; melhor = i; } });
      if (melhor < 0) return;
      ativo = melhor;
      tela.setPointerCapture(e.pointerId);
      lupa.hidden = false; desenharLupa(p.x, p.y);
      e.preventDefault();
    });
    tela.addEventListener("pointermove", (e) => {
      if (ativo < 0) return;
      const p = pos(e);
      const x = Math.max(0, Math.min(w, p.x)), y = Math.max(0, Math.min(h, p.y));
      E.cantosEdit[ativo] = { x: x / s, y: y / s };
      desenhar(); desenharLupa(x, y);
      e.preventDefault();
    });
    const soltar = () => { ativo = -1; lupa.hidden = true; };
    tela.addEventListener("pointerup", soltar);
    tela.addEventListener("pointercancel", soltar);
  }

  async function aplicarCantos() {
    E.captura.cantos = ordenar(E.cantosEdit);
    window.__ultimaCaptura = Object.assign({}, window.__ultimaCaptura, { cantos: E.captura.cantos, ajustado: true });
    E.captura.encontrou = true;
    mostrarPainel(`<div class="cam-msg"><div class="roda"></div><p>A recortar…</p></div>`);
    await processarCaptura(false);
  }

  function ordenar(p) {
    const c = { x: p.reduce((s, v) => s + v.x, 0) / 4, y: p.reduce((s, v) => s + v.y, 0) / 4 };
    const o = p.slice().sort((a, b) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x));
    let i0 = 0; o.forEach((v, i) => { if (v.x + v.y < o[i0].x + o[i0].y) i0 = i; });
    return [0, 1, 2, 3].map((k) => o[(i0 + k) % 4]);
  }

  // ------------------------------------------------------------------
  // Painéis sobre a câmara
  // ------------------------------------------------------------------
  function mostrarPainel(html, tipo) {
    E.painel.style.top = E.el.querySelector(".cam-topo").offsetHeight + "px";
    E.painel.innerHTML = `<div class="cam-painel-conteudo">${html}</div>`;
    E.painel.hidden = false;
    E.painel.dataset.tipo = tipo || "";
    E.painel.scrollTop = 0;
  }

  // "Repetir foto": a mesma folha pode voltar a ser fotografada sozinha
  function esquecerFoto() {
    ultimoContorno = E.contornoAnterior || null;
    E.armado = true;
  }

  function voltarAoVivo() {
    if (!E.aoVivo) { semCamaraAoVivo(false, true); return ACOES.escolherFicheiro(); }
    E.painel.hidden = true;
    E.painel.innerHTML = "";
    E.historico = []; E.estavelDesde = null;
    E.semPapel = 0; E.ultimaDet = E.contornoAtual = null;
    desenharContorno(null);
    dica(E.partes ? `Aponte para o talão (parte ${E.partes.length + 1})` : "Aponte para a fatura");
    E.ativo = true;
    ciclo();
  }

  window.Camara = { abrir, fechar, aberta: () => !!E };
})();

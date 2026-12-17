/* =====================================================================
   VDF Scanner — aplicação (entrada, firmas, ecrã inicial, guia, lote e envio)
   ===================================================================== */
(function () {
  "use strict";

  const C = window.CONFIG;
  const API = window.API;
  const $ = (s) => document.querySelector(s);
  const ecra = $("#ecra");

  const MAX_RECENTES = 5;

  const estado = {
    codigo: null,
    tipo: null,        // "cliente" | "colaborador"
    nome: null,
    firmas: [],
    firma: null,       // firma escolhida (só em memória: nunca é lembrada)
    token: null,       // sessão do colaborador (depois do PIN)
    lote: null,        // faturas desta firma ainda por enviar (guardadas no telemóvel)
    modoPagina: "nova",
    analises: new Map(),
    semRede: false
  };
  const MAX_FATURAS = 30;

  // ---------- Utilitários ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const semAcentos = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const formataNif = (n) => String(n).replace(/(\d{3})(\d{3})(\d{3})/, "$1 $2 $3");
  // localStorage, com memória de recurso (há navegadores e páginas embutidas onde não existe)
  const MEMORIA = {};
  const guardar = (k, v) => { MEMORIA[k] = JSON.stringify(v); try { localStorage.setItem(k, MEMORIA[k]); } catch (e) {} };
  const ler = (k) => { let t = null; try { t = localStorage.getItem(k); } catch (e) {} if (t == null) t = MEMORIA[k]; try { return t == null ? null : JSON.parse(t); } catch (e) { return null; } };
  const apagar = (k) => { delete MEMORIA[k]; try { localStorage.removeItem(k); } catch (e) {} };

  const ICONES = {
    camara: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="4"/></svg>`,
    cadeado: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>`,
    aviso: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4"/><circle cx="12" cy="17" r=".6" fill="currentColor"/></svg>`,
    ligacao: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>`
  };

  // ---------- Cores e marca ----------
  function cores() {
    const tema = new URLSearchParams(location.search).get("tema") || C.tema;
    return Object.assign({}, C.temas.azul, C.temas[tema] || {}, C.cores || {});
  }
  function aplicarMarca() {
    const k = cores();
    const r = document.documentElement.style;
    r.setProperty("--primaria", k.primaria);
    r.setProperty("--primaria-escura", k.primariaEscura);
    r.setProperty("--destaque", k.destaque);
    r.setProperty("--fundo", k.fundo);
    r.setProperty("--superficie", k.superficie);
    r.setProperty("--texto", k.texto);
    r.setProperty("--suave", k.suave);
    r.setProperty("--linha", k.linha);
    document.querySelector('meta[name="theme-color"]').setAttribute("content", k.primaria);
    $("#nome-gabinete").textContent = C.nomeGabinete;
    document.title = C.nomeApp;
    const logo = $("#logo");
    logo.innerHTML = C.logotipo ? `<img src="${esc(C.logotipo)}" alt="">` : esc(C.nomeCurto);
  }

  // ---------- Barra da firma ----------
  function mostrarBarraFirma() {
    const barra = $("#barra-firma");
    if (!estado.firma) { barra.hidden = true; return; }
    $("#firma-nome").textContent = estado.firma.nome;
    $("#firma-nif").textContent = formataNif(estado.firma.nif);
    $("#botao-trocar").hidden = estado.firmas.length < 2;
    barra.hidden = false;
  }
  $("#botao-trocar").addEventListener("click", () => { estado.firma = null; ir("firmas"); });

  // ---------- Navegação (o botão "voltar" do telemóvel funciona) ----------
  const ECRAS = {};
  function ir(nome, substituir) {
    const st = { ecra: nome };
    if (substituir) history.replaceState(st, ""); else history.pushState(st, "");
    mostrar(nome);
  }
  function mostrar(nome) {
    // Sem firma escolhida não se pode estar nos ecrãs que precisam dela
    if (["inicio", "digitalizar", "lote", "preparar", "resumo", "envio", "enviado"].includes(nome) && (!estado.firma || !estado.lote)) nome = "firmas";
    if (nome !== "digitalizar" && window.Camara) window.Camara.fechar();
    mostrarBarraFirma();
    document.body.classList.remove("alarme-repetida");
    estado.ecraAtual = nome;
    if (estado.atualizacaoPendente && ["inicio", "firmas", "lote", "enviado"].includes(nome)) return estado.atualizacaoPendente();
    ECRAS[nome]();
    window.scrollTo(0, 0);
    ecra.focus({ preventScroll: true });
  }
  window.addEventListener("popstate", (e) => {
    if (!API.modoDemo && !estado.token) return;
    const nome = e.state && e.state.ecra;
    if (!nome || !ECRAS[nome] || ["pin", "carregar", "preparar", "envio"].includes(nome)) return;
    if (nome === "firmas") estado.firma = null;
    mostrar(nome);
  });

  // ---------- Ecrãs simples ----------
  function ecraCarregar(texto) {
    ecra.innerHTML = `<div class="carregar"><div class="roda"></div><p>${esc(texto || "A abrir…")}</p></div>`;
  }
  ECRAS.carregar = () => ecraCarregar();

  function ecraAviso({ icone, titulo, texto, erro, contactos, botao }) {
    ecra.innerHTML = `
      <div class="aviso ${erro ? "erro" : ""}">
        <span class="icone-grande" style="color:${erro ? "var(--erro)" : "var(--primaria)"}">${ICONES[icone || "aviso"]}</span>
        <h2>${esc(titulo)}</h2>
        ${texto ? `<p>${esc(texto)}</p>` : ""}
        ${contactos ? blocoContactos(false) : ""}
      </div>
      ${botao ? `<div style="margin-top:22px"><button class="botao" id="botao-aviso">${esc(botao.texto)}</button></div>` : ""}`;
    if (botao) $("#botao-aviso").addEventListener("click", botao.acao);
  }

  function avisoNoEcra(texto) {
    const d = document.createElement("div");
    d.className = "pendente"; d.setAttribute("role", "alert"); d.textContent = texto;
    ecra.prepend(d);
  }

  function blocoContactos(comTitulo) {
    const tel = C.telefone.replace(/\s+/g, "");
    return `<div class="contactos">
      ${comTitulo ? `<h3>Contactos ${esc(C.nomeCurto)}</h3>` : ""}
      <div><a href="tel:${esc(tel)}">${esc(C.telefone)}</a></div>
      <div><a href="mailto:${esc(C.email)}">${esc(C.email)}</a></div>
    </div>`;
  }

  // ---------- PIN (clientes e colaboradores) ----------
  ECRAS.pin = function () {
    let pin = "";
    ecra.innerHTML = `
      <div class="centro">
        <span class="icone-grande" style="color:var(--primaria);width:56px;height:56px;display:block;margin:0 auto 8px">${ICONES.cadeado}</span>
        <h2>Escreva o seu PIN</h2>
      </div>
      <div class="pin-pontos" aria-live="polite">${"<i></i>".repeat(4)}</div>
      <p class="mensagem-erro" id="erro-pin" role="alert"></p>
      <div class="teclado">
        ${[1,2,3,4,5,6,7,8,9].map((n) => `<button type="button" data-n="${n}">${n}</button>`).join("")}
        <span></span><button type="button" data-n="0">0</button>
        <button type="button" class="apagar" data-apagar aria-label="Apagar">Apagar</button>
      </div>`;
    const pontos = [...ecra.querySelectorAll(".pin-pontos i")];
    const erro = $("#erro-pin");
    const desenhar = () => pontos.forEach((p, i) => p.classList.toggle("cheio", i < pin.length));
    let ocupado = false;

    ecra.querySelector(".teclado").addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      if (!b || ocupado) return;
      if (b.hasAttribute("data-apagar")) { pin = pin.slice(0, -1); desenhar(); return; }
      if (pin.length >= 4) return;
      pin += b.dataset.n;
      erro.textContent = "";
      desenhar();
      if (pin.length < 4) return;

      ocupado = true;
      erro.textContent = "A verificar…";
      try {
        const r = await API.entrarComPin(estado.codigo, pin);
        if (r.ok && r.token && Array.isArray(r.firmas)) {
          estado.nome = r.nome || "";
          estado.token = r.token;
          estado.podeAlterarPin = !!r.podeAlterarPin;
          entrou(r.firmas);
          return;
        }
        if (r.erro === "desativado") return ecraAviso({ titulo: `Acesso desativado. Contacte a ${C.nomeCurto}.`, erro: true, contactos: true });
        if (r.erro === "semPin") return ecraAviso({ titulo: "PIN por atribuir", texto: "Peça o PIN ao gabinete e volte a abrir o link.", contactos: true });
        erro.textContent = r.erro === "bloqueado" ? "Demasiadas tentativas. Tente mais tarde." : "PIN errado. Tente outra vez.";
      } catch (ex) {
        erro.textContent = "Sem internet. Tente outra vez.";
      }
      pin = ""; desenhar(); ocupado = false;
    });
  };

  // ---------- Escolha da firma ----------
  ECRAS.firmas = function () {
    estado.firma = null;
    mostrarBarraFirma();
    if (estado.tipo === "colaborador") return firmasColaborador();

    ecra.innerHTML = `
      <h2>Escolha a firma</h2>
      <div class="lista-firmas">
        ${estado.firmas.map((f, i) => teclaFirma(f, i)).join("")}
      </div>`;
    opcaoPin();
    botaoMensagem();
    ligarTeclasFirma(estado.firmas);
    marcarPendentes();
  };

  function opcaoPin() {
    if (estado.tipo !== "cliente" || API.modoDemo || !estado.token || !estado.podeAlterarPin) return;   // só uma vez
    const abrir = document.createElement("button");
    abrir.type = "button";
    abrir.className = "botao secundario botao-medio";
    abrir.textContent = "Alterar PIN";
    ecra.appendChild(abrir);
    abrir.onclick = () => {
      const voltar = estado.ecraAtual;
      const campo = (nome, rotulo) => `<label>${rotulo}<input class="pesquisa" name="${nome}" type="password" inputmode="numeric" minlength="4" maxlength="4" pattern="[0-9]{4}" required autocomplete="${nome === 'atual' ? 'current-password' : 'new-password'}"></label>`;
      ecra.innerHTML = `<h2>Alterar PIN</h2><form id="mudar-pin">
        ${campo("atual","PIN atual")}${campo("novo","Novo PIN de 4 algarismos")}${campo("repetir","Repita o novo PIN")}
        <p role="alert" class="mensagem-erro"></p><button class="botao" type="submit">Guardar PIN</button>
        <button class="botao secundario" type="button">Cancelar</button></form>`;
      const form = $("#mudar-pin"), msg = form.querySelector("p");
      form.querySelector('[type=button]').onclick = () => mostrar(voltar);
      form.onsubmit = async ev => {
        ev.preventDefault();
        if (form.dataset.busy) return;
        const {atual, novo, repetir} = form.elements;
        if (novo.value !== repetir.value) { msg.textContent = "Os novos PIN não coincidem."; return; }
        if (novo.value === atual.value) { msg.textContent = "Escolha um PIN diferente."; return; }
        form.dataset.busy = "1";
        form.querySelectorAll("button").forEach(b=>b.disabled=true);
        msg.textContent = "A guardar…";
        try {
          const r = await API.alterarPin(estado.codigo, estado.token, atual.value, novo.value);
          if (r.ok && r.token) {
            estado.token = r.token;
            estado.podeAlterarPin = false;
            form.reset();
            if (form.isConnected) mostrar(voltar);
            avisoNoEcra("PIN alterado. Use o novo PIN na próxima entrada.");
            return;
          }
          msg.textContent = ({pin:"PIN atual incorreto.", bloqueado:"Tente novamente dentro de 15 minutos.", acesso:"Sessão expirada. Volte a abrir o link.", acao:"O servidor precisa da versão 4.3.", jaAlterado:"O PIN já foi alterado uma vez. Para outro PIN, contacte o gabinete."})[r.erro] || "Não foi possível alterar o PIN.";
        } catch(e) { msg.textContent = "Sem confirmação. Volte a abrir o link e verifique o novo PIN."; }
        finally {
          atual.value = "";
          delete form.dataset.busy;
          form.querySelectorAll("button").forEach(b=>b.disabled=false);
        }
      };
    };
  }

  // ---------- Mensagem ao escritório / sugestões (com capturas de ecrã) ----------
  const MAX_CAPTURAS = 3;
  function podeMandarMensagem() {
    return (estado.tipo === "cliente" || estado.tipo === "colaborador") && !!API.mensagem && (API.modoDemo || !!estado.token);
  }
  function botaoMensagem() {
    if (!podeMandarMensagem()) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "botao secundario botao-medio";
    b.id = "botao-mensagem";
    b.textContent = "✉ Mensagem ao escritório";
    b.onclick = () => ir("mensagem");
    ecra.appendChild(b);
  }
  // reduz a imagem (lado maior até 1600 px) e devolve JPEG em base64
  function reduzirImagem(ficheiro) {
    return new Promise((ok, falha) => {
      const url = URL.createObjectURL(ficheiro);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        const cv = document.createElement("canvas");
        cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
        const cx = cv.getContext("2d");
        cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
        cx.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        ok(cv.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); falha(new Error("imagem")); };
      img.src = url;
    });
  }
  ECRAS.mensagem = function () {
    if (!podeMandarMensagem()) return mostrar(estado.firma ? "inicio" : "firmas");
    const capturas = [];
    ecra.innerHTML = `
      <h2>Mensagem ao escritório</h2>
      <p class="frase">Escreva a sua mensagem, dúvida ou sugestão. Se quiser mostrar um problema, junte uma captura de ecrã.</p>
      <form id="form-mensagem">
        <label for="texto-mensagem" class="subtitulo">A sua mensagem</label>
        <textarea id="texto-mensagem" class="pesquisa caixa-mensagem" rows="6" maxlength="3000"></textarea>
        <div class="capturas" id="capturas"></div>
        <label class="botao secundario botao-medio" id="juntar-captura">📷 Juntar captura de ecrã
          <input type="file" accept="image/*" multiple hidden id="ficheiro-captura"></label>
        <p role="alert" class="mensagem-erro"></p>
        <button class="botao" type="submit">Enviar mensagem</button>
        <button class="botao secundario" type="button" id="cancelar-mensagem">Cancelar</button>
      </form>`;
    const form = $("#form-mensagem"), msg = form.querySelector(".mensagem-erro"), caixa = $("#texto-mensagem");
    function desenharCapturas() {
      $("#capturas").innerHTML = capturas.map((c, i) => `<div class="captura"><img src="${c}" alt="Captura ${i + 1}">
        <button type="button" class="botao-tirar" data-i="${i}" aria-label="Tirar a captura ${i + 1}">✕</button></div>`).join("");
      $("#capturas").querySelectorAll(".botao-tirar").forEach((b) => b.onclick = () => { capturas.splice(+b.dataset.i, 1); desenharCapturas(); });
      $("#juntar-captura").hidden = capturas.length >= MAX_CAPTURAS;
    }
    $("#ficheiro-captura").onchange = async (ev) => {
      const fs = [...ev.target.files];
      ev.target.value = "";
      msg.textContent = "";
      for (const f of fs) {
        if (capturas.length >= MAX_CAPTURAS) { msg.textContent = `No máximo ${MAX_CAPTURAS} capturas.`; break; }
        try { capturas.push(await reduzirImagem(f)); } catch (e) { msg.textContent = "Não consegui abrir essa imagem."; }
      }
      desenharCapturas();
    };
    $("#cancelar-mensagem").onclick = () => history.back();
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      if (form.dataset.busy) return;
      const texto = caixa.value.trim();
      if (!texto && !capturas.length) { msg.textContent = "Escreva a mensagem primeiro."; caixa.focus(); return; }
      form.dataset.busy = "1";
      form.querySelectorAll("button").forEach((b) => b.disabled = true);
      msg.textContent = "A enviar…";
      try {
        const r = await API.mensagem({ codigo: estado.codigo, token: estado.token, nif: estado.firma ? estado.firma.nif : "",
          texto, imagens: capturas.map((c) => ({ base64: c.split(",")[1] })) });
        if (r.ok) {
          ecraAviso({ icone: "aviso", titulo: "Mensagem enviada", texto: "Obrigado! O escritório vai ler a sua mensagem.",
            botao: { texto: "Voltar", acao: () => history.back() } });
          $(".aviso .icone-grande").innerHTML = "✓";
          return;
        }
        msg.textContent = ({ limite: "Já enviou muitas mensagens hoje. Tente amanhã.", acesso: "Sessão expirada. Volte a abrir o link.",
          acao: "O servidor precisa da versão 4.6." })[r.erro] || "Não foi possível enviar a mensagem.";
      } catch (e) { msg.textContent = "Sem ligação. Verifique a internet e tente outra vez."; }
      delete form.dataset.busy;
      form.querySelectorAll("button").forEach((b) => b.disabled = false);
    };
    caixa.focus();
  };

  function teclaFirma(f, i) {
    return `<button type="button" class="tecla-firma" data-i="${i}"><strong>${esc(f.nome)}</strong><span>NIF ${esc(formataNif(f.nif))}</span>${faturasDoMes(f) != null ? `<span class="mes-firma">${textoMes(f)}</span>` : ""}</button>`;
  }
  function ligarTeclasFirma(lista) {
    ecra.querySelectorAll(".tecla-firma").forEach((b) =>
      b.addEventListener("click", () => escolherFirma(lista[+b.dataset.i])));
  }

  function firmasColaborador() {
    const chave = "vdf_recentes_" + estado.codigo;
    const nifsRecentes = ler(chave) || [];
    const recentes = nifsRecentes.map((n) => estado.firmas.find((f) => f.nif === n)).filter(Boolean);

    ecra.innerHTML = `
      <h2>Escolha a firma</h2>
      <input type="search" class="pesquisa" id="pesquisa" placeholder="Nome ou NIF da firma"
             autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" aria-label="Pesquisar firma por nome ou NIF">
      <div id="resultado"></div>`;
    const caixa = $("#pesquisa");
    const res = $("#resultado");

    function desenhar() {
      const q = semAcentos(caixa.value.trim());
      const qDigitos = q.replace(/\s/g, "");
      let lista, titulo;
      if (!q) {
        if (estado.firmas.length <= 8) { lista = estado.firmas; titulo = "As suas firmas"; }
        else { lista = recentes; titulo = "Usadas recentemente"; }
      } else {
        lista = estado.firmas.filter((f) => semAcentos(f.nome).includes(q) || (/^\d+$/.test(qDigitos) && f.nif.includes(qDigitos))).slice(0, 30);
        titulo = lista.length ? "Resultados" : "";
      }
      res.innerHTML = `
        ${titulo ? `<p class="subtitulo">${titulo}</p>` : ""}
        ${lista.length ? `<div class="lista-firmas">${lista.map((f, i) => teclaFirma(f, i)).join("")}</div>`
          : `<p class="vazio" style="margin-top:20px">${q ? "Nenhuma firma encontrada." : "Escreva o nome ou o NIF da firma."}</p>`}`;
      ligarTeclasFirma(lista);
      marcarPendentes();
    }
    caixa.addEventListener("input", desenhar);
    desenhar();
  }

  async function escolherFirma(f) {
    estado.firma = f;
    await carregarLote();
    if (estado.tipo === "colaborador") {
      const chave = "vdf_recentes_" + estado.codigo;
      const r = (ler(chave) || []).filter((n) => n !== f.nif);
      r.unshift(f.nif);
      guardar(chave, r.slice(0, MAX_RECENTES));
    }
    ir("inicio");
  }

  // ---------- Ecrã inicial ----------
  ECRAS.inicio = function () {
    ecra.innerHTML = `
      <button type="button" class="botao botao-principal" id="digitalizar">
        ${ICONES.camara}
        <span>Digitalizar fatura</span>
      </button>
      <p class="mes-contador" id="mes-contador">${textoMes(estado.firma)}</p>
      <p class="frase">${esc(C.fraseInicial)}</p>
      <button type="button" class="botao secundario botao-medio" id="como-usar">Como usar</button>
      ${API.modoDemo ? `<p class="demo">Modo de demonstração — ainda sem ligação ao servidor.</p>` : ""}`;
    opcaoPin();
    botaoMensagem();
    $("#digitalizar").addEventListener("click", () => novaFatura());
    $("#como-usar").addEventListener("click", () => ir("comoUsar"));
    const n = estado.lote ? estado.lote.faturas.length : 0;
    if (n) {
      const aviso = document.createElement("div");
      aviso.className = "pendente";
      aviso.innerHTML = `<p><strong>${contagem(estado.lote)}</strong> guardadas neste telemóvel, ainda por enviar.</p>
        <button type="button" class="botao" id="continuar-lote">Ver e enviar</button>`;
      ecra.prepend(aviso);
      $("#continuar-lote").addEventListener("click", () => ir("lote"));
    }
  };

  // =====================================================================
  //   LOTE DE FATURAS
  // =====================================================================
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const diaEMes = (d) => `${+d.slice(8, 10)} de ${NOMES_MES[+d.slice(5, 7) - 1]}`;

  // ---------- Contador de faturas do mês (recomeça a 0 em cada mês) ----------
  const mesHoje = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
  function faturasDoMes(f) {
    if (!f || f.mes == null) return null;
    return f.mesRef === mesHoje() ? f.mes : 0;
  }
  function textoMes(f) {
    const n = faturasDoMes(f);
    return n == null ? "" : `Este mês: <strong>${plural(n, "fatura enviada", "faturas enviadas")}</strong>`;
  }
  // atualiza o número na firma escolhida e na lista guardada
  function guardarMes(nif, n, mesRef) {
    [estado.firma, ...(estado.firmas || [])].forEach((f) => { if (f && f.nif === nif) { f.mes = n; f.mesRef = mesRef; } });
    if (estado.tipo === "colaborador" && estado.codigo && estado.firmas) guardar("vdf_acesso_" + estado.codigo, { tipo: estado.tipo, nome: estado.nome, firmas: estado.firmas });
  }
  function mostrarMes() {
    const el = $("#mes-contador");
    if (el && estado.firma) el.innerHTML = textoMes(estado.firma);
  }
  function contagem(lote) {
    const nf = lote.faturas.length;
    const np = lote.faturas.reduce((s, f) => s + f.paginas.length, 0);
    return `${plural(nf, "fatura", "faturas")} — ${plural(np, "página", "páginas")}`;
  }
  const novoId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2));
  const dataPT = (d) => (d ? d.split("-").reverse().join("/") : "");
  const sessao = () => ({ codigo: estado.codigo, token: estado.token });

  async function carregarLote() {
    const id = Armazem.idLote(estado.codigo, estado.firma.nif);
    let lote = null;
    try { lote = await Armazem.ler(id); } catch (e) { console.warn(e); }
    estado.lote = lote || { id, codigo: estado.codigo, firma: { nome: estado.firma.nome, nif: estado.firma.nif }, faturas: [], criado: Date.now() };
    estado.analises = new Map();
    // continuar a identificação das faturas que ficaram por ler
    estado.lote.faturas.forEach((f) => { if (!f.nif && !f.manual) analisar(f); });
  }

  async function gravarLote() {
    try { await Armazem.gravar(estado.lote); }
    catch (e) {
      console.error(e);
      avisoNoEcra("O telemóvel está sem espaço para guardar mais fotos. Envie as faturas que já tem.");
    }
  }

  async function marcarPendentes() {
    let lotes = [];
    try { lotes = await Armazem.todos(); } catch (e) { return; }
    ecra.querySelectorAll(".tecla-firma").forEach((b) => {
      const nif = (b.querySelector("span").textContent.match(/\d[\d ]+/) || [""])[0].replace(/\s/g, "");
      const l = lotes.find((x) => x.codigo === estado.codigo && x.firma.nif === nif && x.faturas.length);
      if (l && !b.querySelector(".por-enviar")) b.insertAdjacentHTML("beforeend", `<em class="por-enviar">${plural(l.faturas.length, "fatura", "faturas")} por enviar</em>`);
    });
  }

  function novaFatura() {
    if (estado.lote.faturas.length >= MAX_FATURAS) return ir("lote");
    estado.modoPagina = "nova";
    ir("digitalizar");
  }

  // Identificar o fornecedor em segundo plano (QR; se não houver, OCR)
  function analisar(f) {
    f.lida = false;
    const t0 = performance.now();
    atualizarLeitura(f);
    const p = Leitura.identificar(f.paginas, estado.firma.nif).then(async (r) => {
      f.lida = true; f.tempoLeitura = Math.round(performance.now() - t0);
      if (r && (r.origem === "qr" || r.nif)) f.detetada = true;   // a app reconheceu uma fatura (QR ou NIF no texto)
      if (r && (!f.nif || r.origem === "qr")) {
        if (f.nif !== r.nif) delete f.fornecedor;
        f.paginaQR = r.paginaQR; f.candidatos = r.candidatos || [];
        Object.assign(f, { nif: r.nif, origem: r.origem, numero: r.numero, data: r.data, total: r.total, adquirente: r.adquirente, tipoDoc: r.tipoDoc || f.tipoDoc || null, nomeSugerido: r.nomeSugerido || f.nomeSugerido || null });
        if (estado.lote && estado.lote.faturas.includes(f)) await gravarLote();
      }
      atualizarLeitura(f);
      if (estado.lote && estado.lote.faturas.includes(f)) {
        if (pareceNaoFatura(f)) { await gravarLote(); if (estado.ecraAtual === "lote") mostrarAvisoNaoFatura(f); }
        verificarDuplicada(f).catch((e) => console.warn(e));
      }
      return r;
    }).catch((e) => { console.warn(e); f.lida = true; atualizarLeitura(f); return null; });
    estado.analises.set(f.id, p);
    return p;
  }

  // ---------- Digitalizar (câmara) ----------
  ECRAS.digitalizar = function () {
    ecra.innerHTML = "";
    window.Camara.abrir({
      firma: estado.firma,
      aoCancelar: () => history.back(),
      aoTerminar: async (pagina) => {
        window.__ultimaPagina = { largura: pagina.largura, altura: pagina.altura, kb: pagina.kb, tipo: pagina.tipo, partes: pagina.partes };
        ecraCarregar("A guardar…");
        await adicionarPagina(pagina);
        ir("lote", true);
      }
    });
  };

  async function adicionarPagina(pagina) {
    const lote = estado.lote;
    const pg = { blob: pagina.blob, largura: pagina.largura, altura: pagina.altura, tipo: pagina.tipo, kb: pagina.kb, fonte: pagina.fonte };
    let f;
    if (estado.modoPagina === "mais" && lote.faturas.length) {
      f = lote.faturas[lote.faturas.length - 1];
      f.paginas.push(pg);
    } else {
      f = { id: novoId(), criada: Date.now(), paginas: [pg] };
      lote.faturas.push(f);
      try { f.assinatura = await assinaturaImagem(pg.blob); } catch (e) { console.warn(e); }
    }
    await gravarLote();
    // o QR pode estar na página nova (muitas vezes está na última)
    if (f.origem !== "qr") { f.manual = false; analisar(f); }
  }

  // ---------- O que se leu da fatura (mostrado no ecrã do lote) ----------
  function textoLeitura(f) {
    if (pareceNaoFatura(f)) return "⚠ Não encontrei o código QR nem o NIF desta foto.";
    if (f.recibo) return `✓ Recibo de ${esc(f.fornecedor || "")} (NIF ${formataNif(f.nif || "")})`;
    if (f.manual) return "";
    let t;
    if (f.origem === "qr") t = `✓ Código QR lido: NIF ${formataNif(f.nif)}${f.numero ? " · n.º " + esc(f.numero) : ""}`;
    else if (f.origem === "ocr" && f.nif) t = `Sem código QR · NIF lido no texto: ${formataNif(f.nif)}`;
    else if (f.lida === false) t = "A ler o código QR…";
    else if (f.lida) t = "Pode enviar a foto. A contabilidade verifica os dados.";
    else return "";
    if (MEDIR) {
      const lote = estado.lote, i = lote ? lote.faturas.indexOf(f) : -1;
      let melhor = null;
      if (f.assinatura) for (let j = 0; j < i; j++) {
        const g = lote.faturas[j];
        if (!g.assinatura) continue;
        const v = semelhanca(f.assinatura, g.assinatura);
        if (!melhor || v > melhor.v) melhor = { v, n: j + 1 };
      }
      const pg = f.paginas[f.paginas.length - 1];
      t += ` [${f.tempoLeitura != null ? (f.tempoLeitura / 1000).toFixed(1) + " s" : "…"}${melhor ? ` · imagem ${melhor.v.toFixed(2)} vs fatura ${melhor.n}` : ""} · ${esc(pg.fonte || "")} → ${pg.largura}×${pg.altura}, ${pg.kb} KB]`;
    }
    return t;
  }
  function atualizarLeitura(f) {
    const el = document.getElementById("leitura");
    const lote = estado.lote;
    if (el && lote && lote.faturas[lote.faturas.length - 1] === f) el.innerHTML = textoLeitura(f);
  }

  // ---------- A mesma fatura duas vezes ----------
  // Assinatura da imagem: a 1.ª página em ponto pequeno (48 x 68, tons de cinzento), em texto.
  const ASS_L = 48, ASS_A = 68;
  async function assinaturaImagem(blob) {
    const bmp = await createImageBitmap(blob);
    const c = document.createElement("canvas"); c.width = ASS_L; c.height = ASS_A;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(bmp, 0, 0, ASS_L, ASS_A);
    if (bmp.close) bmp.close();
    const d = x.getImageData(0, 0, ASS_L, ASS_A).data;
    let t = "";
    for (let i = 0; i < ASS_L * ASS_A; i++) t += String.fromCharCode(Math.round(d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11));
    return btoa(t);
  }
  // semelhança entre 0 e 1 (correlação); 1 = imagens iguais
  function semelhanca(a, b) {
    const x = atob(a), y = atob(b), n = x.length;
    if (n !== y.length || !n) return 0;
    let ma = 0, mb = 0;
    for (let i = 0; i < n; i++) { ma += x.charCodeAt(i); mb += y.charCodeAt(i); }
    ma /= n; mb /= n;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { const u = x.charCodeAt(i) - ma, v = y.charCodeAt(i) - mb; sxy += u * v; sxx += u * u; syy += v * v; }
    return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
  }
  const SEMELHANCA_IGUAL = 0.9;   // medido: a mesma fatura 0,86–0,95; faturas diferentes do mesmo fornecedor até 0,85

  // A fatura g é a mesma que f? "certa" (mesmo fornecedor e n.º no QR) ou "parece" (imagem quase igual)
  function mesmaFatura(f, g) {
    if (f.nif && f.numero && g.nif && g.numero) return f.nif === g.nif && f.numero === g.numero ? "certa" : null;
    if (f.nif && g.nif && f.nif !== g.nif) return null;
    if (f.assinatura && g.assinatura && semelhanca(f.assinatura, g.assinatura) >= SEMELHANCA_IGUAL) return "parece";
    return null;
  }

  // Depois de ler a fatura: igual a outra do lote? Já enviada antes? Avisa logo.
  async function verificarDuplicada(f) {
    const lote = estado.lote;
    if (!lote || f.naoDuplicada) return;
    const i = lote.faturas.indexOf(f);
    let dup = null;
    for (let j = 0; j < i && !dup; j++) {           // só as fotos tiradas antes: a repetida é a mais recente
      const tipo = mesmaFatura(f, lote.faturas[j]);
      if (tipo) dup = { tipo, n: j + 1 };
    }
    if (!dup && f.nif && f.numero) {
      try {
        const r = await API.verificarRepetidas(Object.assign(sessao(), { nifFirma: estado.firma.nif, faturas: [{ nif: f.nif, numero: f.numero }] }));
        if (r.ok && r.repetidas.length) dup = { tipo: "enviada", data: r.repetidas[0].enviada };
      } catch (e) { /* sem rede: verifica-se outra vez antes de enviar */ }
    }
    f.duplicada = dup;
    if (dup) await gravarLote();
    if (dup && estado.ecraAtual === "lote") mostrarAvisoDuplicada(f);
  }

  function mostrarAvisoDuplicada(f) {
    const d = f.duplicada;
    if (!d || f.naoDuplicada || $("#aviso-dupla")) return;
    const lote = estado.lote;
    const nEsta = lote.faturas.indexOf(f) + 1;
    const ultima = nEsta === lote.faturas.length;
    const qual = ultima ? "Esta fatura" : `A fatura ${nEsta}`;
    const titulo = d.tipo === "enviada" ? (ultima ? "ESTA FATURA JÁ FOI ENVIADA" : `A FATURA ${nEsta} JÁ FOI ENVIADA`) : "FATURA REPETIDA";
    const texto = d.tipo === "enviada" ? `${qual} já foi enviada em ${dataPT(d.data)}.`
      : d.tipo === "certa" ? `${qual} é igual à fatura ${d.n} deste lote.`
      : `${qual} parece igual à fatura ${d.n} deste lote.`;
    const el = document.createElement("div");
    el.className = "alarme-banner"; el.id = "aviso-dupla"; el.setAttribute("role", "alert");
    el.innerHTML = `<strong>${titulo}</strong><span>${texto}</span>
      <button type="button" class="botao" id="dupla-apagar">${ultima ? "Apagar esta foto" : `Apagar a fatura ${nEsta}`}</button>
      <button type="button" class="botao secundario" id="dupla-manter">${d.tipo === "parece" ? "É outra fatura, manter" : "Manter na mesma"}</button>`;
    ecra.prepend(el);
    document.body.classList.add("alarme-repetida");
    if (navigator.vibrate) { try { navigator.vibrate([300, 150, 300]); } catch (e) {} }
    $("#dupla-apagar").addEventListener("click", async () => {
      lote.faturas = lote.faturas.filter((x) => x !== f);
      document.body.classList.remove("alarme-repetida");
      await gravarLote();
      mostrar(lote.faturas.length ? "lote" : "inicio");
    });
    $("#dupla-manter").addEventListener("click", async () => {
      f.naoDuplicada = true;
      document.body.classList.remove("alarme-repetida");
      el.remove();
      await gravarLote();
    });
  }

  // ---------- Foto que não parece uma fatura (sem código QR e sem NIF) ----------
  // Só segue o que a app reconheceu como fatura (código QR ou NIF lido no texto).
  // Escrever os dados à mão não chega: assim ninguém envia fotos que não são faturas.
  function pareceNaoFatura(f) {
    return !!f.lida && !f.detetada && f.origem !== "qr" && !f.recibo;
  }
  function mostrarAvisoNaoFatura(f) {
    if (!pareceNaoFatura(f) || $("#aviso-nao-fatura") || $("#aviso-dupla")) return;
    const lote = estado.lote;
    const nEsta = lote.faturas.indexOf(f) + 1;
    const ultima = nEsta === lote.faturas.length;
    const el = document.createElement("div");
    el.className = "alarme-banner"; el.id = "aviso-nao-fatura"; el.setAttribute("role", "alert");
    el.innerHTML = `<strong>${ultima ? "NÃO RECONHECI ESTA FOTO" : `NÃO RECONHECI A FOTO ${nEsta}`}</strong>
      <span>Não encontrei o código QR nem o NIF do fornecedor.</span>
      <span><b>É um recibo?</b></span>
      <button type="button" class="botao" id="nf-recibo">Sim, é um recibo</button>
      <button type="button" class="botao secundario" id="nf-apagar">Não — apagar a foto</button>`;
    ecra.prepend(el);
    document.body.classList.add("alarme-repetida");
    if (navigator.vibrate) { try { navigator.vibrate([300, 150, 300]); } catch (e) {} }
    $("#nf-apagar").addEventListener("click", async () => {
      lote.faturas = lote.faturas.filter((x) => x !== f);
      document.body.classList.remove("alarme-repetida");
      await gravarLote();
      mostrar(lote.faturas.length ? "lote" : "inicio");
    });
    $("#nf-recibo").addEventListener("click", async () => {
      document.body.classList.remove("alarme-repetida");
      const forn = await perguntarFornecedorRecibo(f);
      if (forn) { marcarRecibo(f, forn); await gravarLote(); }
      mostrar("lote");
    });
  }

  function marcarRecibo(f, forn) {
    Object.assign(f, { recibo: true, tipoDoc: "RG", manual: true, nif: forn.nif, fornecedor: forn.fornecedor });
  }

  // Antes de enviar: "É um recibo?" para cada foto não reconhecida. Não → sai do lote. Sim → fornecedor obrigatório.
  // Devolve true se a foto segue (recibo com fornecedor), false se sai.
  function perguntarSeRecibo(f) {
    document.body.classList.add("alarme-repetida");
    if (navigator.vibrate) { try { navigator.vibrate([300, 150, 300]); } catch (e) {} }
    return new Promise((resolve) => {
      ecra.innerHTML = `
        <div class="alarme-banner" role="alert">
          <strong>NÃO RECONHECI ESTA FOTO</strong>
          <span>Não encontrei o código QR nem o NIF do fornecedor.</span>
          <span><b>É um recibo?</b></span>
        </div>
        ${miniaturaDe(f)}
        <button type="button" class="botao" id="nf-recibo">Sim, é um recibo</button>
        <button type="button" class="botao secundario" id="nf-tirar">Não — apagar a foto</button>
        <p class="nota-lote">Fotos que não são faturas nem recibos não são enviadas.</p>`;
      $("#nf-tirar").addEventListener("click", () => { document.body.classList.remove("alarme-repetida"); resolve(false); });
      $("#nf-recibo").addEventListener("click", async () => {
        document.body.classList.remove("alarme-repetida");
        const forn = await perguntarFornecedorRecibo(f);
        if (!forn) return resolve(perguntarSeRecibo(f));   // voltou atrás: pergunta outra vez
        marcarRecibo(f, forn);
        resolve(true);
      });
    });
  }

  // De que fornecedor é o recibo? Lista dos fornecedores da firma + "Outro" (nome e NIF obrigatórios).
  async function perguntarFornecedorRecibo(f) {
    let usados = [];
    carregarCom("A carregar os fornecedores…");
    try { const r = await API.fornecedores(Object.assign(sessao(), { nifFirma: estado.firma.nif })); if (r.ok) usados = r.usados; } catch (e) {}
    estado.lote.faturas.forEach((x) => { if (x !== f && x.nif && x.fornecedor && x.fornecedor !== "Por identificar" && !usados.some((u) => u.nif === x.nif)) usados.push({ nif: x.nif, nome: x.fornecedor }); });
    usados.sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
    return new Promise((resolve) => {
      ecra.innerHTML = `
        <h2>De que fornecedor é este recibo?</h2>
        ${miniaturaDe(f)}
        <div class="lista-firmas">
          ${usados.map((u, i) => `<button type="button" class="tecla-firma" data-i="${i}"><strong>${esc(u.nome)}</strong><span>NIF ${formataNif(u.nif)}</span></button>`).join("")}
          <button type="button" class="tecla-firma outro" data-outro><strong>Outro fornecedor</strong><span>Escrever o nome e o NIF</span></button>
        </div>
        <button type="button" class="ligacao" id="forn-voltar">Voltar</button>`;
      $("#forn-voltar").addEventListener("click", () => resolve(null));
      ecra.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("click", () => {
        const u = usados[+b.dataset.i];
        resolve({ nif: u.nif, fornecedor: u.nome });
      }));
      ecra.querySelector("[data-outro]").addEventListener("click", () => {
        ecra.innerHTML = `
          <h2>Fornecedor do recibo</h2>
          ${miniaturaDe(f)}
          <label class="rotulo" for="nome-forn">Nome do fornecedor</label>
          <input class="pesquisa" id="nome-forn" autocomplete="off" maxlength="120" enterkeyhint="next">
          <label class="rotulo" for="nif-forn">NIF do fornecedor</label>
          <input class="pesquisa" id="nif-forn" inputmode="numeric" maxlength="11" autocomplete="off" enterkeyhint="done">
          <p class="mensagem-erro" id="erro-forn" role="alert"></p>
          <button type="button" class="botao" id="ok-forn">Continuar</button>
          <button type="button" class="ligacao" id="forn-voltar2">Voltar</button>`;
        $("#nome-forn").focus();
        $("#forn-voltar2").addEventListener("click", () => resolve(null));
        $("#ok-forn").addEventListener("click", async () => {
          const nome = $("#nome-forn").value.trim();
          const nif = $("#nif-forn").value.replace(/\D/g, "");
          const erro = $("#erro-forn");
          if (nome.length < 2 || nome.startsWith("=")) return (erro.textContent = "Escreva o nome do fornecedor.");
          if (!Leitura.nifValido(nif) || nif === String(estado.firma.nif) || nif === Leitura.CONSUMIDOR_FINAL)
            return (erro.textContent = "Escreva o NIF do fornecedor (9 algarismos). Sem NIF o recibo não pode ser enviado.");
          const b = $("#ok-forn"); b.disabled = true; erro.textContent = "A guardar…";
          try {
            const r = await API.gravarFornecedor(Object.assign(sessao(), { nif, nome, nifFirma: estado.firma.nif }));
            if (!r.ok) throw new Error();
            resolve({ nif, fornecedor: r.nome || nome });
          } catch (e) { b.disabled = false; erro.textContent = "Não foi possível guardar. Verifique a internet e tente outra vez."; }
        });
      });
    });
  }

  // ---------- Ecrã do lote: Mais uma página / Outra fatura / Enviar tudo ----------
  ECRAS.lote = function () {
    const lote = estado.lote;
    if (!lote || !lote.faturas.length) return mostrar("inicio");
    const f = lote.faturas[lote.faturas.length - 1];
    const p = f.paginas[f.paginas.length - 1];
    if (estado.urlMini) URL.revokeObjectURL(estado.urlMini);
    estado.urlMini = URL.createObjectURL(p.blob);
    const cheio = lote.faturas.length >= MAX_FATURAS;
    ecra.innerHTML = `
      <p class="contador" id="contador">${contagem(lote)}</p>
      <div class="miniatura"><img src="${estado.urlMini}" alt="Última página digitalizada"></div>
      <p class="pagina-info">Fatura ${lote.faturas.length} · página ${f.paginas.length}</p>
      <p class="leitura" id="leitura">${textoLeitura(f)}</p>
      <div class="teclas-lote">
        <button type="button" class="botao secundario" id="mais-pagina">Mais uma página<small>desta fatura</small></button>
        <button type="button" class="botao secundario" id="outra-fatura" ${cheio ? "disabled" : ""}>Outra fatura</button>
        ${cheio ? `<p class="nota-lote">Chegou ao máximo de ${MAX_FATURAS} faturas. Envie estas primeiro.</p>` : ""}
        <button type="button" class="botao botao-enviar" id="enviar-tudo">Enviar tudo</button>
      </div>
      <button type="button" class="ligacao" id="editar-opcional">Corrigir dados da última foto (opcional)</button>
      <button type="button" class="ligacao" id="tirar-pagina">Apagar a última página</button>`;
    const dupla = lote.faturas.find((x) => x.duplicada && !x.naoDuplicada);
    if (dupla) mostrarAvisoDuplicada(dupla);
    else { const nf = lote.faturas.find(pareceNaoFatura); if (nf) mostrarAvisoNaoFatura(nf); }
    $("#mais-pagina").addEventListener("click", () => { estado.modoPagina = "mais"; ir("digitalizar"); });
    $("#outra-fatura").addEventListener("click", () => novaFatura());
    $("#editar-opcional").onclick = async () => {
      const botao = $("#editar-opcional");
      botao.disabled = true;
      try {
        await estado.analises.get(f.id);
        if (!botao.isConnected || estado.ecraAtual !== "lote") return;
        const dados = await confirmarDocumento(f, {});
        if (estado.ecraAtual !== "lote") return;
        if (dados) {
          Object.assign(f,dados,{manual:true, rever:false, revisao:!dados.nif});
          delete f.decisao;
          await gravarLote();
        }
        mostrar("lote");
      } finally { botao.disabled = false; }
    };
    $("#enviar-tudo").addEventListener("click", () => ir("preparar"));
    $("#tirar-pagina").addEventListener("click", async () => {
      const b = $("#tirar-pagina");
      if (!b.dataset.confirmar) {
        b.dataset.confirmar = "1"; b.textContent = "Toque outra vez para apagar a última página";
        setTimeout(() => { if (b.isConnected) { delete b.dataset.confirmar; b.textContent = "Apagar a última página"; } }, 4000);
        return;
      }
      f.paginas.pop();
      if (!f.paginas.length) lote.faturas.pop();
      else if (f.origem === "qr" && f.paginaQR >= f.paginas.length) {
        for (const k of ["nif","origem","fornecedor","manual","nomeSugerido","data","numero","total","adquirente","tipoDoc","detetada"]) delete f[k];
        analisar(f);
      }
      await gravarLote();
      mostrar(lote.faturas.length ? "lote" : "inicio");
    });
  };

  // ---------- Preparar o envio: ler, perguntar, verificar ----------
  ECRAS.preparar = function () { preparar().catch((e) => { console.error(e); erroEnvio("rede"); }); };

  function carregarCom(texto) { ecraCarregar(texto); }

  async function preparar() {
    const lote = estado.lote;
    if (!lote.faturas.length) return mostrar("inicio");

    // 1) esperar pela leitura dos QR / OCR
    let feitas = 0;
    const total = lote.faturas.length;
    carregarCom(`A ler as faturas… (0 de ${total})`);
    await Promise.all(lote.faturas.map((f) => {
      const p = estado.analises.get(f.id) || ((f.nif || f.manual) ? Promise.resolve() : analisar(f));
      return p.then(() => { feitas++; if (document.querySelector(".carregar p")) carregarCom(`A ler as faturas… (${feitas} de ${total})`); });
    }));

    // 2) sem código QR e sem NIF: só segue se for um recibo com fornecedor indicado.
    for (const f of [...lote.faturas]) {
      if (!pareceNaoFatura(f)) continue;
      if (!(await perguntarSeRecibo(f))) lote.faturas = lote.faturas.filter((x) => x.id !== f.id);
      await gravarLote();
      if (!lote.faturas.length) return mostrar("inicio");
    }
    carregarCom("A preparar…");

    if (!navigator.onLine) return erroEnvio("rede");

    const firma = String(estado.firma.nif);
    const nifs = [...new Set(lote.faturas.flatMap(f => [f.nif, ...(f.candidatos || [])]).filter(n => n && n !== firma))];
    const r = nifs.length ? await API.nomesFornecedores({ ...sessao(), nifs }) : { ok: true, nomes: {} };
    if (!r.ok) return erroEnvio(r.erro);
    const nomes = r.nomes;
    for (const f of [...lote.faturas]) {
      if (f.nif === firma) { f.nif = ""; f.fornecedor = ""; f.manual = false; }
      if (nomes[f.nif]) f.fornecedor = nomes[f.nif];
      if (!f.rever) {
        const d = new Date(f.data + "T00:00:00Z");
        if (!f.data || !Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== f.data) f.data = "";
        if (!f.manual && f.origem !== "qr") {
          f.data = ""; f.tipoDoc = "";
        }
        f.fornecedor = nomes[f.nif] || (f.manual && f.fornecedor) || "Por identificar";
        f.revisao = !f.data || !f.tipoDoc || !f.nif || f.fornecedor === "Por identificar" || (!f.manual && f.origem !== "qr");
        continue;
      }
      f.rever = false;
      const dados = await confirmarDocumento(f, nomes);
      if (!dados) return ir("lote", true);
      delete f.decisao;
      Object.assign(f, dados, { manual: true, rever: false, revisao: !dados.nif });
      await gravarLote();
    }

    // 5) verificações
    carregarCom("A verificar…");
    const firmaNif = estado.firma.nif;
    lote.faturas.forEach((f) => { f.avisos = []; });
    const vistas = new Map();
    for (const f of lote.faturas) {
      if (f.adquirente && f.adquirente !== firmaNif) {
        f.avisos.push(f.adquirente === Leitura.CONSUMIDOR_FINAL
          ? { tipo: "outraFirma", texto: "Esta fatura não tem o NIF da firma (consumidor final). Enviar na mesma?" }
          : { tipo: "outraFirma", texto: `Esta fatura parece ser de outra firma (NIF ${formataNif(f.adquirente)}). Enviar na mesma?` });
      }
      let dupla = false;
      if (f.nif && f.numero) {
        const k = f.nif + "|" + f.numero;
        if (vistas.has(k)) dupla = true;
        else vistas.set(k, f);
      }
      // sem n.º no QR: imagem quase igual a uma fatura anterior do lote (a não ser que a pessoa já tenha dito que é outra)
      if (!dupla && !f.naoDuplicada) {
        const antes = lote.faturas.slice(0, lote.faturas.indexOf(f));
        dupla = antes.some((g) => mesmaFatura(f, g) === "parece");
      }
      if (dupla) f.avisos.push({ tipo: "duplicadaLote", texto: "Esta fatura está duas vezes neste lote." });
    }
    const paraVer = lote.faturas.filter((f) => f.nif && f.numero).map((f) => ({ nif: f.nif, numero: f.numero }));
    if (paraVer.length) {
      const r = await API.verificarRepetidas(Object.assign(sessao(), { nifFirma: firmaNif, faturas: paraVer }));
      if (!r.ok) return erroEnvio(r.erro);
      for (const rep of r.repetidas) {
        lote.faturas.filter((f) => f.nif === rep.nif && f.numero === rep.numero)
          .forEach((f) => f.avisos.push({ tipo: "repetida", texto: `Esta fatura já foi enviada em ${dataPT(rep.enviada)}.` }));
      }
    }
    await gravarLote();
    if (estado.ecraAtual !== "preparar" || estado.lote !== lote) return;
    if (!lote.faturas.some(f => f.avisos.length)) return ir("envio", true);
    ir("resumo", true);
  }

  // Mostra uma pergunta e espera pela resposta
  function miniaturaDe(f) {
    const u = URL.createObjectURL(f.paginas[0].blob);
    setTimeout(() => URL.revokeObjectURL(u), 60000);
    return `<div class="miniatura pequena"><img src="${u}" alt="Fatura"></div>`;
  }

  async function confirmarDocumento(f, nomes) {
    const firma = String(estado.firma.nif);
    const tipos = { FT: "Fatura", RG: "Recibo", RC: "Recibo (RC)", FR: "Fatura-recibo", FS: "Fatura simplificada", NC: "Nota de crédito", ND: "Nota de débito", OUT: "Outro" };
    if (f.tipoDoc && !tipos[f.tipoDoc]) tipos[f.tipoDoc] = f.tipoDoc;
    const candidatos = new Set([...(f.candidatos || []), ...Object.keys(nomes)]);
    return new Promise(resolve => {
      ecra.innerHTML = `
        <h2>Confirmar documento</h2>
        ${(f.candidatos || []).length > 1 ? '<p class="nota-lote">Li vários NIF. Escolha o do emitente.</p>' : ""}
        ${miniaturaDe(f)}
        <label class="rotulo" for="doc-tipo">Tipo de documento</label>
        <select class="pesquisa" id="doc-tipo"><option value="">Escolher tipo…</option>
          ${Object.entries(tipos).map(([k,v]) => `<option value="${esc(k)}" ${k === f.tipoDoc ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>
        <label class="rotulo" for="doc-data">Data do documento</label>
        <input class="pesquisa" id="doc-data" type="date" value="${esc(f.data || "")}">
        <label class="rotulo" for="doc-lista">Escolher fornecedor</label>
        <select class="pesquisa" id="doc-lista"></select>
        <label class="rotulo" for="doc-nif">NIF do emitente</label>
        <input class="pesquisa" id="doc-nif" inputmode="numeric" value="${esc(f.nif || "")}">
        <label class="rotulo" for="doc-nome">Nome do fornecedor</label>
        <input class="pesquisa" id="doc-nome" maxlength="120">
        <p id="doc-nota" class="nota-lote"></p>
        <p id="doc-erro" role="alert" class="mensagem-erro"></p>
        <button class="botao" id="doc-ok">Confirmar</button>
        <button class="botao secundario" id="doc-sem" hidden>Guardar recibo por identificar</button>
        <button class="ligacao" id="doc-voltar">Voltar ao lote</button>`;
      const nif = $("#doc-nif"), nome = $("#doc-nome"), lista = $("#doc-lista"), nota = $("#doc-nota");
      const tipo = $("#doc-tipo"), data = $("#doc-data"), erro = $("#doc-erro"), sem = $("#doc-sem"), ok = $("#doc-ok");
      const numero = () => nif.value.replace(/[ .-]/g, "");
      function opcoes() {
        lista.replaceChildren(new Option("Introduzir ou corrigir NIF", ""));
        for (const n of candidatos) if (n && n !== firma) lista.add(new Option((nomes[n] || "NIF lido") + " · " + n, n));
        lista.value = candidatos.has(numero()) ? numero() : "";
      }
      function preencher() {
        const n = numero();
        nome.readOnly = !!nomes[n];
        nome.value = nomes[n] || (n === (f.nif || "") ? (f.nif && f.fornecedor !== "Por identificar" && f.fornecedor || f.nomeSugerido || "") : "");
        nota.textContent = nomes[n] ? "Nome da folha Fornecedores. Pode escolher outro NIF." :
          "Confirme o NIF e o nome antes de guardar um novo fornecedor.";
        erro.textContent = "";
      }
      function atualizarTipo() { sem.hidden = true; }   // documentos sem NIF não seguem
      tipo.onchange = atualizarTipo;
      atualizarTipo(); opcoes(); preencher();
      lista.onchange = () => { nif.value = lista.value; preencher(); };
      nif.oninput = () => { lista.value = numero(); preencher(); };
      let editado = false;
      nome.oninput = () => { editado = true; };
      if (!nome.value && f.origem === "qr") Leitura.lerNome(f.paginas[0].blob, f.nif).then(s => {
        if (s && numero() === f.nif && !editado && !nome.value) nome.value = s;
      });
      API.fornecedores({ ...sessao(), nifFirma: firma }).then(r => {
        if (!r.ok || !lista.isConnected) return;
        for (const u of r.usados) { candidatos.add(u.nif); nomes[u.nif] = u.nome; }
        opcoes();
        if (nomes[numero()]) preencher();
      }).catch(() => {});
      async function consultar(n) {
        if (nomes[n]) return;
        const r = await API.nomesFornecedores({ ...sessao(), nifs: [n] });
        if (!r.ok) throw new Error();
        if (r.nomes[n]) nomes[n] = r.nomes[n];
      }
      nif.onchange = async () => {
        const n = numero();
        if (/^\d{9}$/.test(n) && n !== firma) {
          try { await consultar(n); if (numero() === n && nomes[n]) preencher(); } catch {}
        }
      };
      $("#doc-voltar").onclick = () => resolve(null);
      async function confirmar(desconhecido) {
        if (!tipo.value || !data.value || !data.validity.valid) return erro.textContent = "Indique o tipo e a data do documento.";
        const doc = { tipoDoc: tipo.value, data: data.value };
        if (desconhecido && !sem.hidden) return resolve({ ...doc, nif: "", fornecedor: "Por identificar" });
        const n = numero();
        if (!/^\d{9}$/.test(n) || n === firma || n === Leitura.CONSUMIDOR_FINAL)
          return erro.textContent = "Indique os 9 algarismos do NIF do emitente, diferente do comprador.";
        if (n !== f.nif && !nomes[n] && !Leitura.nifValido(n))
          return erro.textContent = "Verifique o NIF introduzido.";
        const anterior = nome.value.trim();
        const botoes = ecra.querySelectorAll("button,input,select");
        botoes.forEach(b => b.disabled = true);
        try {
          await consultar(n);
          if (nomes[n] && nomes[n] !== anterior) { preencher(); return; }
          if (!nomes[n]) {
            if (anterior.length < 2 || anterior.startsWith("=")) return erro.textContent = "Verifique o nome do fornecedor.";
            const r = await API.gravarFornecedor({ ...sessao(), nif: n, nome: anterior, nifFirma: firma });
            if (!r.ok) throw new Error();
            nomes[n] = r.nome || anterior;
            if (nomes[n] !== anterior) { preencher(); return; }
          }
          resolve({ ...doc, nif: n, fornecedor: nomes[n] });
        } catch { erro.textContent = "Não foi possível confirmar o fornecedor. Tente novamente."; }
        finally { botoes.forEach(b => b.disabled = false); }
      }
      ok.onclick = () => confirmar(false);
      sem.onclick = () => confirmar(true);
    });
  }

  ECRAS.resumo = function () {
    const lote = estado.lote;
    if (!lote.faturas.length) return mostrar("inicio");
    const grupos = PDF.agrupar(lote.faturas);
    const comAviso = lote.faturas.filter((f) => f.avisos && f.avisos.length);
    const porDecidir = comAviso.filter((f) => f.decisao !== "enviar");
    const ehRepetida = (f) => f.avisos.some((a) => a.tipo === "repetida" || a.tipo === "duplicadaLote");
    const repetidas = porDecidir.filter(ehRepetida);
    document.body.classList.toggle("alarme-repetida", repetidas.length > 0);
    if (repetidas.length && navigator.vibrate) { try { navigator.vibrate([300, 150, 300]); } catch (e) {} }
    ecra.innerHTML = `
      ${repetidas.length ? `
      <div class="alarme-banner" role="alert">
        <strong>ATENÇÃO!</strong>
        <span>${(() => {
          const env = repetidas.filter((f) => f.avisos.some((a) => a.tipo === "repetida")).length, dup = repetidas.length - env;
          const partes = [];
          if (env) partes.push(env === 1 ? "Há uma fatura que JÁ FOI ENVIADA." : `Há ${env} faturas que JÁ FORAM ENVIADAS.`);
          if (dup) partes.push(dup === 1 ? "Há uma fatura REPETIDA neste lote." : `Há ${dup} faturas REPETIDAS neste lote.`);
          return partes.join(" ");
        })()}</span>
        <span>Veja abaixo e escolha o que fazer.</span>
      </div>` : ""}
      <h2>Resumo</h2>
      <p class="contador">${contagem(lote)}</p>
      <div class="grupos">
        ${grupos.map((g) => `
          <div class="grupo">
            <strong>${esc(g.fornecedor)}</strong>
            <span>${g.nif ? "NIF " + formataNif(g.nif) + " · " : ""}${plural(g.faturas.length, "fatura", "faturas")}</span>
          </div>`).join("")}
      </div>
      ${lote.faturas.map((f,i) => `<button class="ligacao" data-rever="${i}">Corrigir documento ${i+1} · ${esc(f.fornecedor)} · ${esc(dataPT(f.data))}</button>`).join("")}
      ${comAviso.map((f) => `
        <div class="aviso-fatura ${f.decisao === "enviar" ? "decidido" : ehRepetida(f) ? "repetida" : ""}" data-id="${f.id}">
          ${miniaturaDe(f)}
          <div>
            <p class="aviso-quem">${esc(f.fornecedor || "")}${f.numero ? " · " + esc(f.numero) : ""}</p>
            ${f.avisos.map((a) => `<p class="aviso-texto">${esc(a.texto)}</p>`).join("")}
            ${f.decisao === "enviar" ? `<p class="aviso-ok">✓ Vai seguir na mesma</p>` : `
            <div class="cam-botoes-lado">
              <button type="button" class="botao secundario" data-tirar="${f.id}">Tirar do lote</button>
              <button type="button" class="botao secundario" data-enviar="${f.id}">Enviar na mesma</button>
            </div>`}
          </div>
        </div>`).join("")}
      ${porDecidir.length ? `<p class="nota-lote">Decida os avisos acima antes de enviar.</p>` : ""}
      <button type="button" class="botao botao-enviar" id="enviar" ${porDecidir.length ? "disabled" : ""}>Enviar tudo</button>
      <button type="button" class="botao secundario" id="voltar-lote">Voltar</button>`;
    ecra.querySelectorAll("[data-tirar]").forEach((b) => b.addEventListener("click", async () => {
      lote.faturas = lote.faturas.filter((f) => f.id !== b.dataset.tirar);
      await gravarLote();
      mostrar(lote.faturas.length ? "resumo" : "inicio");
    }));
    ecra.querySelectorAll("[data-enviar]").forEach((b) => b.addEventListener("click", async () => {
      lote.faturas.find((f) => f.id === b.dataset.enviar).decisao = "enviar";
      await gravarLote();
      mostrar("resumo");
    }));
    ecra.querySelectorAll("[data-rever]").forEach(b => b.onclick = () => {
      lote.faturas[Number(b.dataset.rever)].rever = true;
      ir("preparar", true);
    });
    $("#enviar").addEventListener("click", (ev) => { ev.currentTarget.disabled = true; ir("envio", true); });
    $("#voltar-lote").addEventListener("click", () => ir("lote", true));
  };

  // ---------- Envio ----------
  const paraBase64 = (blob) => new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1]);
    r.onerror = () => falha(r.error);
    r.readAsDataURL(blob);
  });

  // Um envio de cada vez (um toque duplo em "Enviar" não pode mandar o mesmo e-mail duas vezes)
  let aEnviar = false;
  ECRAS.envio = function () {
    if (aEnviar) return;
    aEnviar = true;
    enviar().catch((e) => { console.error(e); erroEnvio("rede"); }).finally(() => { aEnviar = false; });
  };

  async function enviar() {
    const lote = estado.lote;
    if (!navigator.onLine) return erroEnvio("rede");
    carregarCom("A preparar os PDFs…");
    const pdfs = await PDF.construir(estado.firma, lote.faturas, (a, b) => carregarCom(`A preparar os PDFs… (${a} de ${b} faturas)`));
    const emails = PDF.dividirEmEmails(pdfs);
    window.__ultimoEnvio = { emails: emails.map((e) => e.pdfs.map((p) => ({ nome: p.nome, kb: Math.round(p.blob.size / 1024), nFaturas: p.nFaturas, paginas: p.paginas, fornecedor: p.fornecedor }))) };
    for (let i = 0; i < emails.length; i++) {
      carregarCom(emails.length > 1 ? `A enviar… e-mail ${i + 1} de ${emails.length} (${emails[i].fornecedor})` : "A enviar…");
      const anexos = [];
      for (const p of emails[i].pdfs) {
        anexos.push({ nome: p.nome, base64: await paraBase64(p.blob), fornecedor: p.fornecedor, nif: p.nif,
          nFaturas: p.nFaturas, paginas: p.paginas, datas: p.datas, total: p.total, faturas: p.faturas });
      }
      const r = await API.enviar(Object.assign(sessao(), {
        firma: { nome: estado.firma.nome, nif: estado.firma.nif },
        parte: emails[i].parte, totalPartes: emails[i].totalPartes, anexos
      }));
      if (!r.ok) return erroEnvio(r.erro, r.mensagem);
      if (r.mes != null) guardarMes(estado.firma.nif, r.mes, r.mesRef);
      estado.dataEnvio = r.envio || null;   // envio mensal: dia em que seguem para a contabilidade
      // este e-mail seguiu: estas faturas saem do telemóvel
      const ids = new Set(emails[i].pdfs.flatMap((p) => p.ids));
      lote.faturas = lote.faturas.filter((f) => !ids.has(f.id));
      await gravarLote();
    }
    await Armazem.apagar(lote.id);
    estado.lote = { id: lote.id, codigo: estado.codigo, firma: lote.firma, faturas: [], criado: Date.now() };
    estado.enviadas = pdfs.reduce((s, p) => s + p.nFaturas, 0);
    ir("enviado", true);
  }

  function erroEnvio(erro, mensagem) {
    if (erro === "acesso" || erro === "desativado") {
      return ecraAviso({ titulo: `Acesso desativado. Contacte a ${C.nomeCurto}.`, erro: true, contactos: true });
    }
    const n = estado.lote ? estado.lote.faturas.length : 0;
    const semRede = erro === "rede";
    window.__ultimoErroEnvio = erro;
    ecraAviso({
      icone: "aviso",
      titulo: semRede ? "Sem internet — as faturas ficam guardadas e pode enviar mais tarde" : "Envio não concluído, tente mais tarde",
      texto: `${plural(n, "fatura fica guardada", "faturas ficam guardadas")} neste telemóvel.`,
      botao: { texto: "Voltar ao início", acao: () => ir("inicio", true) }
    });
  }

  ECRAS.enviado = function () {
    ecra.innerHTML = `
      <div class="enviado">
        <div class="visto">✓</div>
        <h2>Enviado para a ${esc(C.nomeCurto)}</h2>
        <p class="enviado-firma">${esc(estado.firma.nome)}</p>
        <p>${plural(estado.enviadas || 0, "fatura enviada", "faturas enviadas")}.</p>
        ${estado.dataEnvio ? `<p class="data-envio">A contabilidade recebe-as no dia <strong>${diaEMes(estado.dataEnvio)}</strong>.</p>` : ""}
        ${faturasDoMes(estado.firma) != null ? `<p class="mes-contador">${textoMes(estado.firma)}</p>` : ""}
      </div>
      <button type="button" class="botao" id="mesma">Mesma firma, outras faturas</button>
      ${estado.firmas.length > 1 ? `<button type="button" class="botao secundario" id="outra-firma">Outra firma</button>` : ""}`;
    $("#mesma").addEventListener("click", () => ir("inicio", true));
    const o = $("#outra-firma");
    if (o) o.addEventListener("click", () => { estado.firma = null; ir("firmas", true); });
  };

  // Ganchos para os testes automáticos (só no modo de demonstração)
  if (API.modoDemo) {
    window.__vdfTeste = {
      estado,
      async adicionarFatura(blobs, extra) {
        const f = Object.assign({ id: novoId(), criada: Date.now(), paginas: [] }, extra || {});
        for (const b of blobs) {
          const bmp = await createImageBitmap(b);
          f.paginas.push({ blob: b, largura: bmp.width, altura: bmp.height, tipo: "fatura", kb: Math.round(b.size / 1024) });
        }
        estado.lote.faturas.push(f);
        await gravarLote();
      }
    };
  }

  // ---------- Como usar ----------
  const PASSOS = [
    "Ponha a fatura numa mesa, com boa luz. Os talões ficam melhor em cima de uma superfície escura.",
    "Carregue em Digitalizar fatura e aponte de cima. No Samsung Internet, escolha Tirar fotografia e use a câmara do telemóvel. Na digitalização automática, mantenha a folha parada até a foto ser tirada.",
    "Veja se ficou bem. Se for preciso, arraste os cantos. Para faturas com várias folhas, carregue em Mais uma página. Para outra fatura, carregue em Outra fatura.",
    "Carregue em Enviar tudo. Se faltarem dados, a contabilidade verifica a foto."
  ].map((t) => t.replace(/\bVDF\b/g, C.nomeCurto));

  ECRAS.comoUsar = function () {
    const primeiraVez = !ler("vdf_guia_visto");
    const k = cores();
    ecra.innerHTML = `
      <h2>Como usar</h2>
      <ol class="passos">
        ${PASSOS.map((t, i) => `
          <li class="passo">
            <div class="passo-desenho">${window.DESENHOS.svg(i, k)}</div>
            <div class="passo-texto"><span class="passo-numero">${i + 1}</span><p>${esc(t)}</p></div>
          </li>`).join("")}
      </ol>
      <div class="bloco-contactos">${blocoContactos(true)}
        ${podeMandarMensagem() ? `<button type="button" class="botao secundario botao-medio" id="ajude">Ajude-nos a melhorar</button>` : ""}</div>
      <button type="button" class="botao secundario" id="guia-pdf">Descarregar guia em PDF</button>
      <button type="button" class="botao" id="fechar-guia">${primeiraVez ? "Começar" : "Voltar"}</button>`;

    $("#guia-pdf").addEventListener("click", descarregarGuia);
    if ($("#ajude")) $("#ajude").addEventListener("click", () => ir("mensagem"));
    $("#fechar-guia").addEventListener("click", () => {
      if (primeiraVez) { guardar("vdf_guia_visto", true); depoisDoGuia(); }
      else history.back();
    });
  };

  // ---------- Guia em PDF (A4, uma página) ----------
  function svgParaPng(svg, largura) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const cv = document.createElement("canvas");
        cv.width = largura; cv.height = Math.round(largura * 170 / 280);
        const cx = cv.getContext("2d");
        cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
        cx.drawImage(img, 0, 0, cv.width, cv.height);
        resolve(cv.toDataURL("image/png"));
      };
      img.onerror = reject;
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    });
  }
  function hexRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

  async function descarregarGuia() {
    const botao = $("#guia-pdf");
    botao.disabled = true; botao.textContent = "A preparar…";
    try {
      if (!window.jspdf) await window.carregarScript("vendor/jspdf.umd.min.js");
      const { jsPDF } = window.jspdf;
      const k = cores();
      const doc = new jsPDF({ unit: "mm", format: "a4" });
      const W = 210, M = 16;

      doc.setFillColor(...hexRgb(k.primaria));
      doc.rect(0, 0, W, 30, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold"); doc.setFontSize(18);
      doc.text(C.nomeGabinete, M, 14);
      doc.setFont("helvetica", "normal"); doc.setFontSize(9);
      doc.text("by PNS Technology", M, 20);
      doc.setFontSize(13);
      doc.text(`${C.nomeApp} — Como usar`, M, 26.5);

      let y = 38;
      const altImg = 40, largImg = altImg * 280 / 170;
      for (let i = 0; i < PASSOS.length; i++) {
        const png = await svgParaPng(window.DESENHOS.svg(i, k), 560);
        doc.setDrawColor(...hexRgb(k.linha));
        doc.roundedRect(M, y, W - 2 * M, altImg + 8, 3, 3, "S");
        doc.addImage(png, "PNG", M + 4, y + 4, largImg, altImg);
        const xT = M + 4 + largImg + 8;
        doc.setFillColor(...hexRgb(k.primaria));
        doc.circle(xT + 5, y + 11, 5, "F");
        doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(13);
        doc.text(String(i + 1), xT + 5, y + 13.3, { align: "center" });
        doc.setTextColor(...hexRgb(k.texto)); doc.setFont("helvetica", "normal"); doc.setFontSize(13);
        const linhas = doc.splitTextToSize(PASSOS[i], W - M - 4 - (xT + 14));
        doc.text(linhas, xT + 14, y + 12, { lineHeightFactor: 1.35 });
        y += altImg + 8 + 6;
      }

      doc.setFont("helvetica", "bold"); doc.setFontSize(13);
      doc.text(`Contactos ${C.nomeCurto}`, M, y + 6);
      doc.setFont("helvetica", "normal"); doc.setFontSize(12);
      doc.text(`Telefone: ${C.telefone}     E-mail: ${C.email}`, M, y + 13);

      doc.setFontSize(9); doc.setTextColor(...hexRgb(k.suave));
      doc.text("© PNS Technology", W / 2, 289, { align: "center" });

      doc.save(`Guia ${C.nomeApp}.pdf`);
    } catch (e) {
      console.error(e);
      avisoNoEcra("Não foi possível criar o PDF. Tente outra vez.");
    }
    botao.disabled = false; botao.textContent = "Descarregar guia em PDF";
  }

  // ---------- Arranque ----------
  window.addEventListener("pageshow", e => {
    if (e.persisted && estado.tipo === "cliente" && !API.modoDemo) location.reload();
  });

  function lerCodigo() {
    const p = new URLSearchParams(location.search);
    const h = (location.hash || "").replace("#", "").trim().toUpperCase();
    let c = (p.get("c") || (/^[A-Z0-9]{8}$/.test(h) ? h : "")).trim().toUpperCase();
    if (c && /^[A-Z0-9]{8}$/.test(c)) guardar("vdf_codigo", c);
    else if (!c && !p.has("c") && (API.modoDemo || matchMedia("(display-mode: standalone)").matches || navigator.standalone)) c = ler("vdf_codigo") || "";   // aberto pelo ícone do ecrã principal (Android)
    return /^[A-Z0-9]{8}$/.test(c) ? c : null;
  }

  // Medição (link com &tempos=1): mostra no rodapé quanto demorou a abrir e o servidor.
  const VERSAO_APP = "vdf-scanner-v32-leitura-reforcada"; // reserva; o service worker indica a versão real
  const MEDIR = /[?&]tempos=1/.test(location.search);
  const TEMPOS = {};
  function mostrarTempos() {
    if (!MEDIR) return;
    const r = document.querySelector(".rodape");
    if (!r) return;
    let el = document.getElementById("tempos");
    if (!el) { el = document.createElement("p"); el.id = "tempos"; el.style.cssText = "font-size:15px;margin:6px 0 0"; r.appendChild(el); }
    el.textContent = `Abriu em ${TEMPOS.abriu != null ? (TEMPOS.abriu / 1000).toFixed(2) + " s" : "…"}` +
      ` · servidor: ${TEMPOS.servidor != null ? (TEMPOS.servidor / 1000).toFixed(2) + " s" : "…"}` +
      (TEMPOS.guardado ? " (abriu sem esperar pelo servidor)" : "");
  }
  async function validarMedindo(codigo) {
    const t = performance.now();
    try { return await API.validar(codigo); }
    finally { TEMPOS.servidor = performance.now() - t; mostrarTempos(); }
  }

  function entrou(firmas) {
    if (TEMPOS.abriu == null) { TEMPOS.abriu = performance.now(); setTimeout(mostrarTempos, 0); }
    estado.firmas = firmas || [];
    if (estado.tipo === "colaborador" && !estado.semRede) guardar("vdf_acesso_" + estado.codigo, { tipo: estado.tipo, nome: estado.nome, firmas: estado.firmas });
    if (!estado.firmas.length) {
      return ecraAviso({ titulo: "Ainda não tem firmas associadas", texto: `Contacte a ${C.nomeCurto}.`, contactos: true, erro: true });
    }
    if (!ler("vdf_guia_visto")) return ir("comoUsar", true);
    depoisDoGuia(true);
  }
  async function depoisDoGuia(substituir) {
    if (estado.firmas.length === 1) {
      estado.firma = estado.firmas[0];
      await carregarLote();
      return ir("inicio", substituir);
    }
    ir("firmas", substituir);
  }

  // Modo de demonstração sem link: escolher a pessoa para experimentar
  function ecraDemo() {
    const pessoas = [
      ["K7P2QX9M", "Maria Santos", "Cliente com 1 firma — entra logo"],
      ["R4T8WN2C", "João Ferreira", "Cliente com 3 firmas — escolhe a firma"],
      ["H9M3VK6P", "Ana Costa", "Colaboradora, todas as firmas — PIN 1234"],
      ["L2Q7ZD5X", "Rui Lopes", "Colaborador, 3 firmas — PIN 4321"],
      ["W6J8FT3R", "Sofia Pinto", "Colaboradora desativada"],
      ["D3S5XB8J", "Carlos Mendes", "Cliente desativado"]
    ];
    ecra.innerHTML = `<h2>Demonstração</h2>
      <p class="frase">Nada é enviado: as firmas são inventadas. Escolha quem quer ser:</p>
      <div class="lista-firmas">${pessoas.map(([c, n, d]) =>
        `<button type="button" class="botao secundario" data-c="${c}">${esc(n)}<small>${esc(d)}</small></button>`).join("")}</div>`;
    ecra.querySelectorAll("[data-c]").forEach((b) => b.addEventListener("click", () => {
      guardar("vdf_codigo", b.dataset.c); apagar("vdf_guia_visto"); arrancar();
    }));
  }
  function mudarPessoaDemo() {
    apagar("vdf_codigo");
    try { history.replaceState(null, "", location.pathname + location.search.replace(/([?&])c=[^&]*&?/, "$1").replace(/[?&]$/, "")); } catch (e) {}
    Object.assign(estado, { codigo: null, tipo: null, nome: null, firmas: [], firma: null, token: null, lote: null });
    mostrarBarraFirma();
    arrancar();
  }

  // versão no rodapé (para saber se o telemóvel já tem a app nova)
  let mostrarVersao = null;
  { const r = document.querySelector(".rodape"); if (r && !/versão/.test(r.textContent)) {
    const s = document.createElement("span"); s.id = "versao-app";
    s.textContent = " · versão " + VERSAO_APP;
    r.appendChild(s);
    mostrarVersao = (v) => { s.textContent = " · versão " + v; };
  } }

  if (API.modoDemo) {
    const r = document.querySelector(".rodape");
    const b = document.createElement("button");
    b.type = "button"; b.className = "ligacao"; b.id = "demo-pessoa";
    b.textContent = "Demonstração: mudar de pessoa";
    b.addEventListener("click", mudarPessoaDemo);
    r.prepend(b, document.createElement("br"));
  }

  async function arrancar() {
    aplicarMarca();
    ecraCarregar();

    const codigo = lerCodigo();
    if (!codigo && API.modoDemo) return ecraDemo();
    if (!codigo) {
      return ecraAviso({ icone: "ligacao", titulo: "Abra o link que recebeu", texto: `Para usar esta app, abra o link pessoal que a ${C.nomeCurto} lhe enviou.`, contactos: true });
    }
    estado.codigo = codigo;

    estado.token = null;
    const antigo = ler("vdf_acesso_" + codigo);
    if (antigo && antigo.tipo === "cliente") {
      apagar("vdf_acesso_" + codigo);
      apagar("vdf_sessao_" + codigo);
    }
    let r;
    try { r = await validarMedindo(codigo); }
    catch (e) {
      return ecraAviso({ titulo: "Sem ligação ao servidor", texto: "Ligue-se à internet para validar o acesso.", botao: { texto: "Tentar outra vez", acao: arrancar } });
    }
    if (!r.ok) {
      if (r.erro === "desativado") return ecraAviso({ titulo: `Acesso desativado. Contacte a ${C.nomeCurto}.`, erro: true, contactos: true });
      apagar("vdf_codigo");
      return ecraAviso({ titulo: "Link inválido", texto: `Este link não é válido. Contacte a ${C.nomeCurto}.`, erro: true, contactos: true });
    }
    estado.tipo = r.tipo;
    estado.nome = r.nome;

    if (r.tipo === "cliente") {
      if (API.modoDemo) return entrou(r.firmas);
      apagar("vdf_sessao_" + codigo);
      if (!r.precisaPin) return ecraAviso({ titulo: "A aguardar atualização do servidor", texto: "O acesso de clientes exige PIN. Contacte o gabinete.", contactos: true, botao: { texto: "Tentar outra vez", acao: arrancar } });
      return ir("pin", true);
    }

    // Colaborador: o PIN é pedido sempre que a app abre (como aos clientes)
    apagar("vdf_sessao_" + codigo);
    ir("pin", true);
  }

  // Atualizações: procura a versão nova ao abrir e sempre que a app volta ao ecrã;
  // quando chega, recarrega sozinha num ecrã seguro (nunca a meio de uma foto ou de um envio).
  try { if ("serviceWorker" in navigator && location.protocol === "https:") {
    const tinhaVersao = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register("sw.js").then((reg) => {
      const procurar = () => { reg.update().catch(() => {}); };
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") procurar(); });
      setInterval(procurar, 30 * 60 * 1000);
    }).catch(() => {});
    // o rodapé mostra a versão real do service worker ativo (assim não fica desatualizado)
    const pedirVersao = () => { const c = navigator.serviceWorker.controller; if (c) c.postMessage({ tipo: "versao" }); };
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (e.data && e.data.tipo === "versao" && e.data.versao && mostrarVersao) mostrarVersao(e.data.versao);
    });
    navigator.serviceWorker.addEventListener("controllerchange", pedirVersao);
    navigator.serviceWorker.ready.then(pedirVersao).catch(() => {});
    let recarregou = false;
    const SEGUROS = ["inicio", "firmas", "lote", "enviado", "comoUsar", "pin"];
    const recarregar = () => { if (!recarregou) { recarregou = true; location.reload(); } };
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!tinhaVersao) return;                  // primeira instalação: nada a recarregar
      if (SEGUROS.includes(estado.ecraAtual)) return recarregar();
      estado.atualizacaoPendente = recarregar;   // fica para o próximo ecrã seguro
    });
  } } catch (e) {}
  arrancar();
})();

/* =====================================================================
   LIGAÇÃO AO SERVIDOR
   Se CONFIG.servidor estiver vazio, usa dados de demonstração (fase 1).
   ===================================================================== */
// Carrega um ficheiro .js só quando é preciso (uma vez). Usado para as bibliotecas grandes.
window.carregarScript = (function () {
  const feitos = {};
  return function (src) {
    if (!feitos[src]) feitos[src] = new Promise((ok, falha) => {
      const s = document.createElement("script");
      s.src = src; s.async = true;
      s.onload = () => ok(); s.onerror = () => { delete feitos[src]; falha(new Error("não carregou " + src)); };
      document.head.appendChild(s);
    });
    return feitos[src];
  };
})();

(function () {
  "use strict";

  // ---------- Dados de demonstração ----------
  const FIRMAS_DEMO = [
    { cliente: "K7P2QX9M", nome: "Restaurante O Lagar, Lda", nif: "509123457" },
    { cliente: "R4T8WN2C", nome: "Padaria Ferreira & Filhos, Lda", nif: "510345670" },
    { cliente: "R4T8WN2C", nome: "Ferreira Imobiliária, Unipessoal Lda", nif: "514567899" },
    { cliente: "R4T8WN2C", nome: "João Manuel Ferreira (ENI)", nif: "505678128" },
    { cliente: "D3S5XB8J", nome: "Café Central, Lda", nif: "515987654" },
    { cliente: "X", nome: "Marisqueira do Porto, Lda", nif: "511234597" },
    { cliente: "X", nome: "Oficina Auto Lopes, Lda", nif: "508765439" },
    { cliente: "X", nome: "Talho Moderno, Lda", nif: "516789015" },
    { cliente: "X", nome: "Clínica Dentária Sorriso, Lda", nif: "502345616" },
    { cliente: "X", nome: "Construções Silva & Costa, SA", nif: "513456724" },
    { cliente: "X", nome: "Farmácia Nova, Lda", nif: "507654390" },
    { cliente: "X", nome: "Pastelaria Doce Lar, Lda", nif: "519876547" },
    { cliente: "X", nome: "Mercearia da Aldeia, Lda", nif: "503456780" },
    { cliente: "X", nome: "Transportes Rápidos, Lda", nif: "512765430" },
    { cliente: "X", nome: "Hotel Vista Rio, SA", nif: "501987657" }
  ];
  const PESSOAS_DEMO = {
    K7P2QX9M: { tipo: "cliente", nome: "Maria Santos", ativo: true },
    R4T8WN2C: { tipo: "cliente", nome: "João Ferreira", ativo: true },
    D3S5XB8J: { tipo: "cliente", nome: "Carlos Mendes", ativo: false },
    H9M3VK6P: { tipo: "colaborador", nome: "Ana Costa", pin: "1234", firmas: "Todas", ativo: true },
    L2Q7ZD5X: { tipo: "colaborador", nome: "Rui Lopes", pin: "4321", firmas: "511234597, 508765439, 516789015", ativo: true },
    W6J8FT3R: { tipo: "colaborador", nome: "Sofia Pinto", pin: "5555", firmas: "Todas", ativo: false }
  };

  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const semCliente = ({ nome, nif }) => ({ nome, nif });

  // faturas enviadas este mês, como o servidor conta
  const mesDemo = () => new Date().toISOString().slice(0, 7);
  function comMes(lista) {
    const d = lerDemo(), m = mesDemo();
    return lista.map((f) => Object.assign(f, { mes: d.faturas.filter((x) => x.firma === f.nif && String(x.enviada).startsWith(m)).length, mesRef: m }));
  }
  function firmasDe(codigo, p) {
    if (p.tipo === "cliente") return comMes(FIRMAS_DEMO.filter((f) => f.cliente === codigo).map(semCliente));
    if (String(p.firmas).trim().toLowerCase() === "todas") return comMes(FIRMAS_DEMO.map(semCliente));
    const lista = String(p.firmas).split(",").map((s) => s.trim());
    return comMes(FIRMAS_DEMO.filter((f) => lista.includes(f.nif)).map(semCliente));
  }

  const demo = {
    async validar(codigo) {
      await espera(400);
      const p = PESSOAS_DEMO[codigo];
      if (!p) return { ok: false, erro: "invalido" };
      if (!p.ativo) return { ok: false, erro: "desativado" };
      if (p.tipo === "colaborador") return { ok: true, tipo: "colaborador", nome: p.nome, precisaPin: true };
      return { ok: true, tipo: "cliente", nome: p.nome, firmas: firmasDe(codigo, p) };
    },
    async entrarComPin(codigo, pin) {
      await espera(400);
      const p = PESSOAS_DEMO[codigo];
      if (!p || p.tipo !== "colaborador") return { ok: false, erro: "invalido" };
      if (!p.ativo) return { ok: false, erro: "desativado" };
      if (p.pin !== pin) return { ok: false, erro: "pin" };
      return { ok: true, token: "demo-" + codigo, nome: p.nome, firmas: firmasDe(codigo, p) };
    },
    async entrarComToken(codigo, token) {
      await espera(200);
      const p = PESSOAS_DEMO[codigo];
      if (!p || !p.ativo || token !== "demo-" + codigo) return { ok: false, erro: "token" };
      return { ok: true, nome: p.nome, firmas: firmasDe(codigo, p) };
    }
  };

  // ---------- Estado do "servidor" de demonstração (guardado neste navegador) ----------
  const CHAVE_DEMO = "vdf_demo_servidor";
  function lerDemo() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(CHAVE_DEMO)); } catch (e) {}
    if (!d && memoriaDemo) d = JSON.parse(memoriaDemo);
    if (!d) {
      d = {
        // folha "Fornecedores" (a Distribuidora Alimentar Norte não está: é um fornecedor novo)
        fornecedores: { "503456780": "Supermercado Bom Preço", "504123459": "Cash & Carry Central, SA", "502987650": "Padaria Pão Quente, Lda" },
        // folha "Faturas" (histórico)
        faturas: [
          { firma: "509123457", nif: "503456780", numero: "FS 12/80001", enviada: "2026-11-15" },
          { firma: "509123457", nif: "504123459", numero: "FT CC/7001", enviada: "2026-11-15" },
          { firma: "509123457", nif: "502987650", numero: "", enviada: "2026-11-20" }
        ],
        emails: [],
        enviosPorDia: {}
      };
    }
    return d;
  }
  let memoriaDemo = null;
  const gravarDemo = (d) => { memoriaDemo = JSON.stringify(d); try { localStorage.setItem(CHAVE_DEMO, memoriaDemo); } catch (e) {} };
  const pessoaDemo = (codigo, token) => {
    const p = PESSOAS_DEMO[codigo];
    if (!p || !p.ativo) return null;
    if (p.tipo === "colaborador" && token !== "demo-" + codigo) return null;
    return p;
  };
  const LIMITE_DIA_FIRMA = 30;

  Object.assign(demo, {
    async fornecedores({ codigo, token, nifFirma }) {
      await espera(150);
      if (!pessoaDemo(codigo, token)) return { ok: false, erro: "acesso" };
      const d = lerDemo();
      const nifs = [...new Set(d.faturas.filter((f) => f.firma === nifFirma).map((f) => f.nif))];
      return { ok: true, usados: nifs.filter((n) => d.fornecedores[n]).map((n) => ({ nif: n, nome: d.fornecedores[n] })) };
    },
    async nomesFornecedores({ codigo, token, nifs }) {
      await espera(150);
      if (!pessoaDemo(codigo, token)) return { ok: false, erro: "acesso" };
      const d = lerDemo();
      const nomes = {};
      nifs.forEach((n) => { if (d.fornecedores[n]) nomes[n] = d.fornecedores[n]; });
      return { ok: true, nomes };
    },
    async gravarFornecedor({ codigo, token, nif, nome }) {
      await espera(150);
      if (!pessoaDemo(codigo, token)) return { ok: false, erro: "acesso" };
      const d = lerDemo();
      if (!d.fornecedores[nif]) d.fornecedores[nif] = nome;
      gravarDemo(d);
      return { ok: true };
    },
    async verificarRepetidas({ codigo, token, nifFirma, faturas }) {
      await espera(150);
      if (!pessoaDemo(codigo, token)) return { ok: false, erro: "acesso" };
      const d = lerDemo();
      const repetidas = [];
      faturas.forEach((f) => {
        const r = d.faturas.find((x) => x.nif === f.nif && x.numero && x.numero === f.numero);
        if (r) repetidas.push({ nif: f.nif, numero: f.numero, enviada: r.enviada, firma: r.firma });
      });
      return { ok: true, repetidas };
    },
    async enviar(dados) {
      await espera(300);
      if (!navigator.onLine) throw new Error("sem rede");
      let falha = null; try { falha = localStorage.getItem("vdf_demo_falha"); } catch (e) {}
      if (falha === "rede") throw new Error("sem rede");
      const p = pessoaDemo(dados.codigo, dados.token);
      if (!p) return { ok: false, erro: "acesso" };
      const d = lerDemo();
      const dia = new Date().toISOString().slice(0, 10);
      const chave = dia + "_" + dados.firma.nif;
      if (falha === "limite") return { ok: false, erro: "limite", mensagem: "Limite diário de e-mails atingido" };
      if ((d.enviosPorDia[chave] || 0) >= LIMITE_DIA_FIRMA) return { ok: false, erro: "limite", mensagem: "Limite de envios por dia desta firma" };
      d.enviosPorDia[chave] = (d.enviosPorDia[chave] || 0) + 1;
      const n = dados.anexos.reduce((s, a) => s + a.nFaturas, 0);
      d.emails.push({
        para: "contabilidade@vdf.pt (demonstração)",
        assunto: `${dados.firma.nome} - NIF ${dados.firma.nif} - ` +
          (new Set(dados.anexos.map((a) => a.nif || a.fornecedor)).size === 1
            ? `${dados.anexos[0].fornecedor}${dados.anexos[0].nif ? ` (NIF ${dados.anexos[0].nif})` : ""} - `
            : `${dados.anexos.length} fornecedores - `) +
          `${n} ${n === 1 ? "documento" : "documentos"} - ${dia}` + (dados.totalPartes > 1 ? ` (${dados.parte} de ${dados.totalPartes})` : ""),
        digitalizadoPor: p.nome,
        anexos: dados.anexos.map((a) => ({ nome: a.nome, kb: Math.round(a.base64.length * 0.75 / 1024), nFaturas: a.nFaturas, fornecedor: a.fornecedor })),
        parte: dados.parte, totalPartes: dados.totalPartes
      });
      // guarda os PDFs só na memória desta página (para os testes os poderem abrir)
      (window.__demoAnexos = window.__demoAnexos || []).push(...dados.anexos.map((a) => ({ nome: a.nome, base64: a.base64 })));
      dados.anexos.forEach((a) => a.faturas.forEach((f) => d.faturas.push({ firma: dados.firma.nif, nif: f.nif, numero: f.numero, enviada: dia })));
      gravarDemo(d);
      return { ok: true, mes: d.faturas.filter((x) => x.firma === dados.firma.nif && x.enviada.startsWith(mesDemo())).length, mesRef: mesDemo() };
    }
  });

  // mensagem ao escritório (demonstração: fica só na memória desta página)
  demo.mensagem = async function (d) {
    await espera(300);
    if (!pessoaDemo(d.codigo, d.token)) return { ok: false, erro: "acesso" };
    (window.__demoMensagens = window.__demoMensagens || []).push(d);
    return { ok: true };
  };

  // ---------- Servidor real (Google Apps Script) ----------
  // Pedidos em text/plain para evitar o "preflight" CORS do navegador.
  async function chamar(acao, dados) {
    const r = await fetch(window.CONFIG.servidor, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(Object.assign({ acao }, dados))
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }
  const real = {
    validar: (codigo) => chamar("validar", { codigo }),
    entrarComPin: (codigo, pin) => chamar("entrarComPin", { codigo, pin }),
    alterarPin: (codigo, token, pin, novoPin) => chamar("alterarPin", {codigo, token, pin, novoPin}),
    entrarComToken: (codigo, token) => chamar("entrarComToken", { codigo, token }),
    fornecedores: (d) => chamar("fornecedores", d),
    nomesFornecedores: (d) => chamar("nomesFornecedores", d),
    gravarFornecedor: (d) => chamar("gravarFornecedor", d),
    verificarRepetidas: (d) => chamar("verificarRepetidas", d),
    enviar: (d) => chamar("enviar", d),
    mensagem: (d) => chamar("mensagem", d)
  };

  window.API = window.CONFIG.servidor ? real : demo;
  window.API.modoDemo = !window.CONFIG.servidor;
})();

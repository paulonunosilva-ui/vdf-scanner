/* Um PDF por fatura (feito no telemóvel) e um e-mail por fornecedor (até 20 MB cada). */
(function () {
  "use strict";
  const LIMITE_EMAIL = 20 * 1024 * 1024;
  
  const semAcentos = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "");
  function parteNome(s) {
    return semAcentos(s).replace(/&/g, "e").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "Sem-nome";
  }
  const hoje = () => new Date().toISOString().slice(0, 10);
  const dataDe = (f) => f.data || (f.criada ? new Date(f.criada).toISOString().slice(0, 10) : hoje());

  // Agrupa as faturas por fornecedor (NIF; sem NIF, pelo nome)
  function agrupar(faturas) {
    const g = new Map();
    for (const f of faturas) {
      const chave = f.nif || "nome:" + (f.fornecedor || "Desconhecido");
      if (!g.has(chave)) g.set(chave, { nif: f.nif || "", fornecedor: f.fornecedor || "Desconhecido", faturas: [] });
      g.get(chave).faturas.push(f);
    }
    for (const grupo of g.values()) grupo.faturas.sort((a, b) => dataDe(a).localeCompare(dataDe(b)) || (a.criada - b.criada));
    return [...g.values()].sort((a, b) => a.fornecedor.localeCompare(b.fornecedor, "pt"));
  }

  const tamanhoFatura = (f) => f.paginas.reduce((s, p) => s + (p.blob ? p.blob.size : p.dados.byteLength), 0);

  async function fazerPdf(faturas) {
    if (!window.jspdf) await window.carregarScript("vendor/jspdf.umd.min.js");
    const { jsPDF } = window.jspdf;
    let doc = null;
    for (const f of faturas) {
      for (const p of f.paginas) {
        // Fatura: largura A4. Talão: 100 mm de largura. A altura segue a proporção da imagem.
        const w = p.tipo === "talao" ? 100 : 210;
        const h = Math.max(20, w * p.altura / p.largura);
        const fmt = [w, h];
        if (!doc) doc = new jsPDF({ unit: "mm", format: fmt, orientation: w > h ? "l" : "p", compress: true });
        else doc.addPage(fmt, w > h ? "l" : "p");
        const bytes = new Uint8Array(p.dados || await p.blob.arrayBuffer());
        doc.addImage(bytes, "JPEG", 0, 0, w, h, undefined, "NONE");
      }
    }
    return doc.output("blob");
  }

  // Constrói os PDFs: UM POR FATURA (as páginas da mesma fatura — "Mais uma página" — vão juntas).
  async function construir(firma, faturas, aoProgredir) {
    const grupos = agrupar(faturas);
    const pdfs = [];
    const usados = new Set();
    let feito = 0;
    for (const g of grupos) {
      for (const f of g.faturas) {
        const data = f.data || "sem-data";
        let base = `${parteNome(g.fornecedor)}_${data}${f.numero ? "_" + parteNome(f.numero) : ""}`;
        let nome = base + ".pdf", n = 2;
        while (usados.has(nome)) nome = `${base}_${n++}.pdf`;
        usados.add(nome);
        const blob = await fazerPdf([f]);
        pdfs.push({
          nome, blob, fornecedor: g.fornecedor, nif: g.nif,
          chaveFornecedor: g.nif || "nome:" + g.fornecedor,
          ids: [f.id],
          nFaturas: 1,
          paginas: f.paginas.length,
          datas: f.data ? [f.data] : [],
          total: typeof f.total === "number" ? f.total : null,
          faturas: [{ revisao: !!f.revisao, nif: f.nif || "", fornecedor: g.fornecedor, numero: f.numero || "", data: f.data || "", total: f.total ?? "", tipoDoc: f.tipoDoc || "" }]
        });
        feito++;
        aoProgredir && aoProgredir(feito, faturas.length);
      }
    }
    return pdfs;
  }

  // UM E-MAIL POR FORNECEDOR. Se os PDFs de um fornecedor passarem de 20 MB,
  // esse fornecedor vai em vários e-mails ("1 de 2", "2 de 2").
  // Devolve [{ pdfs, parte, totalPartes, fornecedor }]
  function dividirEmEmails(pdfs) {
    const porFornecedor = new Map();
    for (const p of pdfs) {
      const k = p.chaveFornecedor || p.nif || "nome:" + p.fornecedor;
      if (!porFornecedor.has(k)) porFornecedor.set(k, []);
      porFornecedor.get(k).push(p);
    }
    const emails = [];
    for (const lista of porFornecedor.values()) {
      const blocos = [[]];
      let soma = 0;
      for (const p of lista) {
        if (soma + p.blob.size > LIMITE_EMAIL && blocos.at(-1).length) { blocos.push([]); soma = 0; }
        blocos.at(-1).push(p); soma += p.blob.size;
      }
      blocos.forEach((b, i) => emails.push({ pdfs: b, parte: i + 1, totalPartes: blocos.length, fornecedor: lista[0].fornecedor }));
    }
    return emails;
  }

  window.PDF = { construir, dividirEmEmails, agrupar, LIMITE_EMAIL };
})();

/* PDFs por fornecedor (feitos no telemóvel) e divisão em e-mails de até 20 MB. */
(function () {
  "use strict";
  const LIMITE_EMAIL = 20 * 1024 * 1024;
  const LIMITE_PDF = 19 * 1024 * 1024;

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

  // Constrói os PDFs: um por fornecedor (dividido em partes se for enorme)
  async function construir(firma, faturas, aoProgredir) {
    const grupos = agrupar(faturas);
    const pdfs = [];
    let feito = 0;
    for (const g of grupos) {
      // dividir o fornecedor em blocos que caibam num e-mail
      const blocos = [[]];
      let soma = 0;
      for (const f of g.faturas) {
        const t = tamanhoFatura(f);
        if (soma + t > LIMITE_PDF && blocos.at(-1).length) { blocos.push([]); soma = 0; }
        blocos.at(-1).push(f); soma += t;
      }
      for (let i = 0; i < blocos.length; i++) {
        const b = blocos[i];
        const maisRecente = b.map(dataDe).sort().at(-1);
        const sufixo = blocos.length > 1 ? `_parte${i + 1}` : "";
        const nome = `${parteNome(firma.nome)}_${parteNome(g.fornecedor)}_${maisRecente}${sufixo}.pdf`;
        const blob = await fazerPdf(b);
        const totais = b.map((f) => f.total).filter((t) => typeof t === "number");
        pdfs.push({
          nome, blob, fornecedor: g.fornecedor, nif: g.nif,
          ids: b.map((f) => f.id),
          nFaturas: b.length,
          paginas: b.reduce((s, f) => s + f.paginas.length, 0),
          datas: [...new Set(b.map(dataDe))].sort(),
          total: totais.length === b.length ? Math.round(totais.reduce((s, t) => s + t, 0) * 100) / 100 : null,
          faturas: b.map((f) => ({ nif: f.nif || "", fornecedor: g.fornecedor, numero: f.numero || "", data: f.data || "", total: f.total ?? "" }))
        });
        feito += b.length;
        aoProgredir && aoProgredir(feito, faturas.length);
      }
    }
    return pdfs;
  }

  // Junta os PDFs em e-mails de até 20 MB
  function dividirEmEmails(pdfs) {
    const emails = [[]];
    let soma = 0;
    for (const p of pdfs) {
      if (soma + p.blob.size > LIMITE_EMAIL && emails.at(-1).length) { emails.push([]); soma = 0; }
      emails.at(-1).push(p); soma += p.blob.size;
    }
    return emails;
  }

  window.PDF = { construir, dividirEmEmails, agrupar, LIMITE_EMAIL };
})();

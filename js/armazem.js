/* Guarda os lotes de faturas no telemóvel (IndexedDB) até serem enviados.
   Cada página (imagem) é gravada uma só vez, na loja "paginas"; o lote guarda só os dados
   das faturas e os números das páginas. Assim, juntar uma foto grava só essa foto,
   e não todas as do lote outra vez (num telemóvel, isso ficava cada vez mais lento).
   As imagens são guardadas como ArrayBuffer (funciona em todos os navegadores). */
(function () {
  "use strict";
  const NOME = "vdf-scanner", LOJA = "lotes", PAGINAS = "paginas";
  let dbP = null;

  function abrir() {
    if (dbP) return dbP;
    dbP = new Promise((resolve, reject) => {
      let r;
      try { r = indexedDB.open(NOME, 2); } catch (e) { reject(e); return; }
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains(LOJA)) db.createObjectStore(LOJA, { keyPath: "id" });
        if (!db.objectStoreNames.contains(PAGINAS)) db.createObjectStore(PAGINAS, { keyPath: "id" });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return dbP;
  }
  // Uma transação sobre as duas lojas; fn recebe { lotes, paginas } e pode devolver uma promessa
  function transacao(modo, fn) {
    return abrir().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction([LOJA, PAGINAS], modo);
      let resultado;
      Promise.resolve(fn({ lotes: tx.objectStore(LOJA), paginas: tx.objectStore(PAGINAS) })).then((r) => { resultado = r; }, (e) => { try { tx.abort(); } catch (x) {} reject(e); });
      tx.oncomplete = () => resolve(resultado);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    }));
  }
  const req = (r) => new Promise((ok, falha) => { r.onsuccess = () => ok(r.result); r.onerror = () => falha(r.error); });

  const novoIdPagina = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2));
  const idsDe = (lote) => (lote && lote.faturas ? lote.faturas.flatMap((f) => f.paginas.map((p) => p.id).filter(Boolean)) : []);

  // Só os dados (sem imagens); páginas antigas guardadas dentro do lote ficam como estavam
  function semImagens(lote) {
    return JSON.parse(JSON.stringify(lote, (k, v) => (k === "blob" || k === "_promessa" || k === "dados" || k === "guardada" ? undefined : v)));
  }

  // Sem IndexedDB (páginas embutidas, modo privado antigo): guarda só em memória
  const memoria = new Map();
  let semIDB = false;
  async function usar(fnIDB, fnMem) {
    if (!semIDB) {
      try { await abrir(); } catch (e) { semIDB = true; }
    }
    return semIDB ? fnMem() : fnIDB();
  }

  async function gravar(lote) {
    lote.faturas.forEach((f) => f.paginas.forEach((p) => { if (!p.id) p.id = novoIdPagina(); }));
    // ler as imagens novas antes de abrir a transação (uma transação não pode esperar por isto)
    const novas = [];
    for (const f of lote.faturas) for (const p of f.paginas) {
      if (!p.guardada) novas.push({ p, dados: await p.blob.arrayBuffer() });
    }
    lote.gravado = Date.now();
    const c = semImagens(lote);
    return usar(() => transacao("readwrite", async (s) => {
      const antigo = await req(s.lotes.get(lote.id));
      novas.forEach((n) => s.paginas.put({ id: n.p.id, dados: n.dados }));
      s.lotes.put(c);
      const agora = new Set(idsDe(c));
      idsDe(antigo).forEach((id) => { if (!agora.has(id)) s.paginas.delete(id); });   // páginas apagadas ou enviadas
    }).then(() => { novas.forEach((n) => { n.p.guardada = true; }); }),
    () => { memoria.set(lote.id, Object.assign(c, { _paginas: lote.faturas.map((f) => f.paginas.map((p) => p.blob)) })); });
  }

  async function ler(id) {
    return usar(() => transacao("readonly", async (s) => {
      const lote = await req(s.lotes.get(id));
      if (!lote) return null;
      for (const f of lote.faturas) for (const p of f.paginas) {
        if (p.dados) { p.blob = new Blob([p.dados], { type: "image/jpeg" }); delete p.dados; continue; }  // formato antigo
        const r = await req(s.paginas.get(p.id));
        if (r) { p.blob = new Blob([r.dados], { type: "image/jpeg" }); p.guardada = true; }
      }
      lote.faturas.forEach((f) => { f.paginas = f.paginas.filter((p) => p.blob); });
      lote.faturas = lote.faturas.filter((f) => f.paginas.length);
      return lote;
    }), () => {
      const m = memoria.get(id);
      if (!m) return null;
      const lote = JSON.parse(JSON.stringify(m, (k, v) => (k === "_paginas" ? undefined : v)));
      lote.faturas.forEach((f, i) => f.paginas.forEach((p, j) => { p.blob = m._paginas[i][j]; }));
      return lote;
    });
  }

  function apagar(id) {
    return usar(() => transacao("readwrite", async (s) => {
      const antigo = await req(s.lotes.get(id));
      idsDe(antigo).forEach((pid) => s.paginas.delete(pid));
      s.lotes.delete(id);
    }), () => { memoria.delete(id); });
  }

  // Todos os lotes, só com os dados (sem imagens): chega para contar as faturas por enviar
  async function todos() {
    const r = await usar(() => transacao("readonly", (s) => req(s.lotes.getAll())), () => [...memoria.values()]);
    return (r || []).map((l) => JSON.parse(JSON.stringify(l, (k, v) => (k === "dados" || k === "_paginas" ? undefined : v))));
  }

  window.Armazem = { idLote: (codigo, nif) => codigo + "_" + nif, ler, gravar, apagar, todos };
})();

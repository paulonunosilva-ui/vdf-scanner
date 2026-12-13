/* Guarda os lotes de faturas no telemóvel (IndexedDB) até serem enviados.
   As imagens são guardadas como ArrayBuffer (funciona em todos os navegadores). */
(function () {
  "use strict";
  const NOME = "vdf-scanner", LOJA = "lotes";
  let dbP = null;

  function abrir() {
    if (dbP) return dbP;
    dbP = new Promise((resolve, reject) => {
      let r;
      try { r = indexedDB.open(NOME, 1); } catch (e) { reject(e); return; }
      r.onupgradeneeded = () => r.result.createObjectStore(LOJA, { keyPath: "id" });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return dbP;
  }
  function pedido(modo, fn) {
    return abrir().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(LOJA, modo);
      const r = fn(tx.objectStore(LOJA));
      tx.oncomplete = () => resolve(r && r.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    }));
  }

  // Converte as páginas (Blob) para ArrayBuffer antes de gravar
  async function paraGravar(lote) {
    const copia = JSON.parse(JSON.stringify(lote, (k, v) => (k === "blob" || k === "_promessa" ? undefined : v)));
    for (let i = 0; i < lote.faturas.length; i++) {
      for (let j = 0; j < lote.faturas[i].paginas.length; j++) {
        const p = lote.faturas[i].paginas[j];
        copia.faturas[i].paginas[j].dados = p.dados || (p.dados = await p.blob.arrayBuffer());
      }
    }
    return copia;
  }
  function depoisDeLer(lote) {
    if (!lote) return null;
    lote.faturas.forEach((f) => f.paginas.forEach((p) => { p.blob = new Blob([p.dados], { type: "image/jpeg" }); }));
    return lote;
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
  window.Armazem = {
    idLote: (codigo, nif) => codigo + "_" + nif,
    async ler(id) { return depoisDeLer(await usar(() => pedido("readonly", (s) => s.get(id)), () => memoria.get(id))); },
    async gravar(lote) {
      const c = await paraGravar(lote); lote.gravado = Date.now(); c.gravado = lote.gravado;
      return usar(() => pedido("readwrite", (s) => s.put(c)), () => { memoria.set(c.id, c); });
    },
    apagar(id) { return usar(() => pedido("readwrite", (s) => s.delete(id)), () => { memoria.delete(id); }); },
    async todos() { const r = await usar(() => pedido("readonly", (s) => s.getAll()), () => [...memoria.values()]); return (r || []).map(depoisDeLer); }
  };
})();

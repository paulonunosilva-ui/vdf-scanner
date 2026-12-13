/* Desenhos simples dos 4 passos do "Como usar".
   Devolvem SVG com cores explícitas (para poderem ir também para o PDF). */
(function () {
  "use strict";
  const VERDE = "#1E9E4A";

  function linhas(x, y, w, n, passo, cor) {
    let s = "";
    for (let i = 0; i < n; i++) {
      const lw = i % 3 === 2 ? w * 0.6 : w;
      s += `<rect x="${x}" y="${y + i * passo}" width="${lw}" height="4" rx="2" fill="${cor}"/>`;
    }
    return s;
  }

  const desenhos = [
    // 1 — Fatura numa mesa com boa luz; talão em superfície escura
    (c) => `
      <rect x="0" y="0" width="280" height="170" fill="none"/>
      <circle cx="40" cy="34" r="16" fill="#F2C94C"/>
      ${[0,45,90,135,180,225,270,315].map(a => {
        const r = a * Math.PI / 180;
        return `<line x1="${40 + Math.cos(r)*22}" y1="${34 + Math.sin(r)*22}" x2="${40 + Math.cos(r)*29}" y2="${34 + Math.sin(r)*29}" stroke="#F2C94C" stroke-width="4" stroke-linecap="round"/>`;
      }).join("")}
      <rect x="10" y="128" width="260" height="14" rx="4" fill="#C9A27A"/>
      <rect x="22" y="142" width="10" height="24" fill="#A88159"/>
      <rect x="248" y="142" width="10" height="24" fill="#A88159"/>
      <rect x="78" y="62" width="76" height="66" rx="3" fill="#fff" stroke="${c.linha}" stroke-width="2"/>
      ${linhas(86, 72, 58, 8, 7, "#B8C0C8")}
      <rect x="170" y="52" width="86" height="76" rx="6" fill="#2D2F33"/>
      <rect x="196" y="58" width="34" height="66" fill="#fff"/>
      ${linhas(200, 64, 26, 8, 7, "#B8C0C8")}`,

    // 2 — Telemóvel por cima da fatura, contorno verde
    (c) => `
      <rect x="10" y="140" width="260" height="14" rx="4" fill="#C9A27A"/>
      <rect x="96" y="104" width="88" height="36" fill="#fff" stroke="${c.linha}" stroke-width="2"/>
      <rect x="92" y="6" width="96" height="124" rx="14" fill="${c.primaria}"/>
      <rect x="98" y="16" width="84" height="104" rx="6" fill="#E9EDF1"/>
      <rect x="114" y="28" width="52" height="72" fill="#fff"/>
      ${linhas(120, 36, 40, 7, 8, "#B8C0C8")}
      <polygon points="112,26 168,26 168,102 112,102" fill="none" stroke="${VERDE}" stroke-width="3"/>
      ${[[112,26],[168,26],[168,102],[112,102]].map(([x,y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="${VERDE}"/>`).join("")}
      <circle cx="140" cy="111" r="5" fill="#fff"/>
      <path d="M212 60 l10 10 l20 -24" fill="none" stroke="${VERDE}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`,

    // 3 — Resultado com cantos para arrastar e as duas teclas
    (c) => `
      <rect x="92" y="4" width="96" height="162" rx="14" fill="${c.primaria}"/>
      <rect x="98" y="14" width="84" height="142" rx="6" fill="#F4F6F8"/>
      <rect x="112" y="22" width="56" height="70" fill="#fff" stroke="${c.linha}"/>
      ${linhas(118, 30, 44, 7, 8, "#9AA4AE")}
      ${[[112,22],[168,22],[168,92],[112,92]].map(([x,y]) => `<circle cx="${x}" cy="${y}" r="6" fill="#fff" stroke="${c.primaria}" stroke-width="3"/>`).join("")}
      <rect x="104" y="104" width="72" height="20" rx="5" fill="${c.primaria}"/>
      <rect x="114" y="112" width="52" height="4" rx="2" fill="#fff"/>
      <rect x="104" y="130" width="72" height="20" rx="5" fill="#fff" stroke="${c.primaria}" stroke-width="2"/>
      <rect x="114" y="138" width="52" height="4" rx="2" fill="${c.primaria}"/>
      <path d="M214 50 q20 10 6 34" fill="none" stroke="${c.suave}" stroke-width="3" stroke-dasharray="5 5"/>
      <path d="M218 80 l3 8 l7 -5" fill="none" stroke="${c.suave}" stroke-width="3" stroke-linecap="round"/>
      <rect x="204" y="96" width="44" height="54" rx="4" fill="#fff" stroke="${c.linha}" stroke-width="2"/>
      <rect x="198" y="102" width="44" height="54" rx="4" fill="#fff" stroke="${c.linha}" stroke-width="2"/>
      ${linhas(204, 110, 30, 5, 8, "#B8C0C8")}`,

    // 4 — Envelope a seguir para a VDF, com PDFs arrumados
    (c) => `
      ${[0,1,2].map(i => `
        <rect x="${30 + i*26}" y="${30 + i*14}" width="58" height="74" rx="4" fill="#fff" stroke="${c.linha}" stroke-width="2"/>
        <rect x="${30 + i*26}" y="${30 + i*14}" width="58" height="16" rx="4" fill="${c.destaque}"/>
        <text x="${59 + i*26}" y="${42 + i*14}" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="#fff">PDF</text>
        ${linhas(38 + i*26, 54 + i*14, 40, 5, 8, "#B8C0C8")}`).join("")}
      <path d="M150 90 h28" stroke="${c.suave}" stroke-width="4" stroke-linecap="round"/>
      <path d="M172 82 l8 8 l-8 8" fill="none" stroke="${c.suave}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="190" y="58" width="80" height="58" rx="6" fill="${c.primaria}"/>
      <path d="M190 62 l40 30 l40 -30" fill="none" stroke="#fff" stroke-width="3"/>
      <circle cx="252" cy="118" r="20" fill="${VERDE}"/>
      <path d="M242 118 l7 7 l13 -14" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`
  ];

  window.DESENHOS = {
    total: desenhos.length,
    svg(i, cores) {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 170" role="img" aria-hidden="true">${desenhos[i](cores)}</svg>`;
    }
  };
})();

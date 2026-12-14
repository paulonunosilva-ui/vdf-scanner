/* =====================================================================
   CONFIGURAÇÃO DO GABINETE
   ---------------------------------------------------------------------
   Tudo o que é da VDF está aqui. Para usar a app noutro gabinete de
   contabilidade, basta mudar este ficheiro (e o logotipo/ícones).
   ===================================================================== */
window.CONFIG = {
  // Nome que aparece no topo de todos os ecrãs
  nomeGabinete: "VDF Contabilidade & Fiscalidade",

  // Nome curto (ícone do ecrã principal, mensagens)
  nomeCurto: "PNS",

  // Nome da app
  nomeApp: "PNS Scanner",

  // Logotipo: caminho para um ficheiro PNG/SVG (ex.: "logotipo.png").
  // Deixe null para usar as iniciais (nomeCurto) num quadrado com a cor principal.
  logotipo: null,

  // Contactos (página "Como usar" e mensagens de erro)
  telefone: "+351 000 000 000",
  email: "geral@vdf.pt",

  // Frase do ecrã inicial
  fraseInicial:
    "Fotografe as faturas no dia em que as recebe. No fim do mês não há papéis perdidos nem corridas ao contabilista.",

  // Endereço do servidor (Google Apps Script publicado como aplicação web).
  // Deixe vazio ("") para usar os dados de demonstração.
  servidor: "https://script.google.com/macros/s/AKfycbz_I35gieCsxlDdSspYZ36zFYig0fhCn0DGBWl3kcBkQkuoQpXyHU1lzLAGrFvjMU7QLQ/exec",

  // Cores. "tema" escolhe uma das paletas abaixo; pode também
  // escrever as cores diretamente em "cores" (tem prioridade).
  tema: "azul",
  cores: null,

  temas: {
    azul:     { nome: "Azul institucional", primaria: "#1F3A5F", primariaEscura: "#152A45", destaque: "#C8963E", fundo: "#F4F6F8", superficie: "#FFFFFF", texto: "#1B1F24", suave: "#5B6673", linha: "#D5DBE1" },
    verde:    { nome: "Verde escuro",       primaria: "#1E5A46", primariaEscura: "#143F31", destaque: "#B8862B", fundo: "#F3F6F4", superficie: "#FFFFFF", texto: "#1A211E", suave: "#56645D", linha: "#D3DDD7" },
    bordeaux: { nome: "Bordeaux",           primaria: "#7A1F2B", primariaEscura: "#57151E", destaque: "#9A7B4F", fundo: "#F8F5F4", superficie: "#FFFFFF", texto: "#221A1B", suave: "#6A5D5F", linha: "#E2D8D8" },
    petroleo: { nome: "Azul petróleo",      primaria: "#0F5C6E", primariaEscura: "#0A414E", destaque: "#D97B29", fundo: "#F2F6F7", superficie: "#FFFFFF", texto: "#172124", suave: "#52666B", linha: "#D0DDE0" },
    grafite:  { nome: "Grafite e âmbar",    primaria: "#2B3036", primariaEscura: "#1C2024", destaque: "#E0A100", fundo: "#F5F5F3", superficie: "#FFFFFF", texto: "#1C1E21", suave: "#61666C", linha: "#DADBD8" }
  }
};

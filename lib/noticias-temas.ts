// Áreas, temas e formato das notícias da Newsletter, usados no servidor
// (lib/noticias.ts) e na tela (components/NewsletterView.tsx).
export type AreaDaNewsletter = "marketing" | "comex" | "financeiro";

export interface Tema {
  id: string;
  rotulo: string;
}

export const AREAS: { id: AreaDaNewsletter; rotulo: string; subtitulo: string; temas: Tema[] }[] = [
  {
    id: "marketing",
    rotulo: "Marketing digital",
    subtitulo: "As últimas notícias de marketing digital, direto dos portais.",
    temas: [
      { id: "redes", rotulo: "Redes sociais" },
      { id: "anuncios", rotulo: "Anúncios e tráfego" },
      { id: "ia", rotulo: "Inteligência artificial" },
      { id: "conteudo", rotulo: "SEO e conteúdo" },
      { id: "mercado", rotulo: "Mercado digital" },
    ],
  },
  {
    id: "comex",
    rotulo: "Comex",
    subtitulo: "As últimas notícias de comércio exterior, direto dos portais.",
    temas: [
      { id: "trocas", rotulo: "Importação e exportação" },
      { id: "logistica", rotulo: "Portos e logística" },
      { id: "aduana", rotulo: "Aduana e regras" },
      { id: "acordos", rotulo: "Tarifas e acordos" },
    ],
  },
  {
    id: "financeiro",
    rotulo: "Mercado financeiro",
    subtitulo: "As últimas notícias do mercado financeiro, direto dos portais.",
    temas: [
      { id: "bolsa", rotulo: "Bolsa e ações" },
      { id: "juros", rotulo: "Juros e inflação" },
      { id: "cambio", rotulo: "Dólar e câmbio" },
      { id: "investimentos", rotulo: "Investimentos" },
      { id: "economia", rotulo: "Economia" },
    ],
  },
];

export interface Noticia {
  link: string;
  titulo: string;
  resumo: string;
  fonte: string;
  publicadaEm: string; // ISO
  imagem: string | null;
  temas: string[];
}

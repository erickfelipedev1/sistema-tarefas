// Temas e formato das notícias da Newsletter, usados no servidor (lib/noticias.ts)
// e na tela (components/NewsletterView.tsx).
export type TemaDaNoticia = "redes" | "anuncios" | "ia" | "conteudo" | "mercado";

export const TEMAS: { id: TemaDaNoticia; rotulo: string }[] = [
  { id: "redes", rotulo: "Redes sociais" },
  { id: "anuncios", rotulo: "Anúncios e tráfego" },
  { id: "ia", rotulo: "Inteligência artificial" },
  { id: "conteudo", rotulo: "SEO e conteúdo" },
  { id: "mercado", rotulo: "Mercado digital" },
];

export interface Noticia {
  link: string;
  titulo: string;
  resumo: string;
  fonte: string;
  publicadaEm: string; // ISO
  imagem: string | null;
  temas: TemaDaNoticia[];
}

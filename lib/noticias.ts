import { unstable_cache } from "next/cache";
import { AREAS, type AreaDaNewsletter, type Noticia } from "./noticias-temas";

// Notícias da tela Newsletter (app/(app)/newsletter): marketing digital, comex e
// mercado financeiro, cada área com suas fontes e seus temas.
// Vêm dos feeds RSS públicos dos portais, lidos no servidor e guardados por 30
// minutos: não precisa de chave, de banco nem de rotina agendada. Da matéria só
// usamos título, um resumo curto e a capa; o texto completo abre no portal.

// Buscas do Google Notícias: cobrem o que sai nos portais que não têm feed.
const googleNoticias = (busca: string) =>
  `https://news.google.com/rss/search?q=${encodeURIComponent(`${busca} when:7d`)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;

// Portais que o Google traz em português, mas com notícia de outro país.
const FORA_DO_GOOGLE = /vietnam/i;

// especializada: só publica sobre a área, então tudo entra. Nas outras (notícia
// em geral), só entra o que bate com algum tema da área.
interface Fonte {
  nome: string;
  url: string;
  especializada?: boolean;
  agregador?: boolean;
}

const FONTES: Record<AreaDaNewsletter, Fonte[]> = {
  marketing: [
    { nome: "Meio & Mensagem", url: "https://www.meioemensagem.com.br/feed" },
    { nome: "Propmark", url: "https://propmark.com.br/feed/" },
    { nome: "Publicitários Criativos", url: "https://www.publicitarioscriativos.com/feed/" },
    { nome: "Adnews", url: "https://adnews.com.br/feed/" },
    { nome: "GKPB", url: "https://gkpb.com.br/feed/" },
    { nome: "Neil Patel", url: "https://neilpatel.com/br/feed/", especializada: true },
    { nome: "HubSpot", url: "https://br.hubspot.com/blog/marketing/rss.xml", especializada: true },
    { nome: "Google Notícias", url: googleNoticias('intitle:"marketing digital"'), agregador: true },
    {
      nome: "Google Notícias",
      url: googleNoticias('(intitle:Instagram OR intitle:TikTok OR intitle:"Google Ads" OR intitle:"Meta Ads" OR intitle:YouTube) (anunciantes OR marcas OR criadores)'),
      agregador: true,
    },
  ],
  comex: [
    { nome: "Comex do Brasil", url: "https://comexdobrasil.com/feed/", especializada: true },
    { nome: "BE News", url: "https://portalbenews.com.br/feed/" },
    { nome: "Valor Econômico", url: "https://pox.globo.com/rss/valor/" },
    {
      nome: "Google Notícias",
      url: googleNoticias('(intitle:"comércio exterior" OR intitle:comex OR intitle:importação OR intitle:exportação OR intitle:importações OR intitle:exportações)'),
      agregador: true,
    },
    {
      nome: "Google Notícias",
      url: googleNoticias('(intitle:"Porto de Santos" OR intitle:siscomex OR intitle:aduaneira OR intitle:alfândega OR intitle:"frete marítimo" OR intitle:contêineres)'),
      agregador: true,
    },
  ],
  financeiro: [
    { nome: "InfoMoney", url: "https://www.infomoney.com.br/feed/" },
    { nome: "Money Times", url: "https://www.moneytimes.com.br/feed/" },
    { nome: "Valor Econômico", url: "https://pox.globo.com/rss/valor/" },
    { nome: "Valor Investe", url: "https://pox.globo.com/rss/valorinveste/" },
    { nome: "Seu Dinheiro", url: "https://www.seudinheiro.com/feed/" },
    { nome: "Suno", url: "https://www.suno.com.br/noticias/feed/" },
    { nome: "G1 Economia", url: "https://g1.globo.com/rss/g1/economia/" },
    { nome: "Brazil Journal", url: "https://braziljournal.com/feed/" },
    {
      nome: "Google Notícias",
      url: googleNoticias("(intitle:Ibovespa OR intitle:dólar OR intitle:Selic OR intitle:Copom)"),
      agregador: true,
    },
  ],
};

// Tema (ids de AREAS) → palavras, sem acento e em minúsculas. \b evita que "ia"
// case com "criativo".
const PALAVRAS: Record<AreaDaNewsletter, Record<string, RegExp>> = {
  marketing: {
    redes: /\b(redes? socia(l|is)|social media|instagram|tiktok|linkedin|youtube|whatsapp|facebook|threads|pinterest|reels?|shorts|influenciador(es|as?)?|creators?|criador(es|as?)? de conteudo|influencia digital|kwai)\b/,
    anuncios: /\b(google ads|meta ads|tiktok ads|anuncios?|anunciantes?|trafego pago|midia (paga|digital|programatica)|programatica|retail media|adtech|performance|publicidade digital|ctv|cpc|roas|cookies)\b/,
    ia: /\b(ia|inteligencia artificial|chatgpt|openai|gemini|claude|llms?|rag|agentes? de ia|ia generativa|copilot)\b/,
    conteudo: /\b(seo|geo|aeo|marketing de conteudo|inbound|e-?mail marketing|newsletters?|blogs?|copywriting|landing pages?|trafego organico|palavras?-chave|mecanismos? de busca)\b/,
    mercado: /\b(marketing digital|marketing de influencia|e-?commerce|comercio eletronico|social commerce|live commerce|martech|crm|iab|plataformas? digita(l|is)|transformacao digital|big techs?|meta|google)\b/,
  },
  comex: {
    trocas: /\b(importac(ao|oes)|exportac(ao|oes)|importador(es|as?)?|exportador(es|as?)?|exporta(m|r|va)?|importa(m|r)|comercio exterior|comex|balanca comercial|embarques?)\b/,
    logistica: /\b(portos? d[eo]|portuari[oa]s?|terminal de conteineres|conteiner(es)?|containers?|navios?|cabotagem|antaq|frete (maritimo|aereo|internacional)|armador(es)?|carga aerea|transporte maritimo|hidrovias?|porto seco)\b/,
    aduana: /\b(aduan(a|eir[oa]s?)|alfandega|siscomex|duimp|despach(o|ante)s? aduaneir[oa]s?|desembaraco|drawback|receita federal apreende|antidumping|secex|camex|gecex|ncm|ex-tarifario|recinto alfandegado)\b/,
    acordos: /\b(tarifac(o|os)|tarifas? (de importacao|sobre|dos eua|de trump)|sobretaxas?|mercosul|uniao europeia|acordo comercial|acordos comerciais|livre comercio|omc|guerra comercial|barreiras? comercia(l|is)|salvaguardas?)\b/,
  },
  financeiro: {
    bolsa: /\b(ibovespa|b3|bolsas?(?! (para|de estudos?|de pesquisa|familia|de mestrado|de doutorado))|ac(ao|oes)(?! (judicia|civi|trabalhista|penal|penais|na justica|no stf))|dividendos?|jcp|ipo|wall street|nasdaq|s&p 500|dow jones|acionistas?|[a-z]{4}(3|4|5|6|11))\b/,
    juros: /\b(selic|copom|juros|inflacao|ipca|igp-?m|fed|fomc|bce|banco central|politica monetaria|di futuro)\b/,
    cambio: /\b(dolar|euro|cambio|cambial|ptax|real se (valoriza|desvaloriza)|iene|libra esterlina)\b/,
    investimentos: /\b(investimentos?|investidor(es|as?)?|renda fixa|tesouro (direto|selic|ipca|prefixado)|cdbs?|lcis?|lcas?|debentures?|cris?|cras?|fiis?|fundos?|etfs?|bitcoin|criptomoedas?|cripto|carteira recomendada)\b/,
    economia: /\b(pib|deficit|superavit|fiscal|orcamento|arrecadacao|imposto de renda|reforma tributaria|desemprego|fazenda|economia|recessao|credito|petroleo)\b/,
  },
};

// Notícia de fonte especializada que não bateu com nenhum tema.
const TEMA_PADRAO: Record<AreaDaNewsletter, string> = { marketing: "mercado", comex: "trocas", financeiro: "economia" };

const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function temasDe(area: AreaDaNewsletter, texto: string): string[] {
  const t = semAcento(texto);
  const temas = AREAS.find((a) => a.id === area)!.temas;
  return temas.map((x) => x.id).filter((id) => PALAVRAS[area][id].test(t));
}

const ENTIDADES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»",
};

function decodificar(t: string): string {
  return t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (tudo, e: string) => {
    if (e[0] === "#") {
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    }
    return ENTIDADES[e.toLowerCase()] ?? tudo;
  });
}

function campo(item: string, nome: string): string {
  const m = item.match(new RegExp(`<${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</${nome}>`, "i"));
  if (!m) return "";
  // O CDATA pode cobrir só uma parte do campo (feeds da Globo).
  const semCdata = m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  return (semCdata === m[1] ? decodificar(m[1]) : semCdata).trim();
}

// HTML vira texto puro. A tela mostra como texto, nunca como HTML.
function paraTexto(html: string): string {
  return decodificar(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function encurtar(t: string, max: number): string {
  if (t.length <= max) return t;
  return `${t.slice(0, t.lastIndexOf(" ", max)).replace(/[\s.,;:–—-]+$/, "")}…`;
}

const soHttps = (url: string | undefined) => {
  const u = decodificar(url ?? "").trim();
  return /^https:\/\//i.test(u) ? u : null;
};

function imagemDe(item: string): string | null {
  const midia = item.match(/<(?:media:content|media:thumbnail|enclosure)\b[^>]*\burl="([^"]+)"[^>]*>/i);
  if (midia && !/type="(?:video|audio)/i.test(midia[0])) {
    const u = soHttps(midia[1]);
    if (u) return u;
  }
  const corpo = campo(item, "content:encoded") || campo(item, "description");
  return soHttps(corpo.match(/<img\b[^>]*\bsrc="([^"]+)"/i)?.[1]);
}

function lerFeed(xml: string, fonte: Fonte, area: AreaDaNewsletter): Noticia[] {
  return (xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? []).flatMap((item) => {
    const link = campo(item, "link");
    const data = new Date(campo(item, "pubDate"));
    let titulo = paraTexto(campo(item, "title"));
    if (!titulo || !/^https?:\/\//i.test(link) || Number.isNaN(data.getTime())) return [];

    let nome = fonte.nome;
    let resumo = paraTexto(campo(item, "description")).replace(/\s*(The post .*|O post .* (apareceu|foi publicado) .*)$/i, "");
    if (fonte.agregador) {
      // O Google põe " - Nome do portal" no fim do título, e o resumo dele é
      // só o título repetido.
      nome = paraTexto(campo(item, "source")) || nome;
      if (FORA_DO_GOOGLE.test(nome)) return [];
      if (titulo.endsWith(` - ${nome}`)) titulo = titulo.slice(0, -nome.length - 3);
      resumo = "";
    }

    // A Suno começa o resumo repetindo o título.
    if (resumo.startsWith(titulo)) resumo = resumo.slice(titulo.length).trim();

    // Portal geral: vale o título. No resumo, uma palavra solta ("ação" na
    // Justiça, "exportação" de passagem) traria notícia de outro assunto.
    const temas = temasDe(area, area === "marketing" || fonte.especializada ? `${titulo} ${resumo}` : titulo);
    if (temas.length === 0) {
      if (!fonte.especializada) return [];
      temas.push(TEMA_PADRAO[area]);
    }
    return [{
      link,
      titulo,
      resumo: encurtar(resumo, 180),
      fonte: nome,
      publicadaEm: data.toISOString(),
      imagem: fonte.agregador ? null : imagemDe(item),
      temas,
    }];
  });
}

async function buscarFonte(fonte: Fonte, area: AreaDaNewsletter): Promise<Noticia[]> {
  const r = await fetch(fonte.url, {
    cache: "no-store", // quem guarda é o unstable_cache, já com tudo lido
    signal: AbortSignal.timeout(8000),
    headers: { "user-agent": "Mozilla/5.0 (compatible; RSSReader/1.0)" },
  });
  if (!r.ok) throw new Error(`${fonte.nome}: HTTP ${r.status}`);
  return lerFeed(await r.text(), fonte, area);
}

const MAX_DIAS = 30;
const MAX_NOTICIAS = 120;

async function montar(area: AreaDaNewsletter): Promise<{ noticias: Noticia[]; buscadoEm: string }> {
  const respostas = await Promise.allSettled(FONTES[area].map((f) => buscarFonte(f, area)));
  respostas.forEach((r) => {
    if (r.status === "rejected") console.error("[newsletter]", r.reason);
  });
  // Nenhuma fonte respondeu: erro, pra não guardar uma lista vazia por 30 min.
  if (respostas.every((r) => r.status === "rejected")) throw new Error("Nenhuma fonte de notícias respondeu");

  const agora = Date.now();
  const vistos = new Set<string>();
  const noticias = respostas
    .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .filter((n) => {
      const t = Date.parse(n.publicadaEm);
      return t <= agora + 3_600_000 && agora - t < MAX_DIAS * 86_400_000;
    })
    // A mesma matéria pode vir do portal e do Google Notícias: fica a do
    // portal, que tem resumo e capa.
    .sort((a, b) => Number(!a.resumo) - Number(!b.resumo))
    .filter((n) => {
      const chave = semAcento(n.titulo).replace(/[^a-z0-9]+/g, " ").trim();
      if (vistos.has(chave)) return false;
      vistos.add(chave);
      return true;
    })
    .sort((a, b) => b.publicadaEm.localeCompare(a.publicadaEm))
    .slice(0, MAX_NOTICIAS);
  return { noticias, buscadoEm: new Date(agora).toISOString() };
}

// Cada área tem o próprio cache (o argumento entra na chave).
export const buscarNoticias = unstable_cache(montar, ["noticias-da-newsletter-v4"], { revalidate: 1800 });

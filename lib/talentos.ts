// Banco de Talentos (migration 0137): candidatos, currículos e avaliação
// breve. Só quem tem profiles.ve_talentos acessa; quem garante isso é o banco
// (RLS na tabela e no bucket), a tela só esconde o menu. Funções puras.
export const BUCKET_DOS_CURRICULOS = "curriculos";
export const MAX_CURRICULOS = 5;
export const LIMITE_DO_CURRICULO = 10 * 1024 * 1024;

// Os formatos aceitos são os mesmos do bucket. O tipo sai da extensão: nem
// todo navegador informa o tipo de arquivo do Word.
const TIPOS: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
export const ACEITA_CURRICULO = Object.keys(TIPOS)
  .map((e) => `.${e}`)
  .join(",");

export function tipoDoCurriculo(nome: string): string | null {
  return TIPOS[nome.split(".").pop()?.toLowerCase() ?? ""] ?? null;
}

export type EtapaDoTalento = "novo" | "em_analise" | "entrevista" | "aprovado" | "contratado" | "nao_selecionado";

export const ETAPAS: Record<EtapaDoTalento, { rotulo: string; tom: "neutral" | "brand" | "success" | "warning" | "danger" }> = {
  novo: { rotulo: "Novo", tom: "neutral" },
  em_analise: { rotulo: "Em análise", tom: "warning" },
  entrevista: { rotulo: "Entrevista", tom: "brand" },
  aprovado: { rotulo: "Aprovado", tom: "success" },
  contratado: { rotulo: "Contratado", tom: "success" },
  nao_selecionado: { rotulo: "Não selecionado", tom: "danger" },
};
export const ORDEM_DAS_ETAPAS = Object.keys(ETAPAS) as EtapaDoTalento[];

export interface Curriculo {
  path: string;
  name: string;
  size: number;
  type: string;
}

export interface Talento {
  id: string;
  nome: string;
  vaga: string;
  email: string;
  telefone: string;
  link: string;
  etapa: EtapaDoTalento;
  nota: number | null;
  avaliacao: string;
  avaliado_por: string | null;
  avaliado_em: string | null;
  curriculos: Curriculo[];
  created_at: string;
  updated_at: string;
}

export function normalizarTalento(linha: unknown): Talento {
  const t = linha as Talento;
  return { ...t, curriculos: Array.isArray(t.curriculos) ? t.curriculos : [] };
}

// "linkedin.com/in/ana" vira "https://linkedin.com/in/ana". Devolve null se
// não dá um endereço http(s) válido (o banco recusa qualquer outro).
export function normalizarLink(texto: string): string | null {
  const limpo = texto.trim();
  if (!limpo) return "";
  // Outro esquema (javascript:, data:...) não passa; "site.com:8080" é porta.
  if (!/^https?:\/\//i.test(limpo) && /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(limpo)) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(limpo) ? limpo : `https://${limpo}`);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname.includes(".")) return null;
    const endereco = url.toString();
    // O mesmo limite do banco (acento no endereço aumenta o tamanho).
    return endereco.length <= 500 ? endereco : null;
  } catch {
    return null;
  }
}

// Link do WhatsApp pra um telefone do Brasil (com ou sem o 55; fixo também
// pode ter WhatsApp) ou de fora, com "+" e o código do país. Null se o número
// não parece completo.
export function linkDoWhatsApp(telefone: string): string | null {
  if (telefone.trim().startsWith("+")) {
    const comPais = telefone.replace(/\D/g, "");
    return comPais.length >= 10 && comPais.length <= 15 ? `https://wa.me/${comPais}` : null;
  }
  const numeros = telefone.replace(/\D/g, "").replace(/^0+/, "");
  if (numeros.length === 10 || numeros.length === 11) return `https://wa.me/55${numeros}`;
  if ((numeros.length === 12 || numeros.length === 13) && numeros.startsWith("55")) return `https://wa.me/${numeros}`;
  return null;
}

function semAcento(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

export type OrdemDosTalentos = "recentes" | "nota" | "nome";

export function filtrarTalentos(
  talentos: Talento[],
  { busca, etapa, ordem }: { busca: string; etapa: EtapaDoTalento | ""; ordem: OrdemDosTalentos }
): Talento[] {
  const palavras = semAcento(busca).split(/\s+/).filter(Boolean);
  const achados = talentos.filter((t) => {
    if (etapa && t.etapa !== etapa) return false;
    const texto = semAcento([t.nome, t.vaga, t.email, t.telefone, t.avaliacao].join(" "));
    return palavras.every((p) => texto.includes(p));
  });
  const maisRecente = (a: Talento, b: Talento) => b.created_at.localeCompare(a.created_at);
  return achados.sort((a, b) => {
    if (ordem === "nome") return a.nome.localeCompare(b.nome, "pt-BR");
    if (ordem === "nota") return (b.nota ?? 0) - (a.nota ?? 0) || maisRecente(a, b);
    return maisRecente(a, b);
  });
}

// Conversão entre texto simples (markdown básico, do jeito que o assistente
// escreve) e os blocos do editor da Wiki (BlockNote, coluna pages.content).
//
// Suportado nos dois sentidos: títulos (#, ##, ###), listas com marcador (-),
// listas numeradas (1.), itens com caixinha (- [ ] / - [x]), citação (>),
// parágrafos, **negrito** e [texto](link). O resto (imagens, tabelas, arquivos,
// código...) o assistente só consegue LER, como um marcador entre colchetes, e
// nunca é reescrito por ele (ver podeSubstituir).

type Bloco = {
  id?: string;
  type?: string;
  props?: Record<string, unknown>;
  content?: unknown;
  children?: unknown[];
};

type Inline = { type?: string; text?: string; href?: string; content?: Inline[]; styles?: Record<string, unknown> };

const TIPOS_REESCREVEVEIS = new Set(["paragraph", "heading", "bulletListItem", "numberedListItem", "checkListItem", "quote"]);

function id() {
  return crypto.randomUUID();
}

// ---------------------------------------------------------------- texto -> blocos
function inline(texto: string): Inline[] {
  const saida: Inline[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  let ultimo = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto))) {
    if (m.index > ultimo) saida.push({ type: "text", text: texto.slice(ultimo, m.index), styles: {} });
    if (m[1] !== undefined) saida.push({ type: "text", text: m[1], styles: { bold: true } });
    else saida.push({ type: "link", href: m[3], content: [{ type: "text", text: m[2], styles: {} }] });
    ultimo = m.index + m[0].length;
  }
  if (ultimo < texto.length) saida.push({ type: "text", text: texto.slice(ultimo), styles: {} });
  return saida;
}

export function markdownParaBlocos(texto: string): Bloco[] {
  const blocos: Bloco[] = [];
  for (const bruta of texto.replace(/\r\n?/g, "\n").split("\n")) {
    const linha = bruta.replace(/\s+$/, "");
    if (!linha.trim()) continue; // linha em branco só separa
    let m: RegExpMatchArray | null;
    if ((m = linha.match(/^(#{1,3})\s+(.*)$/))) {
      blocos.push({ id: id(), type: "heading", props: { level: m[1].length }, content: inline(m[2]) });
    } else if ((m = linha.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/))) {
      blocos.push({ id: id(), type: "checkListItem", props: { checked: m[1].toLowerCase() === "x" }, content: inline(m[2]) });
    } else if ((m = linha.match(/^\s*[-*]\s+(.*)$/))) {
      blocos.push({ id: id(), type: "bulletListItem", content: inline(m[1]) });
    } else if ((m = linha.match(/^\s*\d+[.)]\s+(.*)$/))) {
      blocos.push({ id: id(), type: "numberedListItem", content: inline(m[1]) });
    } else if ((m = linha.match(/^>\s?(.*)$/))) {
      blocos.push({ id: id(), type: "quote", content: inline(m[1]) });
    } else {
      blocos.push({ id: id(), type: "paragraph", content: inline(linha.trim()) });
    }
  }
  return blocos;
}

// ---------------------------------------------------------------- blocos -> texto
function textoInline(conteudo: unknown): string {
  if (typeof conteudo === "string") return conteudo;
  if (!Array.isArray(conteudo)) return "";
  return (conteudo as Inline[])
    .map((i) => {
      if (i.type === "link") return `[${textoInline(i.content)}](${i.href ?? ""})`;
      const t = i.text ?? "";
      if (!i.styles?.bold || !t.trim()) return t;
      const [, antes, meio, depois] = t.match(/^(\s*)([\s\S]*?)(\s*)$/) as RegExpMatchArray;
      return `${antes}**${meio}**${depois}`;
    })
    .join("");
}

function celulasDaTabela(conteudo: unknown): string[] {
  const linhas = (conteudo as { rows?: { cells?: unknown[] }[] } | null)?.rows;
  if (!Array.isArray(linhas)) return [];
  return linhas.map((l) => `| ${(l.cells ?? []).map((c) => textoInline((c as { content?: unknown })?.content ?? c).replace(/\|/g, "/")).join(" | ")} |`);
}

function linhasDoBloco(b: Bloco, nivel: number, contador: { n: number }): string[] {
  const recuo = "  ".repeat(nivel);
  const t = textoInline(b.content);
  let linha: string[];
  switch (b.type) {
    case "heading":
      linha = [`${"#".repeat(Math.min(3, Number(b.props?.level) || 1))} ${t}`];
      break;
    case "bulletListItem":
      linha = [`${recuo}- ${t}`];
      break;
    case "numberedListItem":
      linha = [`${recuo}${contador.n}. ${t}`];
      break;
    case "checkListItem":
      linha = [`${recuo}- [${b.props?.checked ? "x" : " "}] ${t}`];
      break;
    case "quote":
      linha = [`> ${t}`];
      break;
    case "paragraph":
      linha = [t];
      break;
    case "table":
      linha = celulasDaTabela(b.content);
      break;
    case "image":
      linha = [`[imagem${b.props?.caption ? `: ${String(b.props.caption)}` : ""}]`];
      break;
    case "video":
    case "audio":
    case "file":
      linha = [`[${b.type}${b.props?.name ? `: ${String(b.props.name)}` : ""}]`];
      break;
    default:
      linha = [t || `[bloco ${b.type ?? "desconhecido"}]`];
  }
  const filhos = Array.isArray(b.children) ? (b.children as Bloco[]) : [];
  if (filhos.length) linha.push(...blocosParaLinhas(filhos, nivel + 1));
  return linha;
}

function blocosParaLinhas(blocos: Bloco[], nivel: number): string[] {
  const saida: string[] = [];
  const contador = { n: 0 };
  for (const b of blocos) {
    contador.n = b.type === "numberedListItem" ? contador.n + 1 : 0;
    saida.push(...linhasDoBloco(b, nivel, contador));
  }
  return saida;
}

export function blocosParaMarkdown(blocos: unknown): string {
  if (!Array.isArray(blocos)) return "";
  return blocosParaLinhas(blocos as Bloco[], 0).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Só dá pra trocar o conteúdo inteiro se nada se perderia: só blocos que o
 * assistente sabe escrever e sem blocos aninhados. */
export function podeSubstituir(blocos: unknown): boolean {
  if (!Array.isArray(blocos)) return true;
  const padrao = (k: string, v: unknown) => v == null || v === "default" || v === "left" || k === "level" || k === "checked";
  // O texto tem que sobreviver à ida e volta: sem estilo além de negrito (e não
  // dentro de link), sem quebra de linha dentro do bloco e só link http(s)
  // simples (sem ")" no endereço).
  const linkSimples = /^https?:\/\/[^)\s]+$/;
  const inlineSimples = (i: Inline, dentroDeLink: boolean): boolean => {
    if (!Object.entries(i.styles ?? {}).every(([k, v]) => !v || (k === "bold" && !dentroDeLink))) return false;
    if (typeof i.text === "string" && i.text.includes("\n")) return false;
    if (i.type === "link") {
      if (!linkSimples.test(i.href ?? "")) return false;
      return (i.content ?? []).every((c) => inlineSimples(c, true));
    }
    return (i.content ?? []).every((c) => inlineSimples(c, dentroDeLink));
  };
  // Parágrafo vazio (espaçamento) some ao regravar.
  const vazio = (b: Bloco) =>
    b.type === "paragraph" &&
    (!Array.isArray(b.content) || b.content.length === 0 || (b.content as Inline[]).every((i) => i.type !== "link" && !(i.text ?? "").trim()));
  return (blocos as Bloco[]).every(
    (b) =>
      (!b.type || TIPOS_REESCREVEVEIS.has(b.type)) &&
      (!Array.isArray(b.children) || b.children.length === 0) &&
      Object.entries(b.props ?? {}).every(([k, v]) => padrao(k, v)) &&
      (typeof b.content !== "string" || !b.content.includes("\n")) &&
      (!Array.isArray(b.content) || (b.content as Inline[]).every((i) => inlineSimples(i, false))) &&
      !vazio(b)
  );
}

import type { SupabaseClient } from "@supabase/supabase-js";
import { MENCAO_TODOS, nomeParaMencao, pessoaAtiva, semAcento, type PessoaMencionavel } from "@/lib/mencoes";

// Pessoas nas ferramentas do assistente (MCP): vários responsáveis numa
// tarefa e menção "@Nome" nos comentários. Só quem está na equipe entra.

const EU = ["eu", "mim", "minha", "eu mesmo", "eu mesma", "me"];

export async function carregarEquipe(admin: SupabaseClient): Promise<PessoaMencionavel[]> {
  const { data } = await admin.from("profiles").select("id, name, username, ativo").order("name", { ascending: true });
  return ((data ?? []) as PessoaMencionavel[]).filter(pessoaAtiva);
}

function chave(texto: string) {
  return semAcento(texto.normalize("NFC")).trim().replace(/\s+/g, " ");
}

// Acha uma pessoa: primeiro pelo nome, usuário ou primeiro nome exatos; só
// depois por um pedaço.
function acharPessoas(termo: string, equipe: PessoaMencionavel[]): PessoaMencionavel[] {
  const t = chave(termo.replace(/^@/, ""));
  if (!t) return [];
  const exatas = equipe.filter((p) => {
    const nome = chave(p.name ?? "");
    return nome === t || chave(p.username ?? "") === t || nome.split(" ")[0] === t;
  });
  if (exatas.length) return exatas;
  return equipe.filter((p) => chave(p.name ?? "").includes(t) || chave(p.username ?? "").includes(t));
}

// "Gabriel, Emilly e eu" → os ids. Erro se algum nome não bate com ninguém ou
// bate com mais de uma pessoa (nada é gravado pela metade).
export async function resolverResponsaveis(
  admin: SupabaseClient,
  profileId: string,
  texto: string | undefined
): Promise<{ ok: true; ids: string[]; nomes: string[] } | { ok: false; erro: string }> {
  const partes = (texto ?? "")
    .split(/[,;+&]|\s+e\s+/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (partes.length === 0) return { ok: true, ids: [], nomes: [] };

  const equipe = await carregarEquipe(admin);
  const ids = new Set<string>();
  for (const parte of partes) {
    if (EU.includes(parte.toLowerCase())) {
      ids.add(profileId);
      continue;
    }
    const achadas = acharPessoas(parte, equipe);
    if (achadas.length === 0) return { ok: false, erro: `Não achei ninguém chamado "${parte}" no time.` };
    if (achadas.length > 1) {
      const lista = achadas.map((p) => `"${nomeParaMencao(p)}"`).join(", ");
      return { ok: false, erro: `Mais de uma pessoa bate com "${parte}": ${lista}. Seja mais específico.` };
    }
    ids.add(achadas[0].id);
  }
  const lista = Array.from(ids);
  return { ok: true, ids: lista, nomes: lista.map((id) => nomeParaMencao(equipe.find((p) => p.id === id) ?? { name: null, username: null })) };
}

function escapar(texto: string) {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Transforma os "@" do comentário em menções de verdade: "@gabriel" vira
// "@Gabriel Luiz" (é o nome inteiro que a tela destaca) e o id entra na lista
// que gera o aviso. "mencionar" são pessoas que o pedido citou: se não estão
// escritas no texto, entram no começo.
export function prepararMencoes(
  texto: string,
  equipe: PessoaMencionavel[],
  mencionar: string[] = []
): { ok: true; texto: string; ids: string[]; nomes: string[]; desconhecidas: string[] } | { ok: false; erro: string } {
  // Cada jeito de escrever → a pessoa. Começo do nome ("@Ana", "@Ana Clara")
  // só vale se for de uma pessoa só.
  const apelidos = new Map<string, PessoaMencionavel | "todos">();
  const primeiros = new Map<string, PessoaMencionavel[]>();
  for (const p of equipe) {
    const palavras = chave(p.name ?? "").split(" ").filter(Boolean);
    palavras.forEach((_, i) => {
      const comeco = palavras.slice(0, i + 1).join(" ");
      primeiros.set(comeco, [...(primeiros.get(comeco) ?? []), p]);
    });
  }
  primeiros.forEach((pessoas, primeiro) => {
    if (pessoas.length === 1) apelidos.set(primeiro, pessoas[0]);
  });
  for (const p of equipe) {
    for (const forma of [p.username, p.name]) if (forma?.trim()) apelidos.set(chave(forma), p);
  }
  apelidos.set(chave(MENCAO_TODOS.name ?? "todos"), "todos");

  const ids = new Set<string>();
  const marcar = (alvo: PessoaMencionavel | "todos") => {
    if (alvo === "todos") equipe.forEach((p) => ids.add(p.id));
    else ids.add(alvo.id);
    return alvo === "todos" ? "Todos" : nomeParaMencao(alvo);
  };

  // A busca é feita sem acento (mesmo tamanho do texto normalizado).
  const original = texto.normalize("NFC");
  const sem = semAcento(original);
  const base = sem.length === original.length ? sem : original.toLowerCase();
  const formas = Array.from(apelidos.keys())
    .sort((a, b) => b.length - a.length)
    .map(escapar)
    .join("|");
  const regex = new RegExp(`(?<![\\p{L}\\p{N}])@(${formas})(?![\\p{L}\\p{N}])`, "giu");
  let final = "";
  let fim = 0;
  for (const m of Array.from(base.matchAll(regex))) {
    const alvo = apelidos.get(m[1].toLowerCase());
    if (!alvo) continue;
    final += `${original.slice(fim, m.index)}@${marcar(alvo)}`;
    fim = (m.index ?? 0) + m[0].length;
  }
  final += original.slice(fim);

  const noComeco: string[] = [];
  for (const termo of mencionar.map((t) => t.trim()).filter(Boolean)) {
    const t = chave(termo.replace(/^@/, ""));
    const achadas = t === "todos" ? [] : acharPessoas(t, equipe);
    if (t !== "todos" && achadas.length !== 1) {
      return {
        ok: false,
        erro: achadas.length
          ? `Mais de uma pessoa bate com "${termo}": ${achadas.map((p) => `"${nomeParaMencao(p)}"`).join(", ")}. Seja mais específico.`
          : `Não achei ninguém chamado "${termo}" no time pra marcar.`,
      };
    }
    const alvo = t === "todos" ? "todos" : achadas[0];
    const jaEstava = alvo === "todos" ? /@Todos(?![\p{L}\p{N}])/u.test(final) : ids.has(alvo.id);
    const nome = marcar(alvo);
    if (!jaEstava) noComeco.push(`@${nome}`);
  }
  if (noComeco.length) final = `${noComeco.join(" ")} ${final}`;

  // "@" que sobrou sem pessoa (e-mail não conta).
  const conhecidos = Array.from(ids).map((id) => nomeParaMencao(equipe.find((p) => p.id === id)!));
  let resto = final;
  for (const nome of [...conhecidos, "Todos"].sort((a, b) => b.length - a.length)) {
    resto = resto.replace(new RegExp(`@${escapar(nome)}`, "giu"), "");
  }
  const desconhecidas = Array.from(resto.matchAll(/(?<![\p{L}\p{N}])@[\p{L}\p{N}._-]+/gu), (m) => m[0]);

  return { ok: true, texto: final, ids: Array.from(ids).slice(0, 20), nomes: conhecidos, desconhecidas };
}

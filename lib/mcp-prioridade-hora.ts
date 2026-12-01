import type { SupabaseClient } from "@supabase/supabase-js";

// Prioridade e horário das tarefas pelo MCP. No d.hub a prioridade é uma
// etiqueta (ALTA, MÉDIA ou BAIXA) e o horário é "começa às" (start_time) e
// "termina às" (due_time), os mesmos campos da tela.
export type Prioridade = "alta" | "media" | "baixa";

export const PRIORIDADES: Record<Prioridade, { nome: string; cor: string }> = {
  alta: { nome: "ALTA", cor: "red" },
  media: { nome: "MÉDIA", cor: "orange" },
  baixa: { nome: "BAIXA", cor: "lime" },
};

function semAcento(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();
}

// "alta", "Média", "urgente"... → a prioridade; "remover" → null; outra coisa → undefined.
export function lerPrioridade(texto: string): Prioridade | null | undefined {
  const t = semAcento(texto);
  if (["remover", "nenhuma", "sem prioridade", ""].includes(t)) return null;
  if (t === "alta" || t === "urgente") return "alta";
  if (t === "media" || t === "normal") return "media";
  if (t === "baixa") return "baixa";
  return undefined;
}

// "9", "9h", "9h30", "09:00", "14:30" → "HH:MM"; "remover" → null; inválido → undefined.
export function lerHora(texto: string): string | null | undefined {
  const t = semAcento(texto);
  if (["remover", "nenhuma", "sem hora", ""].includes(t)) return null;
  const m = t.match(/^(\d{1,2})(?:(?::|h)(\d{2})?)?$/);
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (h > 23 || min > 59) return undefined;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

// Deixa a tarefa só com a prioridade escolhida (ou sem nenhuma), sem mexer nas
// outras etiquetas dela. Cria a etiqueta da prioridade se ainda não existir.
export async function definirPrioridade(
  admin: SupabaseClient,
  taskId: string,
  prioridade: Prioridade | null
): Promise<string | null> {
  const { data: catalogo, error } = await admin.from("task_labels").select("id, name");
  if (error) return "Não consegui ler as etiquetas.";
  const idsDasPrioridades: Record<string, string> = {};
  for (const l of catalogo ?? []) {
    const chave = semAcento(l.name as string);
    if (chave === "alta" || chave === "media" || chave === "baixa") idsDasPrioridades[chave] = l.id as string;
  }

  let escolhida: string | null = null;
  if (prioridade) {
    escolhida = idsDasPrioridades[prioridade] ?? null;
    if (!escolhida) {
      const { data: criada, error: erroCriar } = await admin
        .from("task_labels")
        .insert({ name: PRIORIDADES[prioridade].nome, color: PRIORIDADES[prioridade].cor })
        .select("id")
        .single();
      if (erroCriar || !criada) return "Não consegui criar a etiqueta da prioridade.";
      escolhida = criada.id as string;
    }
  }

  const outras = Object.values(idsDasPrioridades).filter((id) => id !== escolhida);
  if (outras.length) {
    const { error: erroTirar } = await admin.from("task_label_links").delete().eq("task_id", taskId).in("label_id", outras);
    if (erroTirar) return "Não consegui tirar a prioridade anterior.";
  }
  if (escolhida) {
    const { error: erroPor } = await admin
      .from("task_label_links")
      .upsert({ task_id: taskId, label_id: escolhida }, { onConflict: "task_id,label_id", ignoreDuplicates: true });
    if (erroPor) return "Não consegui pôr a prioridade.";
  }
  return null;
}

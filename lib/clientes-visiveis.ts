import type { SupabaseClient } from "@supabase/supabase-js";
import type { Project } from "@/lib/types";

// Quais clientes aparecem na lista e no menu (pedido da Emilly). A liderança
// (ve_tudo) vê todos; os demais, os clientes em que são responsáveis ou têm
// tarefa. Quem criou um cliente ainda sem responsável também o vê. É só o que
// a tela mostra: o acesso no banco não muda. Arquivados (migration 0139) saem
// do menu e ficam numa aba da lista.
type ClienteBasico = Pick<Project, "created_by" | "responsible_id" | "responsible_ids">;

export function souDoCliente(cliente: ClienteBasico, userId: string | null | undefined): boolean {
  if (!userId) return false;
  const responsaveis = cliente.responsible_ids ?? [];
  if (responsaveis.includes(userId) || cliente.responsible_id === userId) return true;
  return responsaveis.length === 0 && !cliente.responsible_id && cliente.created_by === userId;
}

export const estaArquivado = (cliente: Pick<Project, "arquivado_em">) => !!cliente.arquivado_em;

// Todos os clientes que a pessoa vê, inclusive os arquivados.
export async function carregarClientesVisiveis(
  supabase: SupabaseClient,
  userId: string,
  verTudo: boolean,
  ordem: { coluna: "name" | "created_at"; crescente: boolean }
): Promise<Project[]> {
  const consulta = supabase.from("projects").select("*").order(ordem.coluna, { ascending: ordem.crescente });
  if (verTudo) return ((await consulta).data ?? []) as Project[];

  const [{ data: clientes }, { data: tarefas }] = await Promise.all([
    consulta,
    supabase
      .from("tasks")
      .select("project_id")
      .or(`created_by.eq.${userId},assigned_to.cs.{${userId}}`)
      .not("project_id", "is", null),
  ]);
  const comTarefa = new Set((tarefas ?? []).map((t) => t.project_id as string));
  return ((clientes ?? []) as Project[]).filter((c) => comTarefa.has(c.id) || souDoCliente(c, userId));
}

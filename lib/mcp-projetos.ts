import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolverResponsaveis } from "@/lib/mcp-pessoas";
import { mensagemDeErro, perfilDoContexto, resolverProjeto, urlDoApp, type ContextoFerramenta } from "@/lib/mcp-server-helpers";
import { STATUS_DO_SUBPROJETO } from "@/lib/subprojetos";

// Criar um projeto de um cliente (aba "Projetos", migration 0083) pelo
// assistente, com os mesmos campos da janela "Novo projeto"
// (components/projetos/ProjetosDoCliente.tsx). Não cria cliente.

const DATA = /^\d{4}-\d{2}-\d{2}$/;

// "2026-02-31" passa no formato mas não existe.
const dataExiste = (d: string) => {
  const x = new Date(`${d}T12:00:00Z`);
  return !Number.isNaN(x.getTime()) && x.toISOString().slice(0, 10) === d;
};

const erro = (text: string) => ({ isError: true, content: [{ type: "text" as const, text }] });

export function registrarFerramentasDeProjetos(server: McpServer) {
  server.registerTool(
    "now_criar_projeto_do_cliente",
    {
      title: "Criar projeto de um cliente",
      description: `Cria um projeto DENTRO de um cliente que já existe (aba "Projetos" do cliente: uma frente de trabalho como "Site novo" ou "Campanha de Natal", que agrupa tarefas). NÃO cria cliente: se o cliente não existir, avise a pessoa.

Depois de criado, use now_criar_tarefa com "projeto" = cliente e "projeto_do_cliente" = nome do projeto pra pôr tarefas nele.

Args:
  - cliente (string, obrigatório): nome do cliente (ou parte dele). Veja os nomes com now_listar_projetos.
  - nome (string, obrigatório): nome do projeto, até 80 letras.
  - descricao (string, opcional): objetivo, escopo, links.
  - status (string, opcional): "nao_iniciado", "ativo" (em andamento, padrão), "pausado" ou "concluido".
  - responsavel (string, opcional): quem responde pelo projeto. Várias pessoas separadas por vírgula; a primeira é a principal. Aceita "eu"/"mim".
  - data_inicio (string, opcional): AAAA-MM-DD.
  - data_entrega (string, opcional): AAAA-MM-DD.

Retorna: confirmação e o link da aba Projetos do cliente.`,
      inputSchema: {
        cliente: z.string().min(1).max(200),
        nome: z.string().trim().min(1, "Dê um nome ao projeto.").max(80),
        descricao: z.string().max(4000).optional(),
        status: z.enum(["nao_iniciado", "ativo", "pausado", "concluido"]).optional(),
        responsavel: z.string().max(200).optional(),
        data_inicio: z.string().regex(DATA, "Use AAAA-MM-DD").optional(),
        data_entrega: z.string().regex(DATA, "Use AAAA-MM-DD").optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ cliente, nome, descricao, status, responsavel, data_inicio, data_entrega }, extra) => {
      try {
        const perfil = perfilDoContexto(extra as ContextoFerramenta);
        const admin = createAdminClient();

        const resol = await resolverProjeto(admin, perfil.profileId, cliente);
        if (!resol.ok) return erro(resol.erro);
        if (!resol.projeto) return erro("Diga de qual cliente é o projeto.");

        for (const d of [data_inicio, data_entrega]) {
          if (d && !dataExiste(d)) return erro(`Data inválida: "${d}". Use AAAA-MM-DD.`);
        }
        if (data_inicio && data_entrega && data_inicio > data_entrega) return erro("O início não pode ser depois da entrega.");

        const resp = await resolverResponsaveis(admin, perfil.profileId, responsavel);
        if (!resp.ok) return erro(resp.erro);
        if (resp.ids.length > 20) return erro("No máximo 20 responsáveis.");

        // Pedido repetido não vira projeto em dobro.
        const { data: existentes, error: erroDaLista } = await admin
          .from("subprojects")
          .select("name")
          .eq("project_id", resol.projeto.id);
        if (erroDaLista) return erro("Os projetos do cliente não estão disponíveis agora.");
        const repetido = (existentes ?? []).find((s) => String(s.name).toLowerCase() === nome.toLowerCase());
        if (repetido) return erro(`${resol.projeto.name} já tem um projeto chamado "${repetido.name}". Nada foi criado.`);

        const { data: pessoa } = await admin.from("profiles").select("name, username").eq("id", perfil.profileId).maybeSingle();
        const autor = String(pessoa?.name || pessoa?.username || "").slice(0, 70);

        const { error } = await admin.from("subprojects").insert({
          project_id: resol.projeto.id,
          name: nome,
          description: descricao?.trim() || null,
          status: status ?? "ativo",
          // O principal é o primeiro da lista (migration 0120).
          responsible_id: resp.ids[0] ?? null,
          responsible_ids: resp.ids,
          start_date: data_inicio ?? null,
          due_date: data_entrega ?? null,
          created_by: perfil.profileId,
          created_by_label: autor ? `${autor} (via IA)` : "via IA",
        });
        if (error) return erro(`Não deu pra criar o projeto. ${error.message}`);

        const linhas = [
          `Projeto "${nome}" criado em ${resol.projeto.name}.`,
          `Status: ${STATUS_DO_SUBPROJETO[status ?? "ativo"].label}`,
          resp.nomes.length ? `Responsáveis: ${resp.nomes.join(", ")}` : null,
          data_inicio || data_entrega ? `Período: ${data_inicio ?? "sem início"} → ${data_entrega ?? "sem entrega"}` : null,
          `Link: ${urlDoApp(`/projetos/${resol.projeto.id}?aba=projetos`)}`,
        ];
        return { content: [{ type: "text" as const, text: linhas.filter(Boolean).join("\n") }] };
      } catch (e) {
        return erro(mensagemDeErro(e));
      }
    }
  );
}

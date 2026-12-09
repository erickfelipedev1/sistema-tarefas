import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { mensagemDeErro, perfilDoContexto, urlDoApp, type ContextoFerramenta } from "@/lib/mcp-server-helpers";

// Pedido de alteração no d.hub (menu Atualizações → Pedidos, migration 0088),
// criado pelo assistente em nome da pessoa. Pelo servidor o gatilho do banco não
// decide o status (não há "pessoa logada"), então as mesmas regras da tela estão
// aqui: pedido de quem aprova (profiles.aprova_pedidos_dhub) já nasce aprovado,
// o dos outros fica aguardando. O sininho de quem aprova/faz o banco avisa.

const erro = (text: string) => ({ isError: true, content: [{ type: "text" as const, text }] });

export function registrarFerramentasDePedidos(server: McpServer) {
  server.registerTool(
    "now_criar_pedido_de_alteracao",
    {
      title: "Criar pedido de alteração no d.hub",
      description: `Cria um pedido de alteração NO PRÓPRIO d.hub (uma mudança, correção ou melhoria no sistema), na aba Pedidos de Atualizações, em nome da pessoa. Não serve pra tarefas de clientes: pra isso use now_criar_tarefa.

Se a pessoa for quem aprova pedidos, o pedido já nasce aprovado e vai pra quem faz; senão fica aguardando aprovação. Quem decide é avisado no sininho. Descreva o problema ou a vontade, o que deveria acontecer e, se houver, um exemplo concreto (data, tela, tarefa).

Args:
  - titulo (string, obrigatório): resumo curto, até 160 letras.
  - descricao (string, opcional): detalhes, até 5000 letras. Não dá pra anexar imagens por aqui.

Retorna: confirmação, o status do pedido e o link da aba.`,
      inputSchema: {
        titulo: z.string().trim().min(1, "Dê um título ao pedido.").max(160),
        descricao: z.string().max(5000).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ titulo, descricao }, extra) => {
      try {
        const perfil = perfilDoContexto(extra as ContextoFerramenta);
        const admin = createAdminClient();

        // Pedido repetido não vira dois.
        const { data: recentes } = await admin
          .from("dhub_pedidos")
          .select("titulo, status")
          .eq("created_by", perfil.profileId)
          .gt("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
        const repetido = (recentes ?? []).find(
          (p) => String(p.titulo).trim().toLowerCase() === titulo.toLowerCase() && p.status !== "recusado"
        );
        if (repetido) return erro(`Já existe um pedido seu de hoje chamado "${repetido.titulo}". Nada foi criado.`);

        const { data: pessoa } = await admin
          .from("profiles")
          .select("name, username, aprova_pedidos_dhub")
          .eq("id", perfil.profileId)
          .maybeSingle();
        const aprova = pessoa?.aprova_pedidos_dhub === true;
        const nome = String(pessoa?.name || pessoa?.username || perfil.nome || "").trim();
        const agora = new Date().toISOString();

        const { error } = await admin.from("dhub_pedidos").insert({
          titulo,
          descricao: descricao?.trim() || null,
          created_by: perfil.profileId,
          created_by_label: `${nome} (via IA)`.slice(0, 80),
          status: aprova ? "aprovado" : "aguardando",
          ...(aprova ? { decidido_por: perfil.profileId, decidido_em: agora } : {}),
        });
        if (error) return erro(`Não deu pra criar o pedido. ${error.message}`);

        return {
          content: [
            {
              type: "text" as const,
              text: `Pedido "${titulo}" criado em seu nome. ${aprova ? "Já está aprovado e foi pra quem faz." : "Aguarda a aprovação."}\nLink: ${urlDoApp("/atualizacoes?aba=pedidos")}`,
            },
          ],
        };
      } catch (e) {
        return erro(mensagemDeErro(e));
      }
    }
  );
}

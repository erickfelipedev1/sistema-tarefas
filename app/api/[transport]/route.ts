import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { linkDoArquivo } from "@/lib/arquivos";
import { z } from "zod";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { createAdminClient } from "@/lib/supabase/admin";
import { avisarTarefaParaResponsaveis } from "@/lib/push";
import { verificarTokenPessoal } from "@/lib/mcp-tokens";
import { registrarFerramentasDeLeitura } from "@/lib/mcp-leitura";
import { registrarFerramentasDoCalendario } from "@/lib/mcp-calendario";
import { registrarFerramentasDeProjetos } from "@/lib/mcp-projetos";
import { registrarFerramentasDaWiki } from "@/lib/mcp-wiki";
import { registrarFerramentasDePedidos } from "@/lib/mcp-pedidos";
import { definirPrioridade, lerHora, lerPrioridade, PRIORIDADES } from "@/lib/mcp-prioridade-hora";
import { carregarEquipe, prepararMencoes, resolverResponsaveis } from "@/lib/mcp-pessoas";
import { avisarComentarioNoCelular, avisarMencoesNoCelular } from "@/lib/push";
import { podeVerTudo } from "@/lib/permissions";
import {
  resolverProjeto,
  resolverResponsavel,
  proximaPosicao,
  encontrarTarefasPorTitulo,
  projetosVisiveis,
  tarefaEhVisivel,
  urlDoApp,
  STATUS_LABEL,
  hojeEmSP,
  mensagemDeErro,
  perfilDoContexto,
  resolverSubprojeto,
  type ContextoFerramenta,
} from "@/lib/mcp-server-helpers";
import type { ChecklistItem, TaskAttachment, TaskComment, TaskHourEntry, TaskStatus } from "@/lib/types";
import {
  syncAnexosWiki,
  syncChecklistWiki,
  syncComentariosWiki,
  syncHorasWiki,
} from "@/lib/task-wiki-sync";

// Servidor MCP do d.hub — cada pessoa do time gera um token pessoal
// em "Integração com IA" (components/PersonalAiTokens.tsx) e conecta a
// própria IA (Claude Desktop, Claude Code etc.) nessa URL, com esse token
// no cabeçalho Authorization. Daí em diante, pedir pra IA "cria uma tarefa
// no projeto X" já cria de verdade aqui, em nome de quem gerou o token.
//
// Não existe sessão de login normal (cookie) numa chamada de MCP — quem
// chama é a IA de alguém, de fora do navegador. Por isso essa rota usa a
// service_role key (ignora RLS) e faz a autorização na mão: confere o
// token em verificarTokenPessoal() antes de qualquer leitura/escrita, e
// replica as mesmas regras de visibilidade que a pessoa já tem no site
// (ver lib/mcp-server-helpers.ts).

// Acha UMA tarefa pelo título (e projeto, opcional), respeitando o que a
// pessoa enxerga. Usado pelas ferramentas de checklist.
async function tarefaUnica(
  admin: ReturnType<typeof createAdminClient>,
  profileId: string,
  tarefa: string,
  projeto: string | undefined
): Promise<{ ok: true; id: string; title: string } | { ok: false; erro: string }> {
  const resolProjeto = await resolverProjeto(admin, profileId, projeto);
  if (!resolProjeto.ok) return { ok: false, erro: resolProjeto.erro };

  const candidatas = await encontrarTarefasPorTitulo(
    admin,
    profileId,
    tarefa,
    resolProjeto.projeto?.id ?? null
  );
  if (candidatas.length === 0) {
    return { ok: false, erro: `Não achei nenhuma tarefa com "${tarefa}" no título.` };
  }
  if (candidatas.length > 1) {
    const lista = candidatas.map((t) => `- ${t.title}`).join("\n");
    return {
      ok: false,
      erro: `Mais de uma tarefa bate com "${tarefa}":\n${lista}\nChame de novo com um título mais específico ou informando o projeto.`,
    };
  }
  return { ok: true, id: candidatas[0].id, title: candidatas[0].title };
}

// Mantém a seção "Checklist" da página da tarefa na Wiki igual à aba.
async function sincronizarChecklistNaWiki(admin: ReturnType<typeof createAdminClient>, taskId: string) {
  const [{ data: tarefa }, { data: itens }] = await Promise.all([
    admin.from("tasks").select("page_id").eq("id", taskId).maybeSingle(),
    admin.from("task_checklist_items").select("*").eq("task_id", taskId).order("position"),
  ]);
  await syncChecklistWiki(admin, tarefa?.page_id ?? null, (itens ?? []) as ChecklistItem[]).catch(() => {});
}

function textoDoChecklist(itens: { title: string; done: boolean }[]) {
  const feitos = itens.filter((i) => i.done).length;
  return `Checklist (${feitos}/${itens.length}):\n${itens
    .map((i) => `${i.done ? "[x]" : "[ ]"} ${i.title}`)
    .join("\n")}`;
}

// Tipo do arquivo pelo nome, pro navegador abrir certo depois.
function tipoDoArquivo(nome: string, ehTexto: boolean) {
  const ext = nome.split(".").pop()?.toLowerCase() ?? "";
  const tipos: Record<string, string> = {
    pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
    webp: "image/webp", svg: "image/svg+xml", md: "text/markdown; charset=utf-8", txt: "text/plain; charset=utf-8",
    csv: "text/csv; charset=utf-8", json: "application/json", html: "text/html; charset=utf-8",
    doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    zip: "application/zip", mp4: "video/mp4", mp3: "audio/mpeg",
  };
  return tipos[ext] ?? (ehTexto ? "text/plain; charset=utf-8" : "application/octet-stream");
}

const handler = createMcpHandler(
  (server) => {
    registrarFerramentasDeLeitura(server);
    registrarFerramentasDoCalendario(server);
    registrarFerramentasDeProjetos(server);
    registrarFerramentasDaWiki(server);
    registrarFerramentasDePedidos(server);

    server.registerTool(
      "now_listar_projetos",
      {
        title: "Listar projetos",
        description: `Lista os projetos do d.hub que essa pessoa enxerga (os que ela criou, os públicos, e aqueles onde ela tem alguma tarefa).

Use isso pra descobrir o nome exato de um projeto antes de criar uma tarefa nele, ou quando alguém perguntar "quais projetos eu tenho".

Args:
  - busca (string, opcional): filtra projetos cujo nome contém esse texto.

Retorna: lista de projetos (nome e id).`,
        inputSchema: {
          busca: z
            .string()
            .max(200)
            .optional()
            .describe("Filtra projetos cujo nome contém esse texto (opcional)."),
        },
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async ({ busca }, extra) => {
        try {
          const perfil = perfilDoContexto(extra as ContextoFerramenta);
          const admin = createAdminClient();
          const todos = await projetosVisiveis(admin, perfil.profileId);
          const filtrados = busca
            ? todos.filter((p) => p.name.toLowerCase().includes(busca.toLowerCase()))
            : todos;

          if (filtrados.length === 0) {
            return { content: [{ type: "text", text: "Nenhum projeto encontrado." }] };
          }

          const texto = filtrados.map((p) => `- ${p.name}`).join("\n");
          return {
            content: [{ type: "text", text: `Projetos (${filtrados.length}):\n${texto}` }],
          };
        } catch (error) {
          return { isError: true, content: [{ type: "text", text: mensagemDeErro(error) }] };
        }
      }
    );

    server.registerTool(
      "now_criar_tarefa",
      {
        title: "Criar tarefa",
        description: `Cria uma tarefa de verdade no d.hub (aparece na hora no quadro/calendário/wiki de quem for responsável).

Args:
  - titulo (string, obrigatório): nome da tarefa.
  - descricao (string, opcional): detalhes da tarefa. NÃO coloque itens de checklist/lista de passos aqui — use o campo "checklist".
  - checklist (lista de textos, opcional): itens do checklist da tarefa, um por posição (ex: ["Definir o texto", "Montar a arte", "Aprovar com o cliente"]). Sempre que a pessoa pedir checklist, passos, etapas ou itens pra marcar, use ESTE campo — eles vão pra aba "Checklist" da tarefa, onde dá pra marcar cada um como feito.
  - projeto (string, opcional): nome do projeto (ou parte dele). Se não informar, a tarefa entra em "Geral", sem projeto. Use now_listar_projetos se não souber o nome exato.
  - status (string, opcional): um de "todo" (a fazer, padrão), "doing" (em andamento), "dependency" (em dependência: parada esperando algo), "approval" (em aprovação), "done" (concluída), "cancelled" (cancelada).
  - data_inicio (string, opcional): início do período, no formato AAAA-MM-DD. Se informar o prazo sem o início, a tarefa começa hoje.
  - data_prazo (string, obrigatório, exceto em subtarefa): data de entrega (fim do período), no formato AAAA-MM-DD. Na subtarefa, sem ela, entrega junto com a tarefa principal (ou hoje, se a principal já venceu).
  - hora_inicio (string, opcional): hora em que a tarefa começa, HH:MM (ex: "09:00"). Sempre que a pessoa disser um horário, use este campo e o hora_fim — nunca escreva o horário no título ou na descrição.
  - hora_fim (string, opcional): hora em que a tarefa termina (a hora da entrega), HH:MM (ex: "10:30"). Se a pessoa der um horário só, como "às 15h" ou "até as 18h", use hora_fim.
  - prioridade (string, opcional): "alta", "media" ou "baixa". Vira a etiqueta de prioridade da tarefa. Sempre que a pessoa falar de prioridade ou urgência, use este campo. Sem pedido, deixe sem prioridade.
  - responsavel (string, opcional): quem fica responsável. Pode ser mais de uma pessoa, separadas por vírgula (ex: "Gabriel, Emilly"). Aceita "eu"/"mim" pra quem pediu a tarefa. Se não informar, a tarefa fica sem responsável.
  - projeto_do_cliente (string, opcional): nome de um projeto DENTRO do cliente (ex: "Site novo"), pra tarefa entrar nele. Exige "projeto". Veja os nomes com now_listar_projetos_do_cliente. Não use em subtarefa.
  - subtarefa_de (string, opcional): título (ou parte do título) da tarefa principal. Com ele, a tarefa nasce como SUBTAREFA dentro dela (aba "Subtarefas"), no mesmo cliente e projeto da principal. Use sempre que pedirem subtarefa ou pra dividir uma tarefa em partes. "projeto" aqui só ajuda a achar a principal. Uma subtarefa não pode ter subtarefas.

Retorna: confirmação com o título, projeto e link da tarefa criada.

Erros: se o nome do projeto ou do responsável não for encontrado (ou bater com mais de um), a ferramenta explica o problema e sugere como corrigir — chame de novo com o ajuste.`,
        inputSchema: {
          titulo: z.string().min(1, "Título não pode ser vazio").max(200).describe("Nome da tarefa."),
          descricao: z
            .string()
            .max(5000)
            .optional()
            .describe('Detalhes da tarefa (opcional). Não coloque checklist aqui — use o campo "checklist".'),
          checklist: z
            .array(z.string().min(1).max(300))
            .max(50)
            .optional()
            .describe('Itens do checklist (vão pra aba "Checklist" da tarefa, marcáveis). Use sempre que pedirem checklist, passos ou etapas.'),
          projeto: z
            .string()
            .max(200)
            .optional()
            .describe('Nome do projeto (ou parte dele). Sem isso, vai pra "Geral".'),
          status: z
            .enum(["todo", "doing", "dependency", "approval", "done", "cancelled"])
            .optional()
            .describe('Status inicial (padrão: "todo").'),
          data_inicio: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/, "Use o formato AAAA-MM-DD")
            .optional()
            .describe("Início do período, AAAA-MM-DD (opcional; sem ele, começa hoje)."),
          data_prazo: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/, "Use o formato AAAA-MM-DD")
            .optional()
            .describe("Data de entrega (fim do período), AAAA-MM-DD. Obrigatória, exceto em subtarefa (aí entrega junto com a principal)."),
          hora_inicio: z.string().max(10).optional().describe('Hora em que a tarefa começa, HH:MM (ex: "09:00").'),
          hora_fim: z.string().max(10).optional().describe('Hora em que a tarefa termina (hora da entrega), HH:MM (ex: "10:30").'),
          prioridade: z.enum(["alta", "media", "baixa"]).optional().describe('Prioridade da tarefa: "alta", "media" ou "baixa".'),
          responsavel: z
            .string()
            .max(200)
            .optional()
            .describe('Quem fica responsável; várias pessoas separadas por vírgula. Aceita "eu"/"mim".'),
          projeto_do_cliente: z
            .string()
            .max(200)
            .optional()
            .describe('Projeto dentro do cliente (ex: "Site novo"). Exige "projeto". Não use em subtarefa.'),
          subtarefa_de: z
            .string()
            .max(200)
            .optional()
            .describe("Título (ou parte) da tarefa principal: cria como subtarefa dentro dela."),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      async ({ titulo, descricao, checklist, projeto, status, data_inicio, data_prazo, hora_inicio, hora_fim, prioridade, responsavel, projeto_do_cliente, subtarefa_de }, extra) => {
        try {
          const perfil = perfilDoContexto(extra as ContextoFerramenta);
          const admin = createAdminClient();

          let comecaAs: string | null = null;
          let terminaAs: string | null = null;
          if (hora_inicio !== undefined) {
            const h = lerHora(hora_inicio);
            if (h === undefined) return { isError: true, content: [{ type: "text", text: `Hora de início inválida: "${hora_inicio}". Use HH:MM, como 09:00.` }] };
            comecaAs = h;
          }
          if (hora_fim !== undefined) {
            const h = lerHora(hora_fim);
            if (h === undefined) return { isError: true, content: [{ type: "text", text: `Hora de fim inválida: "${hora_fim}". Use HH:MM, como 10:30.` }] };
            terminaAs = h;
          }

          const resolProjeto = await resolverProjeto(admin, perfil.profileId, projeto);
          if (!resolProjeto.ok) {
            return { isError: true, content: [{ type: "text", text: resolProjeto.erro }] };
          }

          const resolResp = await resolverResponsaveis(admin, perfil.profileId, responsavel);
          if (!resolResp.ok) {
            return { isError: true, content: [{ type: "text", text: resolResp.erro }] };
          }

          // Subtarefa: acha a principal (entre as que a pessoa enxerga); a
          // subtarefa fica no cliente e no projeto dela (o banco garante o
          // cliente, migration 0067) e com a mesma cor, como na tela.
          let principal: {
            id: string;
            title: string;
            project_id: string | null;
            subproject_id: string | null;
            parent_id: string | null;
            color: string | null;
            due_date: string | null;
          } | null = null;
          if (subtarefa_de?.trim()) {
            if (projeto_do_cliente?.trim()) {
              return {
                isError: true,
                content: [{ type: "text", text: 'A subtarefa fica no mesmo cliente e projeto da tarefa principal: não informe "projeto_do_cliente".' }],
              };
            }
            const candidatas = await encontrarTarefasPorTitulo(admin, perfil.profileId, subtarefa_de.trim(), resolProjeto.projeto?.id ?? null);
            if (candidatas.length === 0) {
              return { isError: true, content: [{ type: "text", text: `Não achei nenhuma tarefa com "${subtarefa_de}" no título pra ser a principal.` }] };
            }
            const exata = candidatas.filter((t) => t.title.trim().toLowerCase() === subtarefa_de.trim().toLowerCase());
            const escolhidas = exata.length === 1 ? exata : candidatas;
            if (escolhidas.length > 1) {
              const lista = escolhidas.map((t) => `- ${t.title}`).join("\n");
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: `Mais de uma tarefa bate com "${subtarefa_de}":\n${lista}\nChame de novo com o título mais específico ou informando o projeto.`,
                  },
                ],
              };
            }
            const { data: mae } = await admin
              .from("tasks")
              .select("id, title, project_id, subproject_id, parent_id, color, due_date")
              .eq("id", escolhidas[0].id)
              .maybeSingle();
            if (!mae) {
              return { isError: true, content: [{ type: "text", text: "Não consegui abrir a tarefa principal. Tente de novo." }] };
            }
            if (mae.parent_id) {
              return {
                isError: true,
                content: [{ type: "text", text: `"${mae.title}" já é uma subtarefa, e subtarefa não pode ter subtarefas. Use a tarefa principal dela.` }],
              };
            }
            principal = mae;
          } else if (!data_prazo) {
            return { isError: true, content: [{ type: "text", text: 'Informe "data_prazo" (AAAA-MM-DD): a data de entrega é obrigatória.' }] };
          }

          let subprojeto: { id: string; name: string } | null = null;
          if (projeto_do_cliente?.trim()) {
            if (!resolProjeto.projeto) {
              return { isError: true, content: [{ type: "text", text: 'Pra usar "projeto_do_cliente", informe também o cliente em "projeto".' }] };
            }
            const resolSub = await resolverSubprojeto(admin, resolProjeto.projeto.id, projeto_do_cliente);
            if (!resolSub.ok) return { isError: true, content: [{ type: "text", text: resolSub.erro }] };
            subprojeto = { id: resolSub.id, name: resolSub.name };
          }

          const statusFinal: TaskStatus = (status as TaskStatus) ?? "todo";
          const posicao = await proximaPosicao(admin, statusFinal);

          // Período: sem início informado, começa hoje (horário de Brasília).
          // Subtarefa sem entrega: entrega junto com a principal (ou hoje, se
          // a principal já venceu), como na tela.
          const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
          const prazoFinal =
            data_prazo ?? (principal ? (principal.due_date && principal.due_date >= hoje ? principal.due_date : hoje) : null);
          const inicioFinal = data_inicio ?? (prazoFinal ? hoje : null);
          if (inicioFinal && prazoFinal && inicioFinal > prazoFinal) {
            return {
              isError: true,
              content: [{ type: "text", text: `O início (${inicioFinal}) não pode ser depois da entrega (${prazoFinal}).` }],
            };
          }

          const { data: tarefa, error } = await admin
            .from("tasks")
            .insert({
              title: titulo.trim(),
              description: descricao?.trim() || null,
              status: statusFinal,
              position: posicao,
              start_date: inicioFinal,
              due_date: prazoFinal,
              start_time: comecaAs,
              due_time: terminaAs,
              ...(principal
                ? {
                    parent_id: principal.id,
                    project_id: principal.project_id,
                    ...(principal.subproject_id ? { subproject_id: principal.subproject_id } : {}),
                    ...(principal.color ? { color: principal.color } : {}),
                  }
                : {
                    project_id: resolProjeto.projeto?.id ?? null,
                    ...(subprojeto ? { subproject_id: subprojeto.id } : {}),
                  }),
              assigned_to: resolResp.ids,
              created_by: perfil.profileId,
              created_by_label: `${perfil.nome} (via IA)`,
            })
            .select()
            .single();

          if (error || !tarefa) {
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: `Erro ao criar a tarefa: ${error?.message ?? "erro desconhecido"}`,
                },
              ],
            };
          }

          await avisarTarefaParaResponsaveis(tarefa.id, perfil.profileId).catch(() => {});

          let avisoPrioridade = "";
          if (prioridade) {
            const falha = await definirPrioridade(admin, tarefa.id, prioridade);
            avisoPrioridade = falha ? ` (a prioridade não foi aplicada: ${falha})` : `, prioridade ${PRIORIDADES[prioridade].nome}`;
          }
          const horario = comecaAs || terminaAs ? `, horário ${comecaAs ?? "—"}${terminaAs ? ` às ${terminaAs}` : ""}` : "";

          const itensChecklist = (checklist ?? []).map((t) => t.trim()).filter(Boolean);
          if (itensChecklist.length > 0) {
            await admin.from("task_checklist_items").insert(
              itensChecklist.map((title, i) => ({ task_id: tarefa.id, title, position: i + 1 }))
            );
          }

          if (principal) {
            // O quadro abre a tarefa pedida no link, esteja ela no quadro ou não.
            const linkDaPrincipal = urlDoApp(`/board?tarefa=${principal.id}`);
            return {
              content: [
                {
                  type: "text",
                  text: `Subtarefa "${tarefa.title}" criada dentro de "${principal.title}" (status: ${STATUS_LABEL[statusFinal]}, entrega ${prazoFinal}${horario}${avisoPrioridade})${
                    itensChecklist.length ? `, com ${itensChecklist.length} itens no checklist` : ""
                  }. ${linkDaPrincipal}`,
                },
              ],
            };
          }

          const link = urlDoApp(
            resolProjeto.projeto ? `/projetos/${resolProjeto.projeto.id}` : "/board"
          );
          const nomeProjeto = resolProjeto.projeto?.name ?? "Geral";

          return {
            content: [
              {
                type: "text",
                text: `Tarefa "${tarefa.title}" criada em "${nomeProjeto}"${subprojeto ? `, no projeto "${subprojeto.name}"` : ""} (status: ${
                  STATUS_LABEL[statusFinal]
                }${horario}${avisoPrioridade})${
                  itensChecklist.length ? `, com ${itensChecklist.length} itens no checklist` : ""
                }. ${link}`,
              },
            ],
          };
        } catch (error) {
          return { isError: true, content: [{ type: "text", text: mensagemDeErro(error) }] };
        }
      }
    );

    server.registerTool(
      "now_listar_tarefas",
      {
        title: "Listar tarefas",
        description: `Lista tarefas do d.hub, com filtros opcionais.

Args:
  - projeto (string, opcional): nome do projeto pra filtrar. Sem isso (e sem responsavel/prazo/todos_os_clientes), lista as tarefas "Geral" (sem projeto) dessa pessoa.
  - status (string, opcional): "todo", "doing", "dependency" (em dependência), "approval" (em aprovação), "done" ou "cancelled".
  - responsavel (string, opcional): "eu"/"mim" pra só as tarefas dessa pessoa, ou o nome de alguém do time.
  - todos_os_clientes (boolean, opcional): true = procura em todos os clientes que a pessoa enxerga (e no Geral). Sem "projeto", isso já vale quando informar "responsavel" ou "prazo" (ex: "o que a Ana tem pra hoje?", "o que está atrasado?").
  - prazo (string, opcional): "atrasadas" (prazo vencido e não concluídas), "hoje" ou "semana" (entrega nos próximos 7 dias).
  - limit (number, opcional): máximo de resultados (padrão 20, máximo 50).

Retorna: lista de tarefas com título, status, projeto e prazo.`,
        inputSchema: {
          projeto: z.string().max(200).optional(),
          status: z.enum(["todo", "doing", "dependency", "approval", "done", "cancelled"]).optional(),
          responsavel: z.string().max(200).optional(),
          todos_os_clientes: z.boolean().optional(),
          prazo: z.enum(["atrasadas", "hoje", "semana"]).optional(),
          limit: z.number().int().min(1).max(50).optional(),
        },
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async ({ projeto, status, responsavel, todos_os_clientes, prazo, limit }, extra) => {
        try {
          const perfil = perfilDoContexto(extra as ContextoFerramenta);
          const admin = createAdminClient();

          const resolProjeto = await resolverProjeto(admin, perfil.profileId, projeto);
          if (!resolProjeto.ok) {
            return { isError: true, content: [{ type: "text", text: resolProjeto.erro }] };
          }

          let responsavelId: string | null = null;
          if (responsavel) {
            const resolResp = await resolverResponsavel(admin, perfil.profileId, responsavel);
            if (!resolResp.ok) {
              return { isError: true, content: [{ type: "text", text: resolResp.erro }] };
            }
            responsavelId = resolResp.ids[0] ?? null;
          }

          const verTudo = await podeVerTudo(admin, perfil.profileId);
          const visiveis = await projetosVisiveis(admin, perfil.profileId);
          const idsVisiveis = new Set(visiveis.map((p) => p.id));

          // Sem cliente, mas perguntando por prazo ou pessoa: procura em todos os
          // clientes (antes só olhava o "Geral").
          const amplo = !resolProjeto.projeto && (!!todos_os_clientes || !!prazo || !!responsavelId);
          let query = admin
            .from("tasks")
            .select("id, title, status, project_id, due_date, created_by, assigned_to")
            .order(amplo ? "due_date" : "position", { ascending: true, nullsFirst: false })
            .limit(amplo ? 1000 : 200);

          if (resolProjeto.projeto) {
            query = query.eq("project_id", resolProjeto.projeto.id);
          } else if (amplo) {
            // Todos os clientes visíveis + o Geral da pessoa, já na consulta (pra o
            // limite não gastar linhas com o que ela não vê).
            if (responsavelId) query = query.contains("assigned_to", [responsavelId]);
            if (!verTudo) {
              const ids = Array.from(idsVisiveis);
              query = query.or(
                [
                  ...(ids.length ? [`project_id.in.(${ids.join(",")})`] : []),
                  `created_by.eq.${perfil.profileId}`,
                  `assigned_to.cs.{${perfil.profileId}}`,
                ].join(",")
              );
            }
          } else if (!projeto) {
            query = query.is("project_id", null);
            if (!verTudo) {
              query = query.or(
                `created_by.eq.${perfil.profileId},assigned_to.cs.{${perfil.profileId}}`
              );
            }
          }

          if (status) query = query.eq("status", status);
          // Buscando amplo ou por prazo, sem status pedido: só o que está em aberto.
          else if (amplo || prazo) query = query.not("status", "in", "(done,cancelled)");

          const hoje = hojeEmSP();
          if (prazo === "atrasadas") {
            query = query.lt("due_date", hoje);
          } else if (prazo === "hoje") {
            query = query.eq("due_date", hoje);
          } else if (prazo === "semana") {
            const fim = new Date(`${hoje}T12:00:00Z`);
            fim.setUTCDate(fim.getUTCDate() + 7);
            query = query.gte("due_date", hoje).lte("due_date", fim.toISOString().slice(0, 10));
          }

          const { data } = await query;

          let tarefas = (data ?? []).filter((t) =>
            tarefaEhVisivel(
              {
                project_id: t.project_id,
                created_by: t.created_by,
                assigned_to: t.assigned_to ?? [],
              },
              perfil.profileId,
              verTudo,
              idsVisiveis
            )
          );

          if (responsavelId) {
            const idAlvo = responsavelId;
            tarefas = tarefas.filter((t) => (t.assigned_to ?? []).includes(idAlvo));
          }

          const limite = limit ?? 20;
          const total = tarefas.length;
          tarefas = tarefas.slice(0, limite);

          if (tarefas.length === 0) {
            return { content: [{ type: "text", text: "Nenhuma tarefa encontrada com esses filtros." }] };
          }

          const nomesProjetos = new Map(visiveis.map((p) => [p.id, p.name]));
          const linhas = tarefas.map((t) => {
            const proj = t.project_id ? nomesProjetos.get(t.project_id) ?? "?" : "Geral";
            const prazo = t.due_date ? ` — prazo ${t.due_date}` : "";
            const rotulo = STATUS_LABEL[t.status as TaskStatus] ?? t.status;
            return `- [${rotulo}] ${t.title} (${proj})${prazo}`;
          });

          const aviso = total > tarefas.length ? `\n(mostrando ${tarefas.length} de ${total})` : "";
          const onde = amplo
            ? `Em aberto, em todos os clientes que você vê${status ? "" : " (concluídas e canceladas ficam de fora)"}:\n`
            : "";

          return {
            content: [{ type: "text", text: onde + linhas.join("\n") + aviso }],
          };
        } catch (error) {
          return { isError: true, content: [{ type: "text", text: mensagemDeErro(error) }] };
        }
      }
    );

    server.registerTool(
      "now_atualizar_status_tarefa",
      {
        title: "Atualizar status de uma tarefa",
        description: `Muda o status de uma tarefa já existente (ex: marcar como concluída).

Args:
  - tarefa (string, obrigatório): título (ou parte do título) da tarefa.
  - novo_status (string, obrigatório): "todo", "doing", "dependency" (em dependência), "approval" (em aprovação), "done" ou "cancelled".
  - projeto (string, opcional): nome do projeto, pra ajudar a achar a tarefa certa quando o título é ambíguo.

Retorna: confirmação com o novo status.

Erros: se nenhuma tarefa bater com o título (ou mais de uma bater), a ferramenta lista o que encontrou — chame de novo com um título mais específico ou informando o projeto.`,
        inputSchema: {
          tarefa: z.string().min(1).max(200).describe("Título (ou parte do título) da tarefa."),
          novo_status: z.enum(["todo", "doing", "dependency", "approval", "done", "cancelled"]).describe("Novo status."),
          projeto: z.string().max(200).optional().describe("Nome do projeto, pra desambiguar (opcional)."),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async ({ tarefa, novo_status, projeto }, extra) => {
        try {
          const perfil = perfilDoContexto(extra as ContextoFerramenta);
          const admin = createAdminClient();

          const resolProjeto = await resolverProjeto(admin, perfil.profileId, projeto);
          if (!resolProjeto.ok) {
            return { isError: true, content: [{ type: "text", text: resolProjeto.erro }] };
          }

          const candidatas = await encontrarTarefasPorTitulo(
            admin,
            perfil.profileId,
            tarefa,
            resolProjeto.projeto?.id ?? null
          );

          if (candidatas.length === 0) {
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: `Não achei nenhuma tarefa com "${tarefa}" no título. Confira o nome ou use now_listar_tarefas.`,
                },
              ],
            };
          }
          if (candidatas.length > 1) {
            const lista = candidatas.map((t) => `- ${t.title}`).join("\n");
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: `Mais de uma tarefa bate com "${tarefa}":\n${lista}\nChame de novo com um título mais específico ou informando o projeto.`,
                },
              ],
            };
          }

          const alvo = candidatas[0];
          const { error } = await admin
            .from("tasks")
            .update({ status: novo_status })
            .eq("id", alvo.id);

          if (error) {
            return { isError: true, content: [{ type: "text", text: `Erro ao atualizar: ${error.message}` }] };
          }

          return {
            content: [
              { type: "text", text: `Tarefa "${alvo.title}" agora está "${STATUS_LABEL[novo_status]}".` },
            ],
          };
        } catch (error) {
          return { isError: true, content: [{ type: "text", text: mensagemDeErro(error) }] };
        }
      }
    );

    server.registerTool(
      "now_editar_tarefa",
      {
        title: "Editar tarefa",
        description: `Edita uma ou mais informações de uma tarefa já existente — título, descrição, prazo, responsável e/ou status. Só muda o que for informado; o resto continua como está.

Args:
  - tarefa (string, obrigatório): título (ou parte do título) da tarefa a editar.
  - novo_titulo (string, opcional): novo título da tarefa.
  - descricao (string, opcional): nova descrição (pode mandar vazio "" pra apagar a descrição). Não use a descrição pra checklist, comentários, horas ou anexos — cada um tem a própria ferramenta (now_adicionar_checklist, now_comentar_tarefa, now_registrar_horas, now_anexar_arquivo).
  - data_inicio (string, opcional): novo início do período, no formato AAAA-MM-DD. Pra tirar, mande "remover" ou "".
  - data_prazo (string, opcional): nova data de entrega no formato AAAA-MM-DD. Pra tirar o prazo, mande "remover" ou "".
  - hora_inicio (string, opcional): hora em que a tarefa começa, HH:MM (ex: "09:00"). Pra tirar, mande "remover".
  - hora_fim (string, opcional): hora em que a tarefa termina (hora da entrega), HH:MM (ex: "10:30"). Pra tirar, mande "remover".
  - prioridade (string, opcional): "alta", "media" ou "baixa" (troca a anterior). Pra tirar a prioridade, mande "remover".
  - responsavel (string, opcional): a lista nova de responsáveis (SUBSTITUI quem já estava); várias pessoas separadas por vírgula. Aceita "eu"/"mim". Pra tirar todos, mande "remover" ou "ninguém".
  - adicionar_responsavel (string, opcional): pessoas a ACRESCENTAR sem tirar quem já está (várias separadas por vírgula). Use quando pedirem pra incluir, adicionar ou colocar também alguém.
  - status (string, opcional): "todo", "doing", "dependency" (em dependência), "approval" (em aprovação), "done" ou "cancelled".
  - projeto (string, opcional): nome do projeto, só pra ajudar a achar a tarefa certa quando o título é ambíguo (não move a tarefa de projeto).
  - projeto_do_cliente (string, opcional): põe a tarefa num projeto DENTRO do cliente dela (ex: "Site novo"); "remover" tira do projeto. As subtarefas acompanham.

Retorna: confirmação com o que foi alterado.

Erros: se nenhuma tarefa bater com o título (ou mais de uma bater), a ferramenta lista o que encontrou — chame de novo com um título mais específico ou informando o projeto. Também dá erro se nenhum campo pra alterar for informado.`,
        inputSchema: {
          tarefa: z.string().min(1).max(200).describe("Título (ou parte do título) da tarefa a editar."),
          novo_titulo: z.string().min(1).max(200).optional().describe("Novo título da tarefa."),
          descricao: z
            .string()
            .max(5000)
            .optional()
            .describe('Nova descrição. Mande "" pra apagar.'),
          data_inicio: z
            .string()
            .max(20)
            .optional()
            .describe('Novo início do período, AAAA-MM-DD. Mande "remover" ou "" pra tirar.'),
          data_prazo: z
            .string()
            .max(20)
            .optional()
            .describe('Nova data de entrega no formato AAAA-MM-DD. Mande "remover" ou "" pra tirar o prazo.'),
          responsavel: z
            .string()
            .max(200)
            .optional()
            .describe('Responsáveis (substitui); várias pessoas separadas por vírgula. "remover" tira todos.'),
          adicionar_responsavel: z
            .string()
            .max(200)
            .optional()
            .describe("Acrescenta responsáveis sem tirar os atuais; várias pessoas separadas por vírgula."),
          hora_inicio: z.string().max(10).optional().describe('Hora em que a tarefa começa, HH:MM. "remover" tira.'),
          hora_fim: z.string().max(10).optional().describe('Hora em que a tarefa termina, HH:MM. "remover" tira.'),
          prioridade: z.string().max(20).optional().describe('Prioridade: "alta", "media" ou "baixa". "remover" tira.'),
          status: z.enum(["todo", "doing", "dependency", "approval", "done", "cancelled"]).optional().describe("Novo status."),
          projeto: z.string().max(200).optional().describe("Nome do projeto, pra desambiguar (opcional)."),
          projeto_do_cliente: z
            .string()
            .max(200)
            .optional()
            .describe('Projeto dentro do cliente da tarefa (ex: "Site novo"). "remover" tira do projeto.'),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async (
        { tarefa, novo_titulo, descricao, data_inicio, data_prazo, hora_inicio, hora_fim, prioridade, responsavel, adicionar_responsavel, status, projeto, projeto_do_cliente },
        extra
      ) => {
        try {
          const perfil = perfilDoContexto(extra as ContextoFerramenta);
          const admin = createAdminClient();

          const resolProjeto = await resolverProjeto(admin, perfil.profileId, projeto);
          if (!resolProjeto.ok) {
            return { isError: true, content: [{ type: "text", text: resolProjeto.erro }] };
          }

          const atualizacoes: Record<string, unknown> = {};
          const resumo: string[] = [];

          if (novo_titulo !== undefined) {
            atualizacoes.title = novo_titulo.trim();
            resumo.push(`título → "${novo_titulo.trim()}"`);
          }

          if (descricao !== undefined) {
            atualizacoes.description = descricao.trim() || null;
            // A descrição formatada (migration 0075) ficaria desatualizada: sai, e vale o texto.
            atualizacoes.description_html = null;
            atualizacoes.description_mentions = [];
            resumo.push(descricao.trim() ? "descrição atualizada" : "descrição removida");
          }

          if (data_inicio !== undefined) {
            const normalizado = data_inicio.trim().toLowerCase();
            if (normalizado === "" || ["remover", "nenhuma", "sem data"].includes(normalizado)) {
              atualizacoes.start_date = null;
              resumo.push("início removido");
            } else if (/^\d{4}-\d{2}-\d{2}$/.test(data_inicio.trim())) {
              atualizacoes.start_date = data_inicio.trim();
              resumo.push(`início → ${data_inicio.trim()}`);
            } else {
              return {
                isError: true,
                content: [{ type: "text", text: `Data de início inválida: "${data_inicio}". Use o formato AAAA-MM-DD, ou "remover".` }],
              };
            }
          }

          if (data_prazo !== undefined) {
            const normalizado = data_prazo.trim().toLowerCase();
            if (normalizado === "" || ["remover", "nenhuma", "sem prazo", "sem data"].includes(normalizado)) {
              atualizacoes.due_date = null;
              resumo.push("prazo removido");
            } else if (/^\d{4}-\d{2}-\d{2}$/.test(data_prazo.trim())) {
              atualizacoes.due_date = data_prazo.trim();
              resumo.push(`prazo → ${data_prazo.trim()}`);
            } else {
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: `Data inválida: "${data_prazo}". Use o formato AAAA-MM-DD, ou "remover" pra tirar o prazo.`,
                  },
                ],
              };
            }
          }

          if (hora_inicio !== undefined) {
            const h = lerHora(hora_inicio);
            if (h === undefined) return { isError: true, content: [{ type: "text", text: `Hora de início inválida: "${hora_inicio}". Use HH:MM, como 09:00, ou "remover".` }] };
            atualizacoes.start_time = h;
            resumo.push(h ? `começa às ${h}` : "hora de início removida");
          }

          if (hora_fim !== undefined) {
            const h = lerHora(hora_fim);
            if (h === undefined) return { isError: true, content: [{ type: "text", text: `Hora de fim inválida: "${hora_fim}". Use HH:MM, como 10:30, ou "remover".` }] };
            atualizacoes.due_time = h;
            resumo.push(h ? `termina às ${h}` : "hora de fim removida");
          }

          let novaPrioridade: ReturnType<typeof lerPrioridade>;
          if (prioridade !== undefined) {
            novaPrioridade = lerPrioridade(prioridade);
            if (novaPrioridade === undefined) {
              return { isError: true, content: [{ type: "text", text: `Prioridade inválida: "${prioridade}". Use alta, media ou baixa, ou "remover".` }] };
            }
            resumo.push(novaPrioridade ? `prioridade → ${PRIORIDADES[novaPrioridade].nome}` : "prioridade removida");
          }

          if (responsavel !== undefined) {
            const normalizado = responsavel.trim().toLowerCase();
            if (["remover", "ninguém", "ninguem", "nenhum", "sem responsável", "sem responsavel"].includes(normalizado)) {
              atualizacoes.assigned_to = [];
              resumo.push("responsável removido");
            } else {
              const resolResp = await resolverResponsaveis(admin, perfil.profileId, responsavel);
              if (!resolResp.ok) {
                return { isError: true, content: [{ type: "text", text: resolResp.erro }] };
              }
              atualizacoes.assigned_to = resolResp.ids;
              resumo.push(`responsáveis → ${resolResp.nomes.join(", ")}`);
            }
          }

          if (status !== undefined) {
            atualizacoes.status = status;
            resumo.push(`status → ${STATUS_LABEL[status as TaskStatus]}`);
          }

          if (Object.keys(atualizacoes).length === 0 && projeto_do_cliente === undefined && prioridade === undefined && !adicionar_responsavel?.trim()) {
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: "Nada pra atualizar. Informe ao menos um campo: novo_titulo, descricao, data_inicio, data_prazo, hora_inicio, hora_fim, prioridade, responsavel, adicionar_responsavel, status ou projeto_do_cliente.",
                },
              ],
            };
          }

          const candidatas = await encontrarTarefasPorTitulo(
            admin,
            perfil.profileId,
            tarefa,
            resolProjeto.projeto?.id ?? null
          );

          if (candidatas.length === 0) {
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: `Não achei nenhuma tarefa com "${tarefa}" no título. Confira o nome ou use now_listar_tarefas.`,
                },
              ],
            };
          }
          if (candidatas.length > 1) {
            const lista = candidatas.map((t) => `- ${t.title}`).join("\n");
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: `Mais de uma tarefa bate com "${tarefa}":\n${lista}\nChame de novo com um título mais específico ou informando o projeto.`,
                },
              ],
            };
          }

          const alvo = candidatas[0];

          // Acrescentar responsáveis: parte da lista nova (se veio) ou da atual.
          const antes = await admin.from("tasks").select("assigned_to").eq("id", alvo.id).maybeSingle();
          const atuais = ((antes.data?.assigned_to as string[] | null) ?? []);
          if (adicionar_responsavel?.trim()) {
            const extras = await resolverResponsaveis(admin, perfil.profileId, adicionar_responsavel);
            if (!extras.ok) return { isError: true, content: [{ type: "text", text: extras.erro }] };
            if (antes.error) return { isError: true, content: [{ type: "text", text: "Não consegui ler os responsáveis atuais. Tente de novo." }] };
            const base = (atualizacoes.assigned_to as string[] | undefined) ?? atuais;
            atualizacoes.assigned_to = Array.from(new Set([...base, ...extras.ids]));
            resumo.push(`responsáveis + ${extras.nomes.join(", ")}`);
          }

          // Projeto do cliente (migration 0083): só entre os do cliente da tarefa.
          let subprojetoNovo: string | null | undefined;
          if (projeto_do_cliente !== undefined) {
            const normalizado = projeto_do_cliente.trim().toLowerCase();
            if (normalizado === "" || ["remover", "nenhum", "sem projeto"].includes(normalizado)) {
              subprojetoNovo = null;
              resumo.push("saiu do projeto do cliente");
            } else {
              if (!alvo.project_id) {
                return { isError: true, content: [{ type: "text", text: "Essa tarefa não é de um cliente, então não entra em projeto de cliente." }] };
              }
              const resolSub = await resolverSubprojeto(admin, alvo.project_id, projeto_do_cliente);
              if (!resolSub.ok) return { isError: true, content: [{ type: "text", text: resolSub.erro }] };
              subprojetoNovo = resolSub.id;
              resumo.push(`projeto do cliente → ${resolSub.name}`);
            }
            atualizacoes.subproject_id = subprojetoNovo;
          }

          const { error } =
            Object.keys(atualizacoes).length > 0
              ? await admin.from("tasks").update(atualizacoes).eq("id", alvo.id)
              : { error: null };
          if (!error && prioridade !== undefined && novaPrioridade !== undefined) {
            const falha = await definirPrioridade(admin, alvo.id, novaPrioridade);
            if (falha) resumo.push(`(a prioridade não mudou: ${falha})`);
          }
          // As subtarefas acompanham o projeto da tarefa principal.
          if (!error && subprojetoNovo !== undefined) {
            const { error: erroFilhas } = await admin
              .from("tasks")
              .update({ subproject_id: subprojetoNovo })
              .eq("parent_id", alvo.id);
            if (erroFilhas) resumo.push("(as subtarefas não mudaram de projeto: tente de novo)");
          }

          if (error) {
            return { isError: true, content: [{ type: "text", text: `Erro ao atualizar: ${error.message}` }] };
          }

          // Quem entrou agora na tarefa recebe o aviso no celular.
          const entraram = ((atualizacoes.assigned_to as string[] | undefined) ?? []).filter((id) => !atuais.includes(id));
          if (entraram.length) await avisarTarefaParaResponsaveis(alvo.id, perfil.profileId, entraram).catch(() => {});

          const tituloFinal = (atualizacoes.title as string | undefined) ?? alvo.title;

          return {
            content: [
              {
                type: "text",
                text: `Tarefa "${tituloFinal}" atualizada: ${resumo.join(", ")}.`,
              },
            ],
          };
        } catch (error) {
          return { isError: true, content: [{ type: "text", text: mensagemDeErro(error) }] };
        }
      }
    );

    server.registerTool(
      "now_comentar_tarefa",
      {
        title: "Comentar numa tarefa",
        description: `Adiciona um comentário numa tarefa já existente (aparece na aba "Comentários" dela). Use esta ferramenta pra recados, atualizações e observações sobre a tarefa — não escreva comentários na descrição.

Args:
  - tarefa (string, obrigatório): título (ou parte do título) da tarefa.
  - comentario (string, obrigatório): texto do comentário. Pra marcar alguém (a pessoa recebe aviso), escreva @ e o nome no texto, como "@Gabriel" ou "@Ana Clara"; "@Todos" marca a equipe.
  - mencionar (lista de textos, opcional): pessoas a marcar quando o nome não está escrito com @ no texto (entram no começo do comentário).
  - projeto (string, opcional): nome do projeto, pra ajudar a achar a tarefa certa quando o título é ambíguo.

Retorna: confirmação, com quem foi marcado.

Erros: se nenhuma tarefa bater com o título (ou mais de uma bater), a ferramenta lista o que encontrou.`,
        inputSchema: {
          tarefa: z.string().min(1).max(200).describe("Título (ou parte do título) da tarefa."),
          comentario: z.string().min(1).max(5000).describe('Texto do comentário. "@Nome" marca a pessoa.'),
          mencionar: z.array(z.string().min(1).max(100)).max(20).optional().describe("Pessoas a marcar (recebem aviso)."),
          projeto: z.string().max(200).optional().describe("Nome do projeto, pra desambiguar (opcional)."),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      async ({ tarefa, comentario, mencionar, projeto }, extra) => {
        try {
          const perfil = perfilDoContexto(extra as ContextoFerramenta);
          const admin = createAdminClient();

          const resolProjeto = await resolverProjeto(admin, perfil.profileId, projeto);
          if (!resolProjeto.ok) {
            return { isError: true, content: [{ type: "text", text: resolProjeto.erro }] };
          }

          const candidatas = await encontrarTarefasPorTitulo(
            admin,
            perfil.profileId,
            tarefa,
            resolProjeto.projeto?.id ?? null
          );

          if (candidatas.length === 0) {
            return {
              isError: true,
              content: [{ type: "text", text: `Não achei nenhuma tarefa com "${tarefa}" no título.` }],
            };
          }
          if (candidatas.length > 1) {
            const lista = candidatas.map((t) => `- ${t.title}`).join("\n");
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: `Mais de uma tarefa bate com "${tarefa}":\n${lista}\nChame de novo com um título mais específico ou informando o projeto.`,
                },
              ],
            };
          }

          const alvo = candidatas[0];
          const marcacao = prepararMencoes(comentario.trim(), await carregarEquipe(admin), mencionar ?? []);
          if (!marcacao.ok) return { isError: true, content: [{ type: "text", text: marcacao.erro }] };
          const linha = {
            task_id: alvo.id,
            content: marcacao.texto,
            mentions: marcacao.ids,
            created_by_label: `${perfil.nome} (via IA)`,
          };
          // created_by (migration 0039) deixa o autor editar/excluir depois;
          // sem a migration, grava sem ele.
          const { data: novo, error } = await admin
            .from("task_comments")
            .insert({ ...linha, created_by: perfil.profileId })
            .select("id")
            .single();

          if (error) {
            return { isError: true, content: [{ type: "text", text: `Erro ao comentar: ${error.message}` }] };
          }

          // Mantém a seção de comentários da página na Wiki atualizada.
          const [{ data: tarefaRow }, { data: comentarios }] = await Promise.all([
            admin.from("tasks").select("page_id").eq("id", alvo.id).maybeSingle(),
            admin.from("task_comments").select("*").eq("task_id", alvo.id).order("created_at"),
          ]);
          await syncComentariosWiki(admin, tarefaRow?.page_id ?? null, (comentarios ?? []) as TaskComment[]).catch(() => {});

          // O aviso do sininho o banco cria; aqui vai o do celular.
          if (novo && marcacao.ids.length) await avisarMencoesNoCelular(novo.id, perfil.profileId).catch(() => {});
          if (novo) await avisarComentarioNoCelular(novo.id, perfil.profileId).catch(() => {});

          const marcados = marcacao.nomes.length ? ` Marcados: ${marcacao.nomes.join(", ")}.` : "";
          const soltos = marcacao.desconhecidas.length
            ? ` Não marquei ${marcacao.desconhecidas.join(", ")}: não achei essa pessoa (ou o primeiro nome é de mais de uma).`
            : "";
          return {
            content: [{ type: "text", text: `Comentário adicionado em "${alvo.title}".${marcados}${soltos}` }],
          };
        } catch (error) {
          return { isError: true, content: [{ type: "text", text: mensagemDeErro(error) }] };
        }
      }
    );

    server.registerTool(
      "now_adicionar_checklist",
      {
        title: "Adicionar itens ao checklist",
        description: `Adiciona itens ao checklist de uma tarefa que já existe (aba "Checklist", onde cada item pode ser marcado como feito).

Use SEMPRE esta ferramenta quando a pessoa pedir pra colocar itens, passos ou etapas num checklist de uma tarefa existente — nunca escreva esses itens na descrição. Pra uma tarefa nova, use o campo "checklist" do now_criar_tarefa.

Args:
  - tarefa (string, obrigatório): título (ou parte do título) da tarefa.
  - itens (lista de textos, obrigatório): itens a adicionar, na ordem.
  - projeto (string, opcional): nome do projeto, pra achar a tarefa certa quando o título é ambíguo.

Retorna: o checklist completo atualizado.`,
        inputSchema: {
          tarefa: z.string().min(1).max(200).describe("Título (ou parte do título) da tarefa."),
          itens: z
            .array(z.string().min(1).max(300))
            .min(1)
            .max(50)
            .describe("Itens do checklist, na ordem."),
          projeto: z.string().max(200).optional().describe("Nome do projeto, pra desambiguar (opcional)."),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      async ({ tarefa, itens, projeto }, extra) => {
        try {
          const perfil = perfilDoContexto(extra as ContextoFerramenta);
          const admin = createAdminClient();
          const alvo = await tarefaUnica(admin, perfil.profileId, tarefa, projeto);
          if (!alvo.ok) return { isError: true, content: [{ type: "text", text: alvo.erro }] };

          const { data: existentes } = await admin
            .from("task_checklist_items")
            .select("position")
            .eq("task_id", alvo.id);
          const maior = (existentes ?? []).reduce((m, i) => Math.max(m, i.position as number), 0);

          const novos = itens.map((t) => t.trim()).filter(Boolean);
          const { error } = await admin.from("task_checklist_items").insert(
            novos.map((title, i) => ({ task_id: alvo.id, title, position: maior + i + 1 }))
          );
          if (error) {
            return { isError: true, content: [{ type: "text", text: `Erro ao adicionar: ${error.message}` }] };
          }

          await sincronizarChecklistNaWiki(admin, alvo.id);
          const { data: todos } = await admin
            .from("task_checklist_items")
            .select("title, done")
            .eq("task_id", alvo.id)
            .order("position");

          return {
            content: [
              {
                type: "text",
                text: `${novos.length} ${novos.length === 1 ? "item adicionado" : "itens adicionados"} ao checklist de "${alvo.title}".\n${textoDoChecklist(todos ?? [])}`,
              },
            ],
          };
        } catch (error) {
          return { isError: true, content: [{ type: "text", text: mensagemDeErro(error) }] };
        }
      }
    );

    server.registerTool(
      "now_marcar_checklist",
      {
        title: "Marcar item do checklist",
        description: `Marca (ou desmarca) um item do checklist de uma tarefa como feito.

Args:
  - tarefa (string, obrigatório): título (ou parte do título) da tarefa.
  - item (string, obrigatório): texto (ou parte do texto) do item do checklist.
  - feito (boolean, opcional): true pra marcar como feito (padrão), false pra desmarcar.
  - projeto (string, opcional): nome do projeto, pra desambiguar.

Retorna: o checklist atualizado. Se o item não for encontrado (ou bater com mais de um), lista os itens da tarefa.`,
        inputSchema: {
          tarefa: z.string().min(1).max(200).describe("Título (ou parte do título) da tarefa."),
          item: z.string().min(1).max(300).describe("Texto (ou parte do texto) do item."),
          feito: z.boolean().optional().describe("true = feito (padrão); false = desmarcar."),
          projeto: z.string().max(200).optional().describe("Nome do projeto, pra desambiguar (opcional)."),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async ({ tarefa, item, feito, projeto }, extra) => {
        try {
          const perfil = perfilDoContexto(extra as ContextoFerramenta);
          const admin = createAdminClient();
          const alvo = await tarefaUnica(admin, perfil.profileId, tarefa, projeto);
          if (!alvo.ok) return { isError: true, content: [{ type: "text", text: alvo.erro }] };

          const { data: todos } = await admin
            .from("task_checklist_items")
            .select("id, title, done")
            .eq("task_id", alvo.id)
            .order("position");
          const lista = todos ?? [];
          const termo = item.trim().toLowerCase();
          const achados = lista.filter((i) => (i.title as string).toLowerCase().includes(termo));

          if (achados.length !== 1) {
            const motivo =
              achados.length === 0
                ? `Não achei nenhum item com "${item}" no checklist de "${alvo.title}".`
                : `Mais de um item bate com "${item}". Use um texto mais específico.`;
            return {
              isError: true,
              content: [{ type: "text", text: `${motivo}\n${lista.length ? textoDoChecklist(lista) : "A tarefa não tem checklist."}` }],
            };
          }

          const novoValor = feito ?? true;
          await admin.from("task_checklist_items").update({ done: novoValor }).eq("id", achados[0].id);
          await sincronizarChecklistNaWiki(admin, alvo.id);
          const atualizados = lista.map((i) => (i.id === achados[0].id ? { ...i, done: novoValor } : i));

          return {
            content: [
              {
                type: "text",
                text: `"${achados[0].title}" ${novoValor ? "marcado como feito" : "desmarcado"}.\n${textoDoChecklist(atualizados)}`,
              },
            ],
          };
        } catch (error) {
          return { isError: true, content: [{ type: "text", text: mensagemDeErro(error) }] };
        }
      }
    );

    server.registerTool(
      "now_registrar_horas",
      {
        title: "Registrar horas numa tarefa",
        description: `Lança horas trabalhadas numa tarefa (aba "Horas"). As horas entram no Painel de quem pediu.

Args:
  - tarefa (string, obrigatório): título (ou parte do título) da tarefa.
  - horas (número, obrigatório): quantidade de horas, ex: 1.5 pra 1h30.
  - nota (string, opcional): o que foi feito nesse tempo.
  - projeto (string, opcional): nome do projeto, pra desambiguar.

Retorna: confirmação com o total de horas da tarefa.`,
        inputSchema: {
          tarefa: z.string().min(1).max(200).describe("Título (ou parte do título) da tarefa."),
          horas: z.number().positive().max(24).describe("Horas trabalhadas (ex: 1.5 = 1h30)."),
          nota: z.string().max(500).optional().describe("O que foi feito (opcional)."),
          projeto: z.string().max(200).optional().describe("Nome do projeto, pra desambiguar (opcional)."),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      async ({ tarefa, horas, nota, projeto }, extra) => {
        try {
          const perfil = perfilDoContexto(extra as ContextoFerramenta);
          const admin = createAdminClient();
          const alvo = await tarefaUnica(admin, perfil.profileId, tarefa, projeto);
          if (!alvo.ok) return { isError: true, content: [{ type: "text", text: alvo.erro }] };

          // Mesmo rótulo que a tela usa (o usuário de login), pra as horas
          // contarem no Painel da pessoa.
          const { error } = await admin.from("task_hours").insert({
            task_id: alvo.id,
            hours: horas,
            note: nota?.trim() || null,
            created_by_label: perfil.username ?? perfil.nome,
          });
          if (error) {
            return { isError: true, content: [{ type: "text", text: `Erro ao lançar horas: ${error.message}` }] };
          }

          const [{ data: tarefaRow }, { data: lancamentos }] = await Promise.all([
            admin.from("tasks").select("page_id").eq("id", alvo.id).maybeSingle(),
            admin.from("task_hours").select("*").eq("task_id", alvo.id).order("created_at", { ascending: false }),
          ]);
          await syncHorasWiki(admin, tarefaRow?.page_id ?? null, (lancamentos ?? []) as TaskHourEntry[]).catch(() => {});
          const total = (lancamentos ?? []).reduce((s, l) => s + Number(l.hours), 0);

          return {
            content: [
              {
                type: "text",
                text: `${horas.toLocaleString("pt-BR")}h lançadas em "${alvo.title}". Total da tarefa: ${total.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}h.`,
              },
            ],
          };
        } catch (error) {
          return { isError: true, content: [{ type: "text", text: mensagemDeErro(error) }] };
        }
      }
    );

    server.registerTool(
      "now_anexar_arquivo",
      {
        title: "Anexar arquivo numa tarefa",
        description: `Anexa um arquivo numa tarefa (aba "Anexos", que tem duas pastas: referência e entrega).

Mande o conteúdo de UM destes jeitos:
  - conteudo_texto: pra arquivos de texto que você mesmo gerou (roteiro, briefing, lista, .md, .txt, .csv...).
  - conteudo_base64: pra arquivos binários (PDF, imagem, planilha), com os bytes em base64.
Limite: 10 MB.

Args:
  - tarefa (string, obrigatório): título (ou parte do título) da tarefa.
  - nome_arquivo (string, obrigatório): nome com extensão, ex: "briefing.md" ou "proposta.pdf".
  - conteudo_texto (string, opcional): conteúdo em texto.
  - conteudo_base64 (string, opcional): conteúdo binário em base64.
  - pasta (opcional): "referencia" (padrão: briefing, material de apoio) ou "entrega" (o trabalho pronto).
  - projeto (string, opcional): nome do projeto, pra desambiguar.

Retorna: confirmação com o link do arquivo.`,
        inputSchema: {
          tarefa: z.string().min(1).max(200).describe("Título (ou parte do título) da tarefa."),
          nome_arquivo: z.string().min(1).max(200).describe('Nome do arquivo com extensão (ex: "briefing.md").'),
          conteudo_texto: z.string().max(2_000_000).optional().describe("Conteúdo em texto (arquivos de texto)."),
          conteudo_base64: z.string().max(14_000_000).optional().describe("Conteúdo binário em base64 (PDF, imagem...)."),
          pasta: z.enum(["referencia", "entrega"]).optional().describe('Pasta do anexo: "referencia" (padrão) ou "entrega".'),
          projeto: z.string().max(200).optional().describe("Nome do projeto, pra desambiguar (opcional)."),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      async ({ tarefa, nome_arquivo, conteudo_texto, conteudo_base64, pasta, projeto }, extra) => {
        try {
          const perfil = perfilDoContexto(extra as ContextoFerramenta);
          const admin = createAdminClient();

          if ((conteudo_texto == null) === (conteudo_base64 == null)) {
            return {
              isError: true,
              content: [{ type: "text", text: 'Mande o conteúdo em "conteudo_texto" OU em "conteudo_base64" (um dos dois).' }],
            };
          }

          const alvo = await tarefaUnica(admin, perfil.profileId, tarefa, projeto);
          if (!alvo.ok) return { isError: true, content: [{ type: "text", text: alvo.erro }] };

          const bytes =
            conteudo_texto != null
              ? Buffer.from(conteudo_texto, "utf-8")
              : Buffer.from(conteudo_base64 as string, "base64");
          if (bytes.length === 0) {
            return { isError: true, content: [{ type: "text", text: "O arquivo está vazio." }] };
          }
          if (bytes.length > 10 * 1024 * 1024) {
            return { isError: true, content: [{ type: "text", text: "O arquivo passa de 10 MB." }] };
          }

          const nome = nome_arquivo.trim();
          const seguro =
            nome
              .normalize("NFD")
              .replace(/[̀-ͯ]/g, "")
              .replace(/[^a-zA-Z0-9._-]+/g, "-")
              .slice(-100) || "arquivo";
          const caminho = `${alvo.id}/${Date.now()}-${seguro}`;
          const { error: erroUpload } = await admin.storage
            .from("task-attachments")
            .upload(caminho, bytes, { contentType: tipoDoArquivo(nome, conteudo_texto != null) });
          if (erroUpload) {
            return { isError: true, content: [{ type: "text", text: `Erro ao enviar o arquivo: ${erroUpload.message}` }] };
          }

          const { error } = await admin.from("task_attachments").insert({
            task_id: alvo.id,
            file_name: nome,
            file_path: caminho,
            uploaded_by_label: `${perfil.nome} (via IA)`,
            pasta: pasta ?? "referencia",
          });
          if (error) {
            return { isError: true, content: [{ type: "text", text: `Erro ao registrar o anexo: ${error.message}` }] };
          }

          const [{ data: tarefaRow }, { data: anexos }] = await Promise.all([
            admin.from("tasks").select("page_id").eq("id", alvo.id).maybeSingle(),
            admin.from("task_attachments").select("*").eq("task_id", alvo.id).order("created_at"),
          ]);
          await syncAnexosWiki(admin, tarefaRow?.page_id ?? null, (anexos ?? []) as TaskAttachment[]).catch(() => {});
          // Link protegido: abre só pra quem está logado no d.hub.
          const url = `${process.env.NEXT_PUBLIC_SITE_URL ?? "https://sistema-tarefas-five.vercel.app"}${linkDoArquivo("task-attachments", caminho)}`;

          return {
            content: [{ type: "text", text: `Arquivo "${nome}" anexado em "${alvo.title}" (${pasta === "entrega" ? "entrega" : "referência"}). ${url}` }],
          };
        } catch (error) {
          return { isError: true, content: [{ type: "text", text: mensagemDeErro(error) }] };
        }
      }
    );
  },
  {},
  {
    basePath: "/api",
    maxDuration: 60,
    verboseLogs: false,
  }
);

const verifyToken = async (
  _req: Request,
  bearerToken?: string
): Promise<AuthInfo | undefined> => {
  if (!bearerToken) return undefined;

  const perfil = await verificarTokenPessoal(bearerToken);
  if (!perfil) return undefined;

  return {
    token: bearerToken,
    scopes: ["now_organiza"],
    clientId: perfil.profileId,
    extra: {
      profileId: perfil.profileId,
      nome: perfil.nome,
      username: perfil.username,
    },
  };
};

// resourceMetadataPath: no 401, aponta pros metadados OAuth deste recurso —
// é por ali que o ChatGPT descobre como fazer login (ver lib/oauth.ts).
// Quem conecta com o token no cabeçalho (Claude) nem passa por isso.
const authHandler = withMcpAuth(handler, verifyToken, {
  required: true,
  resourceMetadataPath: "/.well-known/oauth-protected-resource/api/mcp",
});

export { authHandler as GET, authHandler as POST };

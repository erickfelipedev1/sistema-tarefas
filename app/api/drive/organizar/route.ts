import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { arquivosSoltos, driveConfigurado, moverArquivo, pastaDoCliente, tokenDoDrive } from "@/lib/google-drive";
import { idDoDriveDoAnexo, PREFIXO_DO_DRIVE } from "@/lib/anexos";
import { idDaGravacaoNoDrive } from "@/lib/atas";

// Arrumação do Google Drive: leva os arquivos que estão soltos na pasta
// principal pra subpasta do cliente de cada um. Abrir (GET) só mostra o que
// seria movido; mover é no botão (POST). Pode rodar quantas vezes quiser: só
// mexe no que ainda está solto. Links e permissões não mudam.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TEMPO_DE_TRABALHO = 40_000;
const JUNTOS = 5;

async function podeArrumar() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
  return !!(data?.ve_tudo || data?.executa_pedidos_dhub);
}

type Linha = Record<string, unknown>;

async function lerTudo(consulta: (de: number, ate: number) => PromiseLike<{ data: unknown; error: unknown }>) {
  const linhas: Linha[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await consulta(de, de + 999);
    if (error) throw new Error("Não consegui ler o banco.");
    const pagina = (data ?? []) as Linha[];
    linhas.push(...pagina);
    if (pagina.length < 1000) return linhas;
  }
}

// Código do arquivo no Drive → cliente dele. Arquivo sem cliente fica de fora.
async function donosDosArquivos() {
  const admin = createAdminClient();
  const donos = new Map<string, string>();
  const anotar = (id: unknown, projeto: unknown) => {
    if (typeof id === "string" && id && typeof projeto === "string" && !donos.has(id)) donos.set(id, projeto);
  };

  const posts = await lerTudo((de, ate) => admin.from("posts").select("id, project_id, media").order("id").range(de, ate));
  for (const p of posts) {
    for (const m of (Array.isArray(p.media) ? p.media : []) as Linha[]) {
      if (m?.source === "drive") anotar(m.drive_id, p.project_id);
    }
  }

  const anexos = await lerTudo((de, ate) =>
    admin
      .from("task_attachments")
      .select("id, file_path, tasks(project_id)")
      .like("file_path", `${PREFIXO_DO_DRIVE}%`)
      .order("id")
      .range(de, ate)
  );
  for (const a of anexos) {
    const tarefa = (Array.isArray(a.tasks) ? a.tasks[0] : a.tasks) as Linha | null;
    anotar(idDoDriveDoAnexo(String(a.file_path)), tarefa?.project_id);
  }

  const arquivos = await lerTudo((de, ate) =>
    admin
      .from("drive_files")
      .select("id, file_path, project_id")
      .like("file_path", `${PREFIXO_DO_DRIVE}%`)
      .order("id")
      .range(de, ate)
  );
  for (const a of arquivos) anotar(idDoDriveDoAnexo(String(a.file_path)), a.project_id);

  const atas = await lerTudo((de, ate) =>
    admin.from("atas").select("id, audio_path, project_id").like("audio_path", "%/drive-%").order("id").range(de, ate)
  );
  for (const a of atas) anotar(idDaGravacaoNoDrive(a.audio_path as string), a.project_id);

  const projetos = await lerTudo((de, ate) => admin.from("projects").select("id, name").order("id").range(de, ate));
  const nomes = new Map(projetos.map((p) => [String(p.id), String(p.name ?? "")]));
  return { donos, nomes };
}

// O que ainda está solto e tem cliente, separado por cliente.
async function levantar(token: string) {
  const [{ raiz, ids }, { donos, nomes }] = await Promise.all([arquivosSoltos(token), donosDosArquivos()]);
  const porCliente = new Map<string, string[]>();
  let semCliente = 0;
  for (const id of ids) {
    const projeto = donos.get(id);
    if (!projeto || !nomes.has(projeto)) {
      semCliente += 1;
      continue;
    }
    porCliente.set(projeto, [...(porCliente.get(projeto) ?? []), id]);
  }
  const grupos = Array.from(porCliente, ([projeto, arquivos]) => ({ projeto, nome: nomes.get(projeto)!, arquivos })).sort(
    (a, b) => a.nome.localeCompare(b.nome, "pt-BR")
  );
  return { raiz, grupos, semCliente, total: grupos.reduce((n, g) => n + g.arquivos.length, 0) };
}

const escapar = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function pagina(corpo: string, status = 200) {
  return new NextResponse(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Organizar o Drive · d.hub</title>
<style>body{font-family:system-ui,sans-serif;max-width:520px;margin:40px auto;padding:0 16px;line-height:1.5;color:#111;background:#fff}
table{width:100%;border-collapse:collapse;margin:16px 0}td{padding:6px 0;border-bottom:1px solid #ddd}td+td{text-align:right}
button{font:inherit;padding:10px 18px;border:0;border-radius:8px;background:#111;color:#fff;cursor:pointer}a{color:inherit}
@media(prefers-color-scheme:dark){body{color:#eee;background:#111}td{border-color:#333}button{background:#eee;color:#111}}</style></head>
<body><h1>Organizar o Google Drive</h1>${corpo}</body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
  );
}

function resumo(estado: Awaited<ReturnType<typeof levantar>>, aviso = "") {
  const soltos = estado.semCliente
    ? `<p>${estado.semCliente} arquivo(s) sem cliente continuam na pasta principal.</p>`
    : "";
  if (!estado.total) return pagina(`${aviso}<p><strong>Tudo organizado.</strong></p>${soltos}<p><a href="/board">Voltar pro d.hub</a></p>`);
  const linhas = estado.grupos.map((g) => `<tr><td>${escapar(g.nome)}</td><td>${g.arquivos.length}</td></tr>`).join("");
  return pagina(
    `${aviso}<p>${estado.total} arquivo(s) soltos na pasta principal vão pra pasta do cliente. Os links continuam funcionando.</p>
<table>${linhas}</table>${soltos}<form method="post" onsubmit="var b=this.querySelector('button');b.disabled=true;b.textContent='Movendo...'"><button>Mover agora</button></form>`
  );
}

function falha(e: unknown) {
  return pagina(`<p>${escapar(e instanceof Error ? e.message : "Algo deu errado.")}</p>`, 500);
}

export async function GET() {
  if (!(await podeArrumar())) return pagina("<p>Entre no d.hub com uma conta de líder e abra esta página de novo.</p>", 403);
  if (!driveConfigurado()) return pagina("<p>O Google Drive não está configurado.</p>", 503);
  try {
    return resumo(await levantar(await tokenDoDrive()));
  } catch (e) {
    return falha(e);
  }
}

export async function POST(request: NextRequest) {
  // Só o botão desta própria página pode mandar mover.
  const origem = request.headers.get("origin");
  let mesmaOrigem = false;
  try {
    mesmaOrigem = !!origem && new URL(origem).host === request.headers.get("host");
  } catch {
    mesmaOrigem = false;
  }
  if (!mesmaOrigem || !(await podeArrumar())) return pagina("<p>Pedido não autorizado.</p>", 403);
  if (!driveConfigurado()) return pagina("<p>O Google Drive não está configurado.</p>", 503);

  try {
    const inicio = Date.now();
    const temTempo = () => Date.now() - inicio < TEMPO_DE_TRABALHO;
    const token = await tokenDoDrive();
    const { raiz, grupos } = await levantar(token);
    let movidos = 0;
    let falhas = 0;
    for (const grupo of grupos) {
      if (!temTempo()) break;
      // Um cliente que falhar não pode travar os outros.
      const pasta = await pastaDoCliente(token, raiz, { id: grupo.projeto, nome: grupo.nome }).catch(() => null);
      if (!pasta) {
        falhas += grupo.arquivos.length;
        continue;
      }
      for (let i = 0; i < grupo.arquivos.length && temTempo(); i += JUNTOS) {
        const resultados = await Promise.all(
          grupo.arquivos.slice(i, i + JUNTOS).map((id) => moverArquivo(token, id, raiz, pasta).catch(() => false))
        );
        movidos += resultados.filter(Boolean).length;
        falhas += resultados.filter((ok) => !ok).length;
      }
    }
    const aviso = `<p><strong>${movidos} arquivo(s) movidos.</strong>${falhas ? ` ${falhas} não deu pra mover.` : ""} Se ainda sobrar algum abaixo, clique de novo.</p>`;
    return resumo(await levantar(token), aviso);
  } catch (e) {
    return falha(e);
  }
}

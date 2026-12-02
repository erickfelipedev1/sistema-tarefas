// Google Drive — só no servidor. Os vídeos grandes dos posts vão pra uma pasta
// do Drive da conta que autorizou o d.hub (OAuth, com a cota dessa conta).
// Nada daqui vai pro navegador: as chaves ficam em variáveis de ambiente.
//
//   GOOGLE_DRIVE_CLIENT_ID      id da credencial OAuth (Google Cloud)
//   GOOGLE_DRIVE_CLIENT_SECRET  segredo da credencial
//   GOOGLE_DRIVE_REFRESH_TOKEN  token de longa duração da conta dona dos vídeos
//   GOOGLE_DRIVE_FOLDER_ID      (opcional) pasta fixa; sem isso o d.hub cria e
//                               usa a pasta "d.hub - videos dos posts"
//
// O escopo é "drive.file": o d.hub só enxerga os arquivos que ele mesmo criou
// — nunca o resto do seu Drive. Passo a passo em docs/GOOGLE_DRIVE.md.

const URL_DO_TOKEN = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/drive/v3";
const NOME_DA_PASTA = "d.hub - videos dos posts";
// Marca gravada em cada arquivo que o d.hub cria: só arquivo com essa marca
// pode ser liberado ou apagado por aqui.
const MARCA = { origem: "dhub-posts" };

let tokenEmCache: { valor: string; expiraEm: number } | null = null;
let pastaEmCache: string | null = null;

export function driveConfigurado(): boolean {
  return !!(
    process.env.GOOGLE_DRIVE_CLIENT_ID &&
    process.env.GOOGLE_DRIVE_CLIENT_SECRET &&
    process.env.GOOGLE_DRIVE_REFRESH_TOKEN
  );
}

// Token de acesso (dura 1h), renovado com o token de longa duração.
export async function tokenDoDrive(): Promise<string> {
  if (tokenEmCache && tokenEmCache.expiraEm > Date.now() + 60_000) return tokenEmCache.valor;
  const resposta = await fetch(URL_DO_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_DRIVE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_DRIVE_CLIENT_SECRET ?? "",
      refresh_token: process.env.GOOGLE_DRIVE_REFRESH_TOKEN ?? "",
      grant_type: "refresh_token",
    }),
    cache: "no-store",
  });
  const dados = (await resposta.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!resposta.ok || !dados.access_token) {
    throw new Error(`O Google recusou a autorização do Drive (${dados.error ?? resposta.status}). Gere o token de novo.`);
  }
  tokenEmCache = { valor: dados.access_token, expiraEm: Date.now() + (dados.expires_in ?? 3600) * 1000 };
  return dados.access_token;
}

// A pasta dos vídeos: a fixa (se configurada) ou a que o d.hub cria sozinho.
export async function pastaDosVideos(token: string): Promise<string> {
  const fixa = process.env.GOOGLE_DRIVE_FOLDER_ID;
  if (fixa) return fixa;
  if (pastaEmCache) return pastaEmCache;
  const cabecalho = { Authorization: `Bearer ${token}` };
  const consulta = encodeURIComponent(
    `name = '${NOME_DA_PASTA}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const lista = await fetch(`${API}/files?q=${consulta}&fields=files(id)&pageSize=1`, {
    headers: cabecalho,
    cache: "no-store",
  });
  if (lista.ok) {
    const { files } = (await lista.json()) as { files?: { id: string }[] };
    if (files?.[0]?.id) return (pastaEmCache = files[0].id);
  }
  const criada = await fetch(`${API}/files?fields=id`, {
    method: "POST",
    headers: { ...cabecalho, "Content-Type": "application/json" },
    body: JSON.stringify({ name: NOME_DA_PASTA, mimeType: "application/vnd.google-apps.folder" }),
    cache: "no-store",
  });
  const dados = (await criada.json().catch(() => ({}))) as { id?: string };
  if (!criada.ok || !dados.id) throw new Error("Não deu pra criar a pasta dos vídeos no Drive.");
  return (pastaEmCache = dados.id);
}

// Marca da subpasta de um cliente: a busca é pelo código do cliente, então
// renomear o cliente (ou a pasta) não cria pasta repetida. A subpasta não leva
// a MARCA dos arquivos de propósito: assim ela nunca pode ser apagada por aqui.
const MARCA_DO_CLIENTE = "dhubCliente";

export type ClienteDaPasta = { id: string; nome: string };

// A subpasta do cliente dentro da pasta principal; cria se ainda não existe.
// Sem cache: se alguém jogar a pasta na lixeira, o próximo envio cria outra em
// vez de guardar o arquivo dentro da pasta apagada.
export async function pastaDoCliente(token: string, raiz: string, cliente: ClienteDaPasta): Promise<string> {
  const cabecalho = { Authorization: `Bearer ${token}` };
  const nome = cliente.nome.replace(/[\u0000-\u001f\u007f/\\]/g, " ").trim().slice(0, 150) || "Cliente";
  const consulta = encodeURIComponent(
    `'${raiz}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false and appProperties has { key='${MARCA_DO_CLIENTE}' and value='${cliente.id}' }`
  );
  const lista = await fetch(
    `${API}/files?q=${consulta}&orderBy=createdTime&fields=files(id,name)&pageSize=1&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    { headers: cabecalho, cache: "no-store" }
  );
  // Não conseguiu procurar: não cria outra às cegas.
  if (!lista.ok) throw new Error("Não deu pra procurar a pasta do cliente no Drive.");
  const { files } = (await lista.json()) as { files?: { id: string; name: string }[] };
  const achada = files?.[0];
  if (achada) {
    if (achada.name !== nome) {
      await fetch(`${API}/files/${encodeURIComponent(achada.id)}?supportsAllDrives=true`, {
        method: "PATCH",
        headers: { ...cabecalho, "Content-Type": "application/json" },
        body: JSON.stringify({ name: nome }),
        cache: "no-store",
      }).catch(() => undefined);
    }
    return achada.id;
  }
  const criada = await fetch(`${API}/files?fields=id&supportsAllDrives=true`, {
    method: "POST",
    headers: { ...cabecalho, "Content-Type": "application/json" },
    body: JSON.stringify({
      name: nome,
      mimeType: "application/vnd.google-apps.folder",
      parents: [raiz],
      appProperties: { [MARCA_DO_CLIENTE]: cliente.id },
    }),
    cache: "no-store",
  });
  const dados = (await criada.json().catch(() => ({}))) as { id?: string };
  if (!criada.ok || !dados.id) throw new Error("Não deu pra criar a pasta do cliente no Drive.");
  return dados.id;
}

// Onde o envio cai: a subpasta do cliente ou, sem cliente (ou se a subpasta
// falhar), a pasta principal. A organização nunca pode impedir um envio.
async function pastaDeDestino(token: string, cliente?: ClienteDaPasta | null): Promise<string> {
  const raiz = await pastaDosVideos(token);
  if (!cliente) return raiz;
  return pastaDoCliente(token, raiz, cliente).catch(() => raiz);
}

// Ids dos arquivos que ainda estão soltos na pasta principal.
export async function arquivosSoltos(token: string): Promise<{ raiz: string; ids: string[] }> {
  const raiz = await pastaDosVideos(token);
  const consulta = encodeURIComponent(
    `'${raiz}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`
  );
  const ids: string[] = [];
  let pagina = "";
  do {
    const resposta = await fetch(
      `${API}/files?q=${consulta}&fields=nextPageToken,files(id)&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${pagina ? `&pageToken=${encodeURIComponent(pagina)}` : ""}`,
      { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
    );
    if (!resposta.ok) throw new Error(`Não deu pra listar a pasta do Drive (${resposta.status}).`);
    const dados = (await resposta.json()) as { nextPageToken?: string; files?: { id: string }[] };
    ids.push(...(dados.files ?? []).map((f) => f.id));
    pagina = dados.nextPageToken ?? "";
  } while (pagina);
  return { raiz, ids };
}

// Muda o arquivo de pasta. O código, o link e as permissões continuam os mesmos.
export async function moverArquivo(token: string, id: string, de: string, para: string): Promise<boolean> {
  const resposta = await fetch(
    `${API}/files/${encodeURIComponent(id)}?addParents=${encodeURIComponent(para)}&removeParents=${encodeURIComponent(de)}&fields=id&supportsAllDrives=true`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: "{}",
      cache: "no-store",
    }
  );
  return resposta.ok;
}

// Abre a sessão de envio (resumível). O navegador manda o arquivo direto pro
// Google por essa URL, em pedaços — o arquivo não passa pelo servidor do
// d.hub (a Vercel não aceita corpo grande). "origem" é o endereço do d.hub no
// navegador: o Google só libera o envio direto (CORS) pra essa origem.
export async function abrirSessaoDeEnvio(opcoes: {
  nome: string;
  tipoMime: string;
  tamanho: number;
  origem: string;
  cliente?: ClienteDaPasta | null;
}): Promise<string> {
  const token = await tokenDoDrive();
  const abrir = async (pasta: string) =>
    fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id&supportsAllDrives=true", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": opcoes.tipoMime,
        "X-Upload-Content-Length": String(opcoes.tamanho),
        Origin: opcoes.origem,
      },
      body: JSON.stringify({ name: opcoes.nome, parents: [pasta], appProperties: MARCA }),
      cache: "no-store",
    });
  let resposta = await abrir(await pastaDeDestino(token, opcoes.cliente));
  // A pasta guardada na memória pode ter sido apagada ou ido pra lixeira:
  // esquece e procura (ou cria) de novo, uma vez.
  if (resposta.status === 404 && !process.env.GOOGLE_DRIVE_FOLDER_ID) {
    pastaEmCache = null;
    resposta = await abrir(await pastaDeDestino(token, opcoes.cliente));
  }
  const sessao = resposta.headers.get("location");
  if (!resposta.ok || !sessao) {
    throw new Error(`O Drive não abriu o envio (${resposta.status}). Confira a autorização e o espaço da conta.`);
  }
  return sessao;
}

// Só mexe em arquivo que o d.hub criou: tem a marca, é vídeo e não está na
// lixeira. (Com o escopo drive.file o app nem enxerga o resto do Drive; a marca
// é a segunda trava.)
async function conferirArquivoDoDhub(id: string, cabecalho: Record<string, string>, soVideo = true) {
  const arquivo = await fetch(
    `${API}/files/${encodeURIComponent(id)}?fields=id,mimeType,trashed,appProperties&supportsAllDrives=true`,
    { headers: cabecalho, cache: "no-store" }
  );
  const dados = (await arquivo.json().catch(() => ({}))) as {
    mimeType?: string;
    trashed?: boolean;
    appProperties?: Record<string, string>;
  };
  if (
    !arquivo.ok ||
    dados.trashed ||
    (soVideo && !dados.mimeType?.startsWith("video/")) ||
    dados.appProperties?.origem !== MARCA.origem
  ) {
    throw new Error(soVideo ? "Esse arquivo não é um vídeo enviado pelo d.hub." : "Esse arquivo não foi enviado pelo d.hub.");
  }
}

// Joga o vídeo na lixeira do Drive (envio que não chegou a virar post).
// "soVideo" = false pros anexos grandes das tarefas (qualquer tipo de arquivo).
export async function descartarArquivo(id: string, soVideo = true): Promise<void> {
  const token = await tokenDoDrive();
  const cabecalho = { Authorization: `Bearer ${token}` };
  await conferirArquivoDoDhub(id, cabecalho, soVideo);
  const resposta = await fetch(`${API}/files/${encodeURIComponent(id)}?supportsAllDrives=true`, {
    method: "PATCH",
    headers: { ...cabecalho, "Content-Type": "application/json" },
    body: JSON.stringify({ trashed: true }),
    cache: "no-store",
  });
  if (!resposta.ok) throw new Error("Não deu pra descartar o vídeo no Drive.");
}

// Depois do envio: libera pra "qualquer pessoa com o link" poder assistir (o
// preview do post e o portal do cliente tocam sem login).
export async function liberarArquivo(id: string, soVideo = true): Promise<void> {
  const token = await tokenDoDrive();
  const cabecalho = { Authorization: `Bearer ${token}` };
  await conferirArquivoDoDhub(id, cabecalho, soVideo);
  const permissao = await fetch(`${API}/files/${encodeURIComponent(id)}/permissions?supportsAllDrives=true`, {
    method: "POST",
    headers: { ...cabecalho, "Content-Type": "application/json" },
    body: JSON.stringify({ role: "reader", type: "anyone", allowFileDiscovery: false }),
    cache: "no-store",
  });
  if (!permissao.ok) throw new Error("Não deu pra liberar o vídeo no Drive.");
}

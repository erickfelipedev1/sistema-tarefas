"use server";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { abrirSessaoDeEnvio, descartarArquivo, driveConfigurado, liberarArquivo } from "@/lib/google-drive";

// Server Actions do envio de vídeo grande pro Google Drive (lib/google-drive.ts).
// Só quem está logado no d.hub usa. O arquivo em si nunca passa por aqui: a
// action só abre a sessão de envio e, no fim, libera o vídeo pra visualização.

const ID_DO_DRIVE = /^[A-Za-z0-9_-]{10,100}$/;
const TAMANHO_MAXIMO = 5 * 1024 * 1024 * 1024; // 5 GB
// Formatos de vídeo aceitos (celular, câmera e editores).
const TIPOS_ACEITOS = new Set([
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-m4v",
  "video/x-matroska",
  "video/mpeg",
  "video/3gpp",
]);

async function logado() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return !!user;
}

// O cliente do envio, lido no banco com a sessão da própria pessoa (o nome da
// pasta nunca vem do navegador). Sem cliente, o arquivo fica na pasta principal.
async function clienteDoEnvio(projectId?: string | null) {
  if (typeof projectId !== "string" || !/^[0-9a-f-]{36}$/i.test(projectId)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("projects").select("id, name").eq("id", projectId).maybeSingle();
  return data ? { id: data.id as string, nome: String(data.name ?? "") } : null;
}

export type SessaoDeEnvio = { url: string } | { erro: string; naoConfigurado?: boolean };

export async function iniciarEnvioParaODrive(
  nome: string,
  tamanho: number,
  tipoMime: string,
  projectId?: string | null
): Promise<SessaoDeEnvio> {
  if (!(await logado())) return { erro: "Sessão expirada. Entre de novo." };
  if (!driveConfigurado()) {
    return { erro: "O Google Drive ainda não foi configurado no d.hub.", naoConfigurado: true };
  }
  if (typeof tipoMime !== "string" || !TIPOS_ACEITOS.has(tipoMime.toLowerCase())) {
    return { erro: "Formato de vídeo não aceito. Use .mp4, .mov, .webm, .m4v ou .mkv." };
  }
  if (!Number.isInteger(tamanho) || tamanho < 1 || tamanho > TAMANHO_MAXIMO) {
    return { erro: "O vídeo passa do tamanho máximo aceito (5 GB)." };
  }
  // Nome limpo: sem caracteres de controle nem barras.
  const limpo = String(nome ?? "video")
    .replace(/[\u0000-\u001f\u007f/\\]/g, " ")
    .trim()
    .slice(0, 150);

  // O envio direto do navegador só é liberado pelo Google pra origem do d.hub.
  const cabecalhos = await headers();
  const host = cabecalhos.get("host") ?? "";
  const origemPedida = cabecalhos.get("origin");
  const origem = origemPedida ?? `https://${host}`;
  try {
    if (new URL(origem).host !== host) return { erro: "Origem do pedido não confere." };
  } catch {
    return { erro: "Origem do pedido inválida." };
  }

  try {
    const cliente = await clienteDoEnvio(projectId);
    const url = await abrirSessaoDeEnvio({ nome: limpo || "video", tipoMime: tipoMime.toLowerCase(), tamanho, origem, cliente });
    return { url };
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "Não deu pra abrir o envio pro Drive." };
  }
}

export async function liberarVideoDoDrive(id: string): Promise<{ id: string } | { erro: string }> {
  if (!(await logado())) return { erro: "Sessão expirada. Entre de novo." };
  if (typeof id !== "string" || !ID_DO_DRIVE.test(id)) return { erro: "Código do vídeo inválido." };
  try {
    await liberarArquivo(id);
    return { id };
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "Não deu pra liberar o vídeo no Drive." };
  }
}

// Envio que não chegou a virar post (o salvar falhou depois): joga o vídeo na
// lixeira do Drive pra não ficar arquivo público sem dono.
export async function descartarVideoDoDrive(id: string): Promise<void> {
  if (!(await logado())) return;
  if (typeof id !== "string" || !ID_DO_DRIVE.test(id)) return;
  try {
    await descartarArquivo(id);
  } catch {
    // Melhor esforço: o arquivo fica na pasta "d.hub - videos dos posts".
  }
}

// Anexo grande de tarefa (passa do limite do Supabase): qualquer tipo de
// arquivo vai pro Drive, na pasta do cliente, liberado pra quem tem o link.
export async function iniciarEnvioDeAnexoParaODrive(
  nome: string,
  tamanho: number,
  tipoMime: string,
  projectId?: string | null
): Promise<SessaoDeEnvio> {
  if (!(await logado())) return { erro: "Sessão expirada. Entre de novo." };
  if (!driveConfigurado()) {
    return { erro: "O Google Drive ainda não foi configurado no d.hub.", naoConfigurado: true };
  }
  if (!Number.isInteger(tamanho) || tamanho < 1 || tamanho > TAMANHO_MAXIMO) {
    return { erro: "O arquivo passa do tamanho máximo aceito (5 GB)." };
  }
  const tipo = typeof tipoMime === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(tipoMime) ? tipoMime.toLowerCase() : "application/octet-stream";
  const limpo = String(nome ?? "arquivo")
    .replace(/[\u0000-\u001f\u007f/\\]/g, " ")
    .trim()
    .slice(0, 150);
  const cabecalhos = await headers();
  const host = cabecalhos.get("host") ?? "";
  const origem = cabecalhos.get("origin") ?? `https://${host}`;
  try {
    if (new URL(origem).host !== host) return { erro: "Origem do pedido não confere." };
  } catch {
    return { erro: "Origem do pedido inválida." };
  }
  try {
    const cliente = await clienteDoEnvio(projectId);
    const url = await abrirSessaoDeEnvio({ nome: limpo || "arquivo", tipoMime: tipo, tamanho, origem, cliente });
    return { url };
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "Não deu pra abrir o envio pro Drive." };
  }
}

export async function liberarAnexoDoDrive(id: string): Promise<{ id: string } | { erro: string }> {
  if (!(await logado())) return { erro: "Sessão expirada. Entre de novo." };
  if (typeof id !== "string" || !ID_DO_DRIVE.test(id)) return { erro: "Código do arquivo inválido." };
  try {
    await liberarArquivo(id, false);
    return { id };
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "Não deu pra liberar o arquivo no Drive." };
  }
}

// Anexo do Drive removido da tarefa (ou envio que não virou anexo): vai pra lixeira do Drive.
export async function descartarAnexoDoDrive(id: string): Promise<void> {
  if (!(await logado())) return;
  if (typeof id !== "string" || !ID_DO_DRIVE.test(id)) return;
  try {
    await descartarArquivo(id, false);
  } catch {
    // Melhor esforço.
  }
}

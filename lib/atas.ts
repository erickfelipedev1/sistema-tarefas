// Coisas das atas de reunião (migration 0082) usadas no navegador e no servidor.

// Bucket privado das gravações: <ata>/<arquivo>.
export const BUCKET_DAS_GRAVACOES = "ata-audio";

// Gravação que passa disso não cabe no Supabase (o limite de arquivo dele é 50 MB):
// vai pro Google Drive do d.hub.
export const LIMITE_DA_GRAVACAO_MB = 45;

// No Drive, a ata guarda "<ata>/drive-<código>" em audio_path (o banco exige o
// prefixo da pasta da ata). Devolve o código do arquivo no Drive, ou null se a
// gravação está no bucket.
export function idDaGravacaoNoDrive(audioPath: string | null | undefined): string | null {
  const m = /^[0-9a-f-]{36}\/drive-([A-Za-z0-9_-]{10,100})$/i.exec(audioPath ?? "");
  return m ? m[1] : null;
}

export function caminhoDaGravacaoNoDrive(ataId: string, idNoDrive: string): string {
  return `${ataId}/drive-${idNoDrive}`;
}

// "1h 05min" / "12min 30s" a partir de segundos.
export function duracaoLegivel(segundos: number | null | undefined): string {
  if (!segundos || segundos < 0) return "";
  const h = Math.floor(segundos / 3600);
  const m = Math.floor((segundos % 3600) / 60);
  const s = Math.floor(segundos % 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}min`;
  if (m > 0) return `${m}min ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

// Arquivos anexados à ata (migration 0141): bucket privado, <ata>/<arquivo>.
export const BUCKET_DOS_ARQUIVOS = "ata-arquivos";
export const LIMITE_DO_ARQUIVO_MB = 45;

// Extensão → tipo aceito pelo bucket. O tipo sai do nome: alguns aparelhos
// mandam o arquivo sem tipo (ou com um tipo genérico).
const TIPOS_DOS_ARQUIVOS: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  csv: "text/csv",
};

export const ACEITOS_NA_ATA = Object.keys(TIPOS_DOS_ARQUIVOS).map((e) => `.${e}`).join(",");

export function tipoDoArquivoDaAta(nome: string): string | null {
  const ext = nome.split(".").pop()?.toLowerCase() ?? "";
  return TIPOS_DOS_ARQUIVOS[ext] ?? null;
}

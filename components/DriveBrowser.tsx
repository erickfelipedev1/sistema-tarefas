"use client";

import { linkDoArquivo } from "@/lib/arquivos";
import { idDoDriveDoAnexo, linkDoAnexo, PREFIXO_DO_DRIVE } from "@/lib/anexos";
import { enviarAnexoParaODrive, LIMITE_DO_SUPABASE } from "@/lib/drive-upload";
import { descartarAnexoDoDrive } from "@/lib/actions/drive";
import { nomeSeguro } from "@/lib/nome-arquivo";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { DriveFile, DriveFolder } from "@/lib/types";
import { formatarTamanho } from "@/lib/format";
import { tipoArquivo } from "@/lib/files";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { FolderIcon, PlusIcon, Trash2Icon } from "./ui/icons";

export default function DriveBrowser({
  projectId,
  currentUserId,
  currentUserLabel,
  owned = false,
}: {
  projectId: string | null;
  currentUserId: string;
  currentUserLabel: string;
  // true = "Meus arquivos" (privado, só o dono vê). false = "Compartilhados"
  // ou o drive de um projeto (todo mundo vê, como já era).
  owned?: boolean;
}) {
  const supabase = createClient();
  const [folderId, setFolderId] = useState<string | null>(null);
  const [caminho, setCaminho] = useState<{ id: string; name: string }[]>([]);
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [progresso, setProgresso] = useState<string | null>(null);

  // Bucket separado pros arquivos privados (o de "Compartilhados"/projetos
  // continua no bucket público de sempre).
  const bucket = owned ? "drive-files-private" : "drive-files";
  const donoEsperado = owned ? currentUserId : null;

  // Guarda a pasta atual numa ref pra o listener de realtime (que não é
  // recriado a cada navegação) sempre saber comparar com o valor certo.
  const folderIdRef = useRef<string | null>(null);
  useEffect(() => {
    folderIdRef.current = folderId;
  }, [folderId]);

  useEffect(() => {
    let ativo = true;
    setCarregando(true);
    (async () => {
      // Pastas: sempre filtradas pela pasta-mãe atual (raiz = null) e pelo
      // dono (privado x compartilhado). Na raiz, também precisam bater
      // com o projeto (ou "Geral").
      let queryPastas = supabase.from("drive_folders").select("*");
      queryPastas = folderId
        ? queryPastas.eq("parent_folder_id", folderId)
        : queryPastas.is("parent_folder_id", null);
      if (!folderId) {
        queryPastas = projectId
          ? queryPastas.eq("project_id", projectId)
          : queryPastas.is("project_id", null);
      }
      queryPastas = donoEsperado
        ? queryPastas.eq("owner_id", donoEsperado)
        : queryPastas.is("owner_id", null);

      // Arquivos: dentro de uma pasta, o folder_id já basta. Na raiz,
      // também precisam bater com o projeto (ou "Geral").
      let queryArquivos = supabase.from("drive_files").select("*");
      queryArquivos = folderId
        ? queryArquivos.eq("folder_id", folderId)
        : queryArquivos.is("folder_id", null);
      if (!folderId) {
        queryArquivos = projectId
          ? queryArquivos.eq("project_id", projectId)
          : queryArquivos.is("project_id", null);
      }
      queryArquivos = donoEsperado
        ? queryArquivos.eq("owner_id", donoEsperado)
        : queryArquivos.is("owner_id", null);

      const [{ data: pastas }, { data: arquivos }] = await Promise.all([
        queryPastas,
        queryArquivos,
      ]);

      if (ativo) {
        setFolders(
          (pastas ?? []).sort((a, b) => a.name.localeCompare(b.name))
        );
        setFiles(
          (arquivos ?? []).sort((a, b) => a.file_name.localeCompare(b.file_name))
        );
        setCarregando(false);
      }
    })();

    return () => {
      ativo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, folderId, owned]);

  useEffect(() => {
    const canalPastas = supabase
      .channel(`drive-folders-${projectId ?? "geral"}-${owned ? "meus" : "compartilhados"}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "drive_folders" },
        (payload) => {
          setFolders((current) => {
            if (payload.eventType === "INSERT") {
              const novo = payload.new as DriveFolder;
              if (
                (novo.project_id ?? null) !== projectId ||
                (novo.parent_folder_id ?? null) !== folderIdRef.current ||
                (novo.owner_id ?? null) !== donoEsperado
              )
                return current;
              if (current.some((f) => f.id === novo.id)) return current;
              return [...current, novo].sort((a, b) => a.name.localeCompare(b.name));
            }
            if (payload.eventType === "DELETE") {
              const id = (payload.old as DriveFolder).id;
              return current.filter((f) => f.id !== id);
            }
            return current;
          });
        }
      )
      .subscribe();

    const canalArquivos = supabase
      .channel(`drive-files-${projectId ?? "geral"}-${owned ? "meus" : "compartilhados"}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "drive_files" },
        (payload) => {
          setFiles((current) => {
            if (payload.eventType === "INSERT") {
              const novo = payload.new as DriveFile;
              if (
                (novo.project_id ?? null) !== projectId ||
                (novo.folder_id ?? null) !== folderIdRef.current ||
                (novo.owner_id ?? null) !== donoEsperado
              )
                return current;
              if (current.some((f) => f.id === novo.id)) return current;
              return [...current, novo].sort((a, b) =>
                a.file_name.localeCompare(b.file_name)
              );
            }
            if (payload.eventType === "DELETE") {
              const id = (payload.old as DriveFile).id;
              return current.filter((f) => f.id !== id);
            }
            return current;
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(canalPastas);
      supabase.removeChannel(canalArquivos);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, owned]);

  function entrarNaPasta(pasta: DriveFolder) {
    setCaminho((c) => [...c, { id: pasta.id, name: pasta.name }]);
    setFolderId(pasta.id);
  }

  function irParaRaiz() {
    setCaminho([]);
    setFolderId(null);
  }

  function irParaNivel(index: number) {
    const novoCaminho = caminho.slice(0, index + 1);
    setCaminho(novoCaminho);
    setFolderId(novoCaminho[novoCaminho.length - 1].id);
  }

  async function novaPasta() {
    const nome = window.prompt("Nome da pasta:");
    if (!nome || !nome.trim()) return;

    const { data, error } = await supabase
      .from("drive_folders")
      .insert({
        name: nome.trim(),
        project_id: projectId,
        parent_folder_id: folderId,
        owner_id: donoEsperado,
        created_by_label: currentUserLabel,
      })
      .select()
      .single();

    if (!error && data) {
      setFolders((c) =>
        (c.some((f) => f.id === data.id) ? c : [...c, data]).sort((a, b) =>
          a.name.localeCompare(b.name)
        )
      );
    } else {
      window.alert(
        "Não deu pra criar a pasta. Confere se as migrations 0014_drive.sql e 0015_drive_private.sql já foram rodadas no Supabase."
      );
    }
  }

  async function excluirPasta(pasta: DriveFolder) {
    const ok = window.confirm(
      `Excluir a pasta "${pasta.name}"? Tudo o que estiver dentro dela também será excluído.`
    );
    if (!ok) return;
    setFolders((c) => c.filter((f) => f.id !== pasta.id));
    await supabase.from("drive_folders").delete().eq("id", pasta.id);
  }

  // Aceita vários de uma vez: vão um por um, e o que falhar não derruba o
  // resto — os avisos saem juntos no final.
  async function enviarArquivos(e: React.ChangeEvent<HTMLInputElement>) {
    const campo = e.target;
    const escolhidos = Array.from(campo.files ?? []);
    campo.value = "";
    if (escolhidos.length === 0) return;

    setEnviando(true);
    const falhas: string[] = [];
    for (let i = 0; i < escolhidos.length; i++) {
      const contador = escolhidos.length > 1 ? `${i + 1} de ${escolhidos.length}` : "";
      setProgresso(contador ? `Enviando ${contador}...` : null);
      const falha = await enviarUm(escolhidos[i], contador);
      if (falha) falhas.push(falha);
    }
    setProgresso(null);
    setEnviando(false);
    if (falhas.length > 0) window.alert(falhas.join("\n\n"));
  }

  // Envia um arquivo pra pasta aberta. Devolve o aviso se não deu.
  async function enviarUm(arquivo: File, contador: string): Promise<string | null> {
    const limiteMb = Math.round(LIMITE_DO_SUPABASE / 1024 / 1024);
    const grande = arquivo.size > LIMITE_DO_SUPABASE;
    // "Meus arquivos" é privado e o Google Drive do d.hub abre pra quem tem o
    // link: arquivo grande só vai pra lá nos Compartilhados e nos projetos.
    if (grande && owned) {
      return `"${arquivo.name}" passa de ${limiteMb} MB e não cabe em Meus arquivos (área privada). Envie em Compartilhados, que guarda arquivo grande no Google Drive do d.hub.`;
    }

    let caminhoArquivo = "";
    let noDrive = false;
    if (grande) {
      // Passou do limite do Supabase: vai direto pro Google Drive (com progresso).
      const rotulo = `Enviando ${contador ? `${contador} ` : ""}pro Google Drive...`;
      setProgresso(`${rotulo} 0%`);
      const r = await enviarAnexoParaODrive(
        arquivo,
        (f) => setProgresso(`${rotulo} ${Math.round(f * 100)}%`),
        projectId
      );
      if ("erro" in r) {
        return r.naoConfigurado
          ? `"${arquivo.name}" passa de ${limiteMb} MB e o Google Drive do d.hub não está ligado. Avise o Erick.`
          : `Não consegui enviar "${arquivo.name}": ${r.erro}`;
      }
      caminhoArquivo = `${PREFIXO_DO_DRIVE}${r.id}`;
      noDrive = true;
    } else {
      const prefixo = owned ? currentUserId : projectId ?? "geral";
      caminhoArquivo = `${prefixo}/${folderId ?? "raiz"}/${Date.now()}-${nomeSeguro(arquivo.name)}`;
      const { error: erroUpload } = await supabase.storage.from(bucket).upload(caminhoArquivo, arquivo);
      if (erroUpload) return `Não consegui enviar "${arquivo.name}": ${erroUpload.message}`;
    }

    const { data, error } = await supabase
      .from("drive_files")
      .insert({
        folder_id: folderId,
        project_id: projectId,
        owner_id: donoEsperado,
        file_name: arquivo.name,
        file_path: caminhoArquivo,
        file_size: arquivo.size,
        uploaded_by_label: currentUserLabel,
      })
      .select()
      .single();

    if (error || !data) {
      // O arquivo subiu mas o registro não — tira de onde ele foi pra não sobrar lixo.
      if (noDrive) await descartarAnexoDoDrive(caminhoArquivo.slice(PREFIXO_DO_DRIVE.length)).catch(() => {});
      else await supabase.storage.from(bucket).remove([caminhoArquivo]);
      return `Não consegui salvar "${arquivo.name}": ${error?.message ?? "erro desconhecido"}`;
    }

    // Se a pessoa trocou de pasta durante o envio, não mistura na tela de agora.
    if (folderIdRef.current === folderId) {
      setFiles((c) =>
        (c.some((f) => f.id === data.id) ? c : [...c, data]).sort((a, b) =>
          a.file_name.localeCompare(b.file_name)
        )
      );
    }
    return null;
  }

  async function excluirArquivo(arquivo: DriveFile) {
    const ok = window.confirm(`Excluir o arquivo "${arquivo.file_name}"?`);
    if (!ok) return;
    setFiles((c) => c.filter((f) => f.id !== arquivo.id));
    const idNoDrive = idDoDriveDoAnexo(arquivo.file_path);
    // No Google Drive o arquivo vai pra lixeira de lá; no resto, sai do armazenamento.
    if (idNoDrive) await descartarAnexoDoDrive(idNoDrive).catch(() => {});
    else await supabase.storage.from(bucket).remove([arquivo.file_path]);
    await supabase.from("drive_files").delete().eq("id", arquivo.id);
  }

  // Arquivos compartilhados/de projeto ficam num bucket público (link
  // direto). Os privados ficam num bucket fechado — precisa gerar um
  // link temporário (assinado) na hora de abrir.
  async function abrirArquivo(arquivo: DriveFile) {
    if (idDoDriveDoAnexo(arquivo.file_path)) {
      window.open(linkDoAnexo(arquivo.file_path), "_blank", "noopener");
      return;
    }
    if (owned) {
      const { data, error } = await supabase.storage
        .from(bucket)
        .createSignedUrl(arquivo.file_path, 60);
      if (error || !data?.signedUrl) {
        window.alert("Não consegui abrir o arquivo. Tenta de novo.");
        return;
      }
      window.open(data.signedUrl, "_blank");
    } else {
      window.open(linkDoArquivo("drive-files", arquivo.file_path), "_blank");
    }
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-1 text-sm text-ink-muted">
        <button
          onClick={irParaRaiz}
          className={`hover:text-ink ${folderId === null ? "font-semibold text-ink" : ""}`}
        >
          Raiz
        </button>
        {caminho.map((c, index) => (
          <span key={c.id} className="flex items-center gap-1">
            <span className="text-ink-muted">/</span>
            <button
              onClick={() => irParaNivel(index)}
              className={`hover:text-ink ${
                index === caminho.length - 1 ? "font-semibold text-ink" : ""
              }`}
            >
              {c.name}
            </button>
          </span>
        ))}
      </div>

      <div className="mb-5 flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={novaPasta}>
          <FolderIcon className="h-3.5 w-3.5" />
          Nova pasta
        </Button>
        <label
          className={`inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-medium text-navy shadow-sm transition-all hover:bg-brand-hover active:scale-[0.98] ${
            enviando ? "pointer-events-none opacity-50" : ""
          }`}
        >
          <PlusIcon className="h-3.5 w-3.5" />
          {enviando ? progresso ?? "Enviando..." : "Enviar arquivos"}
          <input
            type="file"
            multiple
            onChange={enviarArquivos}
            disabled={enviando}
            className="hidden"
          />
        </label>
      </div>

      <div className="space-y-1.5">
        {folders.map((pasta) => (
          <div
            key={pasta.id}
            className="group flex items-center justify-between rounded-xl border border-line bg-surface px-3 py-2.5 hover:border-ink-muted"
          >
            <button
              onClick={() => entrarNaPasta(pasta)}
              className="flex flex-1 items-center gap-2.5 text-left text-sm font-medium text-ink"
            >
              <FolderIcon className="h-4 w-4 flex-shrink-0 text-brand-forte" />
              {pasta.name}
            </button>
            <button
              onClick={() => excluirPasta(pasta)}
              title="Excluir pasta"
              className="rounded-md p-1 text-ink-muted opacity-0 transition-opacity hover:bg-danger-light hover:text-danger group-hover:opacity-100"
            >
              <Trash2Icon className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}

        {files.map((arquivo) => {
          const tipo = tipoArquivo(arquivo.file_name);
          const Icone = tipo.Icon;
          return (
            <div
              key={arquivo.id}
              className="group flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 hover:border-ink-muted"
            >
              <button
                onClick={() => abrirArquivo(arquivo)}
                className="flex flex-1 items-center gap-2.5 truncate text-left text-sm text-ink"
              >
                <Icone className="h-4 w-4 flex-shrink-0 text-ink-muted" />
                <span className="truncate">{arquivo.file_name}</span>
                {idDoDriveDoAnexo(arquivo.file_path) && (
                  <span
                    className="flex-shrink-0 rounded bg-surface-hover px-1.5 text-[10px] font-medium text-ink-muted"
                    title="Guardado no Google Drive do d.hub"
                  >
                    Drive
                  </span>
                )}
              </button>
              <span className="flex-shrink-0 text-xs text-ink-muted">
                {formatarTamanho(arquivo.file_size)}
              </span>
              <button
                onClick={() => excluirArquivo(arquivo)}
                title="Excluir arquivo"
                className="flex-shrink-0 rounded-md p-1 text-ink-muted opacity-0 transition-opacity hover:bg-danger-light hover:text-danger group-hover:opacity-100"
              >
                <Trash2Icon className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}

        {!carregando && folders.length === 0 && files.length === 0 && (
          <EmptyState title="Nenhum arquivo ou pasta aqui ainda." />
        )}
      </div>
    </div>
  );
}

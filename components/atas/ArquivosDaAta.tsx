"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { linkDoArquivo, linkParaBaixar } from "@/lib/arquivos";
import { ACEITOS_NA_ATA, BUCKET_DOS_ARQUIVOS, LIMITE_DO_ARQUIVO_MB, tipoDoArquivoDaAta } from "@/lib/atas";
import { nomeSeguro } from "@/lib/nome-arquivo";
import type { ArquivoDaAta } from "@/lib/types";
import BaixarTodosOsAnexos from "../BaixarTodosOsAnexos";
import VisualizadorDeArquivos from "../VisualizadorDeArquivos";
import { DownloadIcon } from "../ui/icons";

// Arquivos da ata (PDF, imagens, documentos): enviar, ver, baixar e remover.
export default function ArquivosDaAta({
  ataId,
  currentUserLabel,
  prepararAta,
  desativado = false,
  aoMudarOcupado,
}: {
  ataId: string;
  currentUserLabel: string;
  // Ata ainda não salva: grava antes do primeiro arquivo. Devolve o erro, se houver.
  prepararAta?: () => Promise<string | null>;
  // Ex.: enquanto grava a reunião.
  desativado?: boolean;
  // Avisa o formulário pra não salvar nem fechar no meio do envio.
  aoMudarOcupado?: (ocupado: boolean) => void;
}) {
  const supabase = createClient();
  const [arquivos, setArquivos] = useState<ArquivoDaAta[]>([]);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sobreArea, setSobreArea] = useState(false);
  const [vendo, setVendo] = useState<number | null>(null);
  const enviando = progresso !== null;
  const travado = enviando || desativado;

  useEffect(() => {
    let ativo = true;
    supabase
      .from("ata_arquivos")
      .select("*")
      .eq("ata_id", ataId)
      .order("created_at", { ascending: true })
      .then(({ data, error }) => {
        if (!ativo) return;
        if (error) return setErro("Não deu pra carregar os arquivos da ata.");
        setArquivos((atual) => {
          const lidos = (data ?? []) as ArquivoDaAta[];
          return [...lidos, ...atual.filter((a) => !lidos.some((l) => l.id === a.id))];
        });
      });
    return () => {
      ativo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ataId]);

  async function enviar(escolhidos: File[]) {
    if (escolhidos.length === 0 || travado) return;
    setErro(null);
    const recusados: string[] = [];
    const bons = escolhidos.filter((f) => {
      const serve = !!tipoDoArquivoDaAta(f.name) && f.size > 0 && f.size <= LIMITE_DO_ARQUIVO_MB * 1024 * 1024;
      if (!serve) recusados.push(f.name);
      return serve;
    });
    const aviso = recusados.length
      ? `Não entram (vale PDF, imagem, Word, Excel, PowerPoint e texto, até ${LIMITE_DO_ARQUIVO_MB} MB): ${recusados.join(", ")}.`
      : "";
    if (bons.length === 0) return setErro(aviso || null);

    setProgresso("Enviando...");
    aoMudarOcupado?.(true);
    const falhas: string[] = [];
    try {
      const naoPreparou = prepararAta ? await prepararAta() : null;
      if (naoPreparou) return setErro(naoPreparou);
      for (let i = 0; i < bons.length; i++) {
        const arquivo = bons[i];
        setProgresso(bons.length > 1 ? `Enviando ${i + 1} de ${bons.length}...` : "Enviando...");
        const caminho = `${ataId}/${crypto.randomUUID()}-${nomeSeguro(arquivo.name)}`;
        const { error: erroUpload } = await supabase.storage
          .from(BUCKET_DOS_ARQUIVOS)
          .upload(caminho, new Blob([arquivo], { type: tipoDoArquivoDaAta(arquivo.name)! }));
        if (erroUpload) {
          falhas.push(arquivo.name);
          continue;
        }
        const { data, error } = await supabase
          .from("ata_arquivos")
          .insert({
            ata_id: ataId,
            file_name: arquivo.name.slice(-255),
            file_path: caminho,
            file_size: arquivo.size,
            uploaded_by_label: currentUserLabel.slice(0, 80) || null,
          })
          .select()
          .single();
        if (error || !data) {
          // Não ficou registrado: não deixa o arquivo órfão.
          await supabase.storage.from(BUCKET_DOS_ARQUIVOS).remove([caminho]);
          falhas.push(arquivo.name);
          continue;
        }
        setArquivos((atual) => [...atual.filter((a) => a.id !== data.id), data as ArquivoDaAta]);
      }
      setErro(
        [aviso, falhas.length ? `Não deu pra enviar: ${falhas.join(", ")}. Tente de novo.` : ""].filter(Boolean).join(" ") || null
      );
    } catch {
      setErro("Não deu pra enviar. Confira a conexão e tente de novo.");
    } finally {
      setProgresso(null);
      aoMudarOcupado?.(false);
    }
  }

  async function remover(arquivo: ArquivoDaAta) {
    if (!window.confirm(`Remover "${arquivo.file_name}" da ata?`)) return;
    const { data, error } = await supabase.from("ata_arquivos").delete().eq("id", arquivo.id).select("id");
    if (error || !data?.length) return setErro("Não deu pra remover o arquivo. Tente de novo.");
    setArquivos((atual) => atual.filter((a) => a.id !== arquivo.id));
    await supabase.storage.from(BUCKET_DOS_ARQUIVOS).remove([arquivo.file_path]);
  }

  const link = (a: ArquivoDaAta) => linkDoArquivo(BUCKET_DOS_ARQUIVOS, a.file_path);
  const baixar = (a: ArquivoDaAta) => linkParaBaixar(BUCKET_DOS_ARQUIVOS, a.file_path, a.file_name);

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
          Arquivos{arquivos.length > 0 && ` (${arquivos.length})`}
        </p>
        {arquivos.length > 1 && <BaixarTodosOsAnexos anexos={arquivos.map((a) => ({ nome: a.file_name, url: baixar(a) }))} />}
      </div>
      <label
        onDragOver={(e) => {
          // Sempre segura o arquivo (mesmo travado): senão o navegador o abre
          // na própria aba, interrompe o envio e perde o que não foi salvo.
          if (Array.from(e.dataTransfer.items).some((i) => i.kind === "file")) {
            e.preventDefault();
            setSobreArea(!travado);
          }
        }}
        onDragLeave={() => setSobreArea(false)}
        onDrop={(e) => {
          e.preventDefault();
          setSobreArea(false);
          enviar(Array.from(e.dataTransfer.files ?? []));
        }}
        className={`mb-2 flex cursor-pointer flex-col items-center gap-0.5 rounded-xl border-2 border-dashed px-4 py-3 text-center ${
          sobreArea ? "border-brand bg-brand/10" : "border-line hover:border-brand/50 hover:bg-surface-hover/40"
        } ${travado ? "cursor-default opacity-70" : ""}`}
      >
        <span className="text-sm font-medium text-ink">{progresso ?? (sobreArea ? "Solte os arquivos aqui" : "Anexar arquivos")}</span>
        <span className="text-xs text-ink-muted">PDF, imagens ou documentos, até {LIMITE_DO_ARQUIVO_MB} MB cada</span>
        <input
          type="file"
          multiple
          accept={ACEITOS_NA_ATA}
          disabled={travado}
          onChange={(e) => {
            const escolhidos = Array.from(e.target.files ?? []);
            e.target.value = "";
            enviar(escolhidos);
          }}
          className="sr-only"
        />
      </label>
      {erro && <p className="mb-2 text-sm text-danger">{erro}</p>}
      {arquivos.length > 0 && (
        <ul className="space-y-1">
          {arquivos.map((a, indice) => (
            <li key={a.id} className="flex items-center justify-between gap-2 rounded-md border border-line px-3 py-2">
              <button
                type="button"
                onClick={() => setVendo(indice)}
                title="Visualizar"
                className="flex min-w-0 items-center gap-2 text-left text-sm text-ink hover:underline"
              >
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded border border-line bg-canvas text-[10px] font-semibold uppercase text-ink-muted">
                  {(a.file_name.split(".").pop() ?? "").slice(0, 4)}
                </span>
                <span className="truncate">{a.file_name}</span>
              </button>
              <div className="flex flex-shrink-0 items-center gap-3">
                <a
                  href={baixar(a)}
                  download={a.file_name}
                  aria-label={`Baixar ${a.file_name}`}
                  className="flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
                >
                  <DownloadIcon className="h-3.5 w-3.5" />
                  Baixar
                </a>
                <button
                  type="button"
                  onClick={() => remover(a)}
                  aria-label={`Remover ${a.file_name}`}
                  className="text-xs text-ink-muted hover:text-danger"
                >
                  ✕
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {vendo !== null && arquivos.length > 0 && (
        <VisualizadorDeArquivos
          arquivos={arquivos.map((a) => ({ nome: a.file_name, url: link(a), urlBaixar: baixar(a) }))}
          inicial={Math.min(vendo, arquivos.length - 1)}
          aoFechar={() => setVendo(null)}
        />
      )}
    </div>
  );
}

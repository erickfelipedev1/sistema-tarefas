"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Post } from "@/lib/types";
import { BUCKET_DOS_POSTS, ehDoDrive, rotuloDoTipo } from "@/lib/posts";
import { lerEndereco } from "@/lib/baixar-varios";
import { imagensParaPdf } from "@/lib/imagens-para-pdf";
import BotaoBaixarTodos from "./BotaoBaixarTodos";
import { Button } from "../ui/Button";
import { DownloadIcon } from "../ui/icons";

// Os arquivos do post pra baixar na hora de postar: cada imagem/vídeo (na
// ordem do post), a capa e a legenda pra copiar. Vídeo do Google Drive abre o
// download no próprio Drive.
export default function ArquivosParaBaixar({ post }: { post: Post }) {
  const supabase = createClient();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [copiada, setCopiada] = useState(false);
  const [gerandoPdf, setGerandoPdf] = useState<string | null>(null);
  // Escolher as imagens do PDF e a ordem (pedido da Ana Clara): abre com todas
  // marcadas, na ordem do carrossel; a ordem do PDF é a ordem dos cliques.
  const [escolhendo, setEscolhendo] = useState(false);
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [miniaturas, setMiniaturas] = useState<Record<string, string>>({});

  // Carrossel de imagens: dá pra baixar tudo num PDF só (LinkedIn). Vídeo e
  // arquivo do Google Drive ficam de fora.
  const imagensDoPdf = post.media.filter((m) => m.type === "image" && !ehDoDrive(m));
  const ficamDeFora = post.media.length - imagensDoPdf.length;
  const caminhosDoPdf = imagensDoPdf.map((m) => m.path).join("|");

  // Miniaturas só quando a escolha abre (links curtos, uma chamada só).
  useEffect(() => {
    if (!escolhendo) return;
    let vivo = true;
    const caminhos = caminhosDoPdf.split("|").filter(Boolean);
    supabase.storage
      .from(BUCKET_DOS_POSTS)
      .createSignedUrls(caminhos, 600)
      .then(({ data }) => {
        if (!vivo || !data) return;
        const mapa: Record<string, string> = {};
        for (const d of data) if (d.path && d.signedUrl) mapa[d.path] = d.signedUrl;
        setMiniaturas(mapa);
      });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [escolhendo, caminhosDoPdf]);

  function abrirEscolha() {
    setErro(null);
    setMarcadas(imagensDoPdf.map((m) => m.path));
    setEscolhendo(true);
  }

  // Marcar põe no fim da fila; desmarcar tira e as seguintes sobem.
  function alternar(path: string) {
    setMarcadas((atual) => (atual.includes(path) ? atual.filter((p) => p !== path) : [...atual, path]));
  }

  async function baixarPdf() {
    // Na ordem em que foram marcadas.
    const escolhidas = marcadas
      .map((p) => imagensDoPdf.find((m) => m.path === p))
      .filter((m): m is (typeof imagensDoPdf)[number] => !!m);
    if (escolhidas.length === 0) return setErro("Marque pelo menos uma imagem.");
    setErro(null);
    setGerandoPdf("Preparando...");
    try {
      const blobs: Blob[] = [];
      for (const [i, m] of escolhidas.entries()) {
        setGerandoPdf(`Lendo ${i + 1} de ${escolhidas.length}...`);
        const { data, error } = await supabase.storage.from(BUCKET_DOS_POSTS).createSignedUrl(m.path, 300);
        if (error || !data?.signedUrl) throw new Error("Não deu pra preparar uma das imagens.");
        blobs.push(await lerEndereco(data.signedUrl));
      }
      const nome = (post.caption.split(/\r?\n/)[0].trim().slice(0, 60) || "carrossel").replace(/[\\/:*?"<>|#]/g, "-");
      setGerandoPdf("Montando o PDF...");
      const pdf = await imagensParaPdf(blobs, nome);
      const url = URL.createObjectURL(pdf);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${nome}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setEscolhendo(false);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu pra montar o PDF. Tente de novo.");
    }
    setGerandoPdf(null);
  }

  const itens: { chave: string; rotulo: string; path: string; nome: string; driveId?: string }[] = [
    ...post.media.map((m, i) => {
      const numero = post.media.length > 1 ? `${String(i + 1).padStart(2, "0")}-` : "";
      return {
        chave: m.path,
        rotulo: `${rotuloDoTipo(m.type)}${post.media.length > 1 ? ` ${i + 1}` : ""}`,
        path: m.path,
        nome: `${numero}${m.name || "arquivo"}`,
        driveId: ehDoDrive(m) ? (m.drive_id as string) : undefined,
      };
    }),
    ...(post.cover
      ? [{ chave: post.cover.path, rotulo: "Capa", path: post.cover.path, nome: `capa-${post.cover.name || "capa"}` }]
      : []),
  ];
  if (itens.length === 0 && !post.caption.trim()) return null;

  // Link assinado de curta duração que o navegador baixa como arquivo.
  async function baixar(item: { path: string; nome: string }) {
    const { data, error } = await supabase.storage
      .from(BUCKET_DOS_POSTS)
      .createSignedUrl(item.path, 120, { download: item.nome });
    if (error || !data?.signedUrl) throw new Error("Não deu pra preparar o arquivo.");
    const a = document.createElement("a");
    a.href = data.signedUrl;
    a.download = item.nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function baixarUm(item: (typeof itens)[number]) {
    setErro(null);
    setOcupado(item.chave);
    try {
      await baixar(item);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu pra baixar. Tente de novo.");
    }
    setOcupado(null);
  }

  async function copiarLegenda() {
    try {
      await navigator.clipboard.writeText(post.caption);
      setCopiada(true);
      setTimeout(() => setCopiada(false), 2000);
    } catch {
      setErro("Não deu pra copiar. Selecione o texto da legenda e copie.");
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-line bg-canvas p-3">
      <p className="text-xs font-medium text-ink">Pra postar</p>
      <ul className="mt-2 space-y-1.5">
        {itens.map((item) => (
          <li key={item.chave} className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-sm text-ink" title={item.nome}>
              {item.rotulo}
              <span className="ml-1.5 text-xs text-ink-muted">{item.driveId ? "no Google Drive" : item.nome}</span>
            </span>
            {item.driveId ? (
              <a
                href={`https://drive.google.com/uc?export=download&id=${encodeURIComponent(item.driveId)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex flex-shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-brand-forte hover:bg-surface-hover"
              >
                <DownloadIcon className="h-3.5 w-3.5" />
                Baixar do Drive
              </a>
            ) : (
              <button
                type="button"
                onClick={() => baixarUm(item)}
                disabled={ocupado !== null}
                className="inline-flex flex-shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-brand-forte hover:bg-surface-hover disabled:opacity-50"
              >
                <DownloadIcon className="h-3.5 w-3.5" />
                {ocupado === item.chave ? "Preparando..." : "Baixar"}
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <BotaoBaixarTodos
          itens={itens
            .filter((i) => !i.driveId)
            .map((item) => ({
              nome: item.nome,
              obter: async () => {
                const { data, error } = await supabase.storage.from(BUCKET_DOS_POSTS).createSignedUrl(item.path, 300);
                if (error || !data?.signedUrl) throw new Error("Não deu pra preparar o arquivo.");
                return lerEndereco(data.signedUrl);
              },
            }))}
          aoErro={setErro}
        />
        {imagensDoPdf.length >= 2 && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => (escolhendo ? setEscolhendo(false) : abrirEscolha())}
            disabled={gerandoPdf !== null}
            aria-expanded={escolhendo}
            title={`Escolha quais imagens vão num PDF só, e em que ordem, sem margem (pro LinkedIn)${ficamDeFora ? `. ${ficamDeFora} arquivo(s) que não são imagem do d.hub ficam de fora` : ""}.`}
          >
            <DownloadIcon className="h-3.5 w-3.5" />
            Baixar em PDF
          </Button>
        )}
        {post.caption.trim() && (
          <Button size="sm" variant="secondary" onClick={copiarLegenda}>
            {copiada ? "Legenda copiada ✓" : "Copiar legenda"}
          </Button>
        )}
      </div>
      {escolhendo && (
        <div className="mt-3 rounded-lg border border-line bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-ink-muted">
              O número é a página no PDF. Pra outra ordem, desmarque todas e clique nas imagens na ordem que quer.
            </p>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setMarcadas(imagensDoPdf.map((m) => m.path))}
                disabled={gerandoPdf !== null}
                className="rounded-md px-2 py-1 text-xs font-medium text-brand-forte hover:bg-surface-hover disabled:opacity-50"
              >
                Marcar todas
              </button>
              <button
                type="button"
                onClick={() => setMarcadas([])}
                disabled={gerandoPdf !== null}
                className="rounded-md px-2 py-1 text-xs font-medium text-brand-forte hover:bg-surface-hover disabled:opacity-50"
              >
                Desmarcar todas
              </button>
            </div>
          </div>
          <ul className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-5">
            {imagensDoPdf.map((m, i) => {
              const pagina = marcadas.indexOf(m.path) + 1;
              const marcada = pagina > 0;
              return (
                <li key={m.path}>
                  <button
                    type="button"
                    onClick={() => alternar(m.path)}
                    disabled={gerandoPdf !== null}
                    aria-pressed={marcada}
                    aria-label={`Imagem ${i + 1} do carrossel${marcada ? `, página ${pagina} do PDF` : ", fora do PDF"}`}
                    className={`relative block aspect-square w-full overflow-hidden rounded-md border-2 bg-canvas transition ${
                      marcada ? "border-brand" : "border-transparent opacity-40"
                    }`}
                  >
                    {miniaturas[m.path] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={miniaturas[m.path]} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-xs text-ink-muted">...</span>
                    )}
                    <span
                      className={`absolute right-1 top-1 flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-bold ${
                        marcada ? "bg-brand text-white" : "border-2 border-white bg-black/40"
                      }`}
                    >
                      {marcada ? pagina : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={baixarPdf} disabled={gerandoPdf !== null || marcadas.length === 0}>
              <DownloadIcon className="h-3.5 w-3.5" />
              {gerandoPdf ?? `Gerar PDF (${marcadas.length} de ${imagensDoPdf.length})`}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setEscolhendo(false)} disabled={gerandoPdf !== null}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
      {erro && <p className="mt-2 text-xs text-danger">{erro}</p>}
    </div>
  );
}

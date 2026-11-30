"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatarTamanho } from "@/lib/format";
import { nomeSeguro } from "@/lib/nome-arquivo";
import {
  ACEITA_CURRICULO,
  BUCKET_DOS_CURRICULOS as BUCKET,
  ETAPAS,
  LIMITE_DO_CURRICULO,
  MAX_CURRICULOS,
  normalizarLink,
  normalizarTalento,
  ORDEM_DAS_ETAPAS,
  tipoDoCurriculo,
  type Curriculo,
  type EtapaDoTalento,
  type Talento,
} from "@/lib/talentos";
import { Button } from "../ui/Button";
import { FileTextIcon, PaperclipIcon, XIcon } from "../ui/icons";
import Estrelas from "./Estrelas";

const campo =
  "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15";
const rotulo = "mb-1 block text-xs font-medium text-ink-muted";

// Cadastro e edição do candidato. Os arquivos só sobem ao salvar; se a
// gravação falha, os que subiram são apagados (currículo não fica solto no
// armazenamento). Se a conexão cai sem resposta, confere no banco antes: pode
// ter salvado. Os que a pessoa tirou só saem depois de salvar.
export default function FormularioDoTalento({
  talento,
  aoSalvar,
  aoFechar,
}: {
  talento: Talento | null;
  aoSalvar: (t: Talento, aviso: string | null) => void;
  aoFechar: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [nome, setNome] = useState(talento?.nome ?? "");
  const [vaga, setVaga] = useState(talento?.vaga ?? "");
  const [email, setEmail] = useState(talento?.email ?? "");
  const [telefone, setTelefone] = useState(talento?.telefone ?? "");
  const [link, setLink] = useState(talento?.link ?? "");
  const [etapa, setEtapa] = useState<EtapaDoTalento>(talento?.etapa ?? "novo");
  const [nota, setNota] = useState<number | null>(talento?.nota ?? null);
  const [avaliacao, setAvaliacao] = useState(talento?.avaliacao ?? "");
  const [mantidos, setMantidos] = useState<Curriculo[]>(talento?.curriculos ?? []);
  const [novos, setNovos] = useState<File[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const seletor = useRef<HTMLInputElement>(null);
  // O mesmo código em todas as tentativas: tentar de novo não duplica.
  const [id] = useState(() => talento?.id ?? crypto.randomUUID());

  // Fechar ou recarregar a página no meio do envio deixaria arquivo solto.
  useEffect(() => {
    if (!salvando) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [salvando]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !salvando && aoFechar();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [salvando, aoFechar]);

  function adicionar(arquivos: File[]) {
    if (salvando || arquivos.length === 0) return;
    let recado: string | null = null;
    const aceitos: File[] = [];
    for (const a of arquivos) {
      if (mantidos.length + novos.length + aceitos.length >= MAX_CURRICULOS) {
        recado = `No máximo ${MAX_CURRICULOS} arquivos por candidato.`;
        break;
      }
      if (!tipoDoCurriculo(a.name)) recado = `"${a.name}" não é PDF, Word ou imagem (JPG, PNG, WebP).`;
      else if (a.size > LIMITE_DO_CURRICULO) recado = `"${a.name}" passa de 10 MB.`;
      else if (a.size === 0) recado = `"${a.name}" está vazio.`;
      else aceitos.push(a);
    }
    setAviso(recado);
    setNovos((atual) => [...atual, ...aceitos]);
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (salvando) return;
    if (nome.trim().length < 2) return setAviso("Informe o nome do candidato.");
    const endereco = normalizarLink(link);
    if (endereco === null) return setAviso("O link não é válido ou é longo demais. Ex.: linkedin.com/in/nome");

    setSalvando(true);
    setAviso(null);
    const subidos: Curriculo[] = [];
    const falhar = async (recado: string, desfazer: boolean) => {
      if (desfazer && subidos.length) {
        await supabase.storage
          .from(BUCKET)
          .remove(subidos.map((s) => s.path))
          .catch(() => {});
      }
      setSalvando(false);
      setAviso(recado);
    };

    let salvo: Talento;
    try {
      for (const [i, arquivo] of novos.entries()) {
        const type = tipoDoCurriculo(arquivo.name) as string;
        const path = `${id}/${Date.now()}-${i}-${nomeSeguro(arquivo.name)}`;
        // O tipo do arquivo vai pelo nome: o bucket recusa tipo vazio.
        const { error } = await supabase.storage
          .from(BUCKET)
          .upload(path, new Blob([arquivo], { type }), { contentType: type });
        if (error) return await falhar(`Não deu pra enviar "${arquivo.name}": ${error.message}`, true);
        subidos.push({ path, name: arquivo.name, size: arquivo.size, type });
      }

      const campos = {
        nome: nome.trim(),
        vaga: vaga.trim(),
        email: email.trim(),
        telefone: telefone.trim(),
        link: endereco,
        etapa,
        nota,
        avaliacao: avaliacao.trim(),
        curriculos: [...mantidos, ...subidos],
      };
      const { data, error } = talento
        ? await supabase.from("talentos").update(campos).eq("id", id).select().maybeSingle()
        : await supabase.from("talentos").insert({ id, ...campos }).select().maybeSingle();
      if (data) {
        salvo = normalizarTalento(data);
      } else if (!error) {
        return await falhar("Não deu pra salvar: o candidato não existe mais ou você perdeu o acesso.", true);
      } else if (error.code === "23505") {
        // Uma tentativa anterior, que ficou sem resposta, tinha salvado.
        return await falhar("Este candidato já foi salvo numa tentativa anterior. Feche e recarregue a página.", true);
      } else if (error.code) {
        return await falhar(`Não deu pra salvar o candidato. ${error.message}`, true);
      } else {
        // Sem resposta do banco (conexão): pode ter salvado ou não. Só apaga
        // os arquivos depois de confirmar que o cadastro não aponta pra eles.
        const { data: atual, error: erroAoConferir } = await supabase
          .from("talentos")
          .select("*")
          .eq("id", id)
          .maybeSingle();
        if (erroAoConferir) {
          return await falhar(
            "A conexão caiu durante o salvamento. Quando voltar, recarregue a página e confira se o candidato foi salvo.",
            false
          );
        }
        const lido = atual ? normalizarTalento(atual) : null;
        const apontaPros = lido && subidos.every((s) => lido.curriculos.some((c) => c.path === s.path));
        // Cadastro novo que existe, ou edição que já tem os arquivos novos: salvou.
        if (!lido || !apontaPros || (talento && subidos.length === 0)) {
          return await falhar("A conexão falhou. Confira a internet e salve de novo.", !apontaPros);
        }
        salvo = lido;
      }
    } catch {
      return await falhar("Algo deu errado ao salvar. Recarregue a página e confira se o candidato foi salvo.", false);
    }

    // Salvo: agora sim os arquivos tirados saem do armazenamento.
    let recado: string | null = null;
    const tirados = (talento?.curriculos ?? []).filter((c) => !salvo.curriculos.some((m) => m.path === c.path));
    if (tirados.length) {
      const { error: erroAoTirar } = await supabase.storage.from(BUCKET).remove(tirados.map((c) => c.path));
      if (erroAoTirar) recado = "Candidato salvo, mas um currículo removido não saiu do armazenamento. Avise o Erick.";
    }
    aoSalvar(salvo, recado);
  }

  const total = mantidos.length + novos.length;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4">
      <form
        onSubmit={salvar}
        role="dialog"
        aria-modal="true"
        aria-label={talento ? "Editar candidato" : "Novo candidato"}
        className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl bg-surface shadow-dropdown"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="text-sm font-semibold text-ink">{talento ? "Editar candidato" : "Novo candidato"}</h2>
          <button
            type="button"
            onClick={aoFechar}
            disabled={salvando}
            aria-label="Fechar"
            className="rounded-md p-1 text-ink-muted hover:bg-surface-hover hover:text-ink disabled:opacity-50"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className={rotulo}>Nome *</span>
              <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} autoFocus className={campo} />
            </label>
            <label>
              <span className={rotulo}>Vaga ou área</span>
              <input
                value={vaga}
                onChange={(e) => setVaga(e.target.value)}
                maxLength={120}
                placeholder="Ex.: Designer"
                className={campo}
              />
            </label>
            <label>
              <span className={rotulo}>E-mail</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={160} className={campo} />
            </label>
            <label>
              <span className={rotulo}>Telefone / WhatsApp</span>
              <input
                type="tel"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                maxLength={40}
                placeholder="(13) 99999-9999"
                className={campo}
              />
            </label>
            <label>
              <span className={rotulo}>LinkedIn ou portfólio</span>
              <input value={link} onChange={(e) => setLink(e.target.value)} maxLength={480} className={campo} />
            </label>
            <label>
              <span className={rotulo}>Etapa</span>
              <select value={etapa} onChange={(e) => setEtapa(e.target.value as EtapaDoTalento)} className={campo}>
                {ORDEM_DAS_ETAPAS.map((x) => (
                  <option key={x} value={x}>
                    {ETAPAS[x].rotulo}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div>
            <span className={rotulo}>Currículo</span>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setArrastando(true);
              }}
              onDragLeave={() => setArrastando(false)}
              onDrop={(e) => {
                e.preventDefault();
                setArrastando(false);
                adicionar(Array.from(e.dataTransfer.files ?? []));
              }}
              className={`rounded-xl border border-dashed p-3 transition-colors ${
                arrastando ? "border-brand bg-brand/10" : "border-line bg-canvas"
              }`}
            >
              {total > 0 && (
                <ul className="mb-2.5 space-y-1.5">
                  {mantidos.map((c) => (
                    <LinhaDoArquivo
                      key={c.path}
                      nome={c.name}
                      tamanho={c.size}
                      desabilitado={salvando}
                      aoTirar={() => setMantidos((atual) => atual.filter((x) => x.path !== c.path))}
                    />
                  ))}
                  {novos.map((a, i) => (
                    <LinhaDoArquivo
                      key={`${a.name}-${i}`}
                      nome={a.name}
                      tamanho={a.size}
                      desabilitado={salvando}
                      aoTirar={() => setNovos((atual) => atual.filter((_, j) => j !== i))}
                    />
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => seletor.current?.click()}
                  disabled={salvando || total >= MAX_CURRICULOS}
                >
                  <PaperclipIcon className="h-3.5 w-3.5" />
                  Anexar currículo
                </Button>
                <span className="text-xs text-ink-muted">ou arraste aqui · PDF, Word ou imagem, até 10 MB cada</span>
              </div>
              <input
                ref={seletor}
                type="file"
                accept={ACEITA_CURRICULO}
                multiple
                hidden
                onChange={(e) => {
                  const arquivos = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  adicionar(arquivos);
                }}
              />
            </div>
          </div>

          <div>
            <span className={rotulo}>Avaliação</span>
            <Estrelas nota={nota} aoMudar={setNota} desabilitado={salvando} />
            <textarea
              value={avaliacao}
              onChange={(e) => setAvaliacao(e.target.value)}
              maxLength={2000}
              rows={3}
              placeholder="Pontos fortes, pontos de atenção, impressão geral..."
              aria-label="Comentário da avaliação"
              className={`mt-2 ${campo}`}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3.5">
          {aviso && (
            <p role="alert" className="min-w-0 flex-1 text-xs text-danger">
              {aviso}
            </p>
          )}
          <Button type="button" size="sm" variant="ghost" onClick={aoFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button type="submit" size="sm" disabled={salvando}>
            {salvando ? (novos.length ? "Enviando..." : "Salvando...") : "Salvar"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function LinhaDoArquivo({
  nome,
  tamanho,
  desabilitado,
  aoTirar,
}: {
  nome: string;
  tamanho: number;
  desabilitado: boolean;
  aoTirar: () => void;
}) {
  return (
    <li className="flex items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink">
      <FileTextIcon className="h-4 w-4 flex-shrink-0 text-ink-muted" />
      <span className="min-w-0 flex-1 truncate">{nome}</span>
      <span className="flex-shrink-0 text-xs text-ink-muted">{formatarTamanho(tamanho)}</span>
      <button
        type="button"
        onClick={aoTirar}
        disabled={desabilitado}
        aria-label={`Tirar ${nome}`}
        className="flex-shrink-0 rounded p-1 text-ink-muted hover:bg-danger-light hover:text-danger disabled:opacity-50"
      >
        <XIcon className="h-3.5 w-3.5" />
      </button>
    </li>
  );
}

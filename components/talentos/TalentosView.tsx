"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { linkDoArquivo, linkParaBaixar } from "@/lib/arquivos";
import {
  BUCKET_DOS_CURRICULOS as BUCKET,
  ETAPAS,
  filtrarTalentos,
  linkDoWhatsApp,
  normalizarTalento,
  ORDEM_DAS_ETAPAS,
  type EtapaDoTalento,
  type OrdemDosTalentos,
  type Talento,
} from "@/lib/talentos";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { EmptyState } from "../ui/EmptyState";
import { SearchInput } from "../ui/SearchInput";
import { DownloadIcon, FileBadgeIcon, FileTextIcon, PencilIcon, PlusIcon, Trash2Icon } from "../ui/icons";
import Estrelas from "./Estrelas";
import FormularioDoTalento from "./FormularioDoTalento";

const seletor =
  "h-9 rounded-lg border border-line bg-surface px-2.5 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15";

function dataCurta(iso: string) {
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

// Banco de Talentos (migration 0137): lista de candidatos com etapa, nota,
// comentário e currículo. A etapa e a nota mudam direto no cartão.
export default function TalentosView() {
  const supabase = useMemo(() => createClient(), []);
  const [talentos, setTalentos] = useState<Talento[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [etapa, setEtapa] = useState<EtapaDoTalento | "">("");
  const [ordem, setOrdem] = useState<OrdemDosTalentos>("recentes");
  // Formulário: fechado (null), novo ("novo") ou o candidato em edição.
  const [editando, setEditando] = useState<Talento | "novo" | null>(null);
  const [apagando, setApagando] = useState<string | null>(null);
  // Candidatos com mudança de etapa ou nota indo pro banco: o cartão fica
  // travado até responder, pra uma mudança não atropelar a outra.
  const emCurso = useRef<Set<string>>(new Set());
  const [mudando, setMudando] = useState<string[]>([]);

  useEffect(() => {
    let ativo = true;
    supabase
      .from("talentos")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1000)
      .then(({ data, error }) => {
        if (!ativo) return;
        if (error) setErro("Não deu pra carregar os candidatos. Recarregue a página e tente de novo.");
        setTalentos((data ?? []).map(normalizarTalento));
        setCarregando(false);
      });
    return () => {
      ativo = false;
    };
  }, [supabase]);

  const porEtapa = useMemo(() => {
    const conta: Partial<Record<EtapaDoTalento, number>> = {};
    for (const t of talentos) conta[t.etapa] = (conta[t.etapa] ?? 0) + 1;
    return conta;
  }, [talentos]);
  const visiveis = useMemo(() => filtrarTalentos(talentos, { busca, etapa, ordem }), [talentos, busca, etapa, ordem]);

  const fecharFormulario = useCallback(() => setEditando(null), []);

  // Etapa e nota no próprio cartão: muda na tela na hora e volta só esse campo
  // se o banco recusar.
  async function mudar(t: Talento, campos: Partial<Pick<Talento, "etapa" | "nota">>) {
    if (emCurso.current.has(t.id)) return;
    emCurso.current.add(t.id);
    setMudando(Array.from(emCurso.current));
    setErro(null);
    const antes = Object.fromEntries(Object.keys(campos).map((k) => [k, t[k as keyof Talento]])) as Partial<Talento>;
    setTalentos((lista) => lista.map((x) => (x.id === t.id ? { ...x, ...campos } : x)));
    const { data, error } = await supabase.from("talentos").update(campos).eq("id", t.id).select().maybeSingle();
    emCurso.current.delete(t.id);
    setMudando(Array.from(emCurso.current));
    if (error || !data) {
      setTalentos((lista) => lista.map((x) => (x.id === t.id ? { ...x, ...antes } : x)));
      setErro(`Não deu pra salvar a mudança de ${t.nome}. Tente de novo.`);
      return;
    }
    const { avaliado_por, avaliado_em, updated_at } = normalizarTalento(data);
    setTalentos((lista) => lista.map((x) => (x.id === t.id ? { ...x, avaliado_por, avaliado_em, updated_at } : x)));
  }

  // Apaga o candidato e os currículos dele. Os arquivos saem primeiro: se
  // falhar, o cadastro continua e dá pra tentar de novo (nunca sobra
  // currículo sem cadastro). Lista a pasta pra pegar também algum arquivo que
  // não esteja no cadastro.
  async function apagar(t: Talento) {
    if (!window.confirm(`Apagar ${t.nome} e os currículos dessa pessoa? Não dá pra desfazer.`)) return;
    setErro(null);
    setApagando(t.id);
    let arquivosApagados = false;
    try {
      const { data: naPasta, error: erroAoListar } = await supabase.storage.from(BUCKET).list(t.id, { limit: 100 });
      if (erroAoListar) throw new Error();
      const caminhos = Array.from(
        new Set([...t.curriculos.map((c) => c.path), ...(naPasta ?? []).map((a) => `${t.id}/${a.name}`)])
      );
      if (caminhos.length) {
        const { error } = await supabase.storage.from(BUCKET).remove(caminhos);
        if (error) throw new Error();
        arquivosApagados = true;
      }
      const { data, error } = await supabase.from("talentos").delete().eq("id", t.id).select("id");
      if (error || !data?.length) throw new Error();
      setTalentos((lista) => lista.filter((x) => x.id !== t.id));
    } catch {
      setErro(
        arquivosApagados
          ? `Os currículos de ${t.nome} foram apagados, mas o cadastro ainda não. Clique em apagar de novo.`
          : `Não deu pra apagar ${t.nome}. Tente de novo.`
      );
    }
    setApagando(null);
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput
          placeholder="Buscar por nome, vaga ou comentário..."
          aria-label="Buscar candidato"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="w-full sm:w-80"
        />
        <select
          value={ordem}
          onChange={(e) => setOrdem(e.target.value as OrdemDosTalentos)}
          aria-label="Ordenar"
          className={seletor}
        >
          <option value="recentes">Mais recentes</option>
          <option value="nota">Maior nota</option>
          <option value="nome">Nome (A a Z)</option>
        </select>
        <Button size="sm" className="ml-auto" onClick={() => setEditando("novo")}>
          <PlusIcon className="h-3.5 w-3.5" />
          Novo candidato
        </Button>
      </div>

      <div className="mb-5 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por etapa">
        {(["", ...ORDEM_DAS_ETAPAS] as const).map((e) => (
          <button
            key={e || "todas"}
            type="button"
            onClick={() => setEtapa(e)}
            aria-pressed={etapa === e}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              etapa === e
                ? "border-brand-forte/50 bg-brand/15 text-ink"
                : "border-line bg-surface text-ink-muted hover:text-ink"
            }`}
          >
            {e ? ETAPAS[e].rotulo : "Todos"} ({e ? porEtapa[e] ?? 0 : talentos.length})
          </button>
        ))}
      </div>

      {erro && (
        <p role="alert" className="mb-4 rounded-lg bg-danger-light px-3 py-2 text-sm text-danger">
          {erro}
        </p>
      )}

      {carregando ? (
        <p className="py-10 text-center text-sm text-ink-muted">Carregando candidatos...</p>
      ) : visiveis.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface">
          <EmptyState
            className="py-14"
            icon={<FileBadgeIcon className="h-8 w-8" />}
            title={talentos.length === 0 ? "Nenhum candidato ainda" : "Nenhum candidato encontrado"}
            description={
              talentos.length === 0
                ? "Cadastre o primeiro candidato, anexe o currículo e faça uma avaliação rápida."
                : "Tente outra busca ou outra etapa."
            }
          />
        </div>
      ) : (
        <ul className="space-y-3">
          {visiveis.map((t) => (
            <CartaoDoTalento
              key={t.id}
              talento={t}
              apagando={apagando === t.id}
              ocupado={apagando === t.id || mudando.includes(t.id)}
              aoMudar={(campos) => mudar(t, campos)}
              aoEditar={() => setEditando(t)}
              aoApagar={() => apagar(t)}
            />
          ))}
        </ul>
      )}

      {editando && (
        <FormularioDoTalento
          key={editando === "novo" ? "novo" : editando.id}
          talento={editando === "novo" ? null : editando}
          aoFechar={fecharFormulario}
          aoSalvar={(salvo, aviso) => {
            setTalentos((lista) =>
              lista.some((x) => x.id === salvo.id) ? lista.map((x) => (x.id === salvo.id ? salvo : x)) : [salvo, ...lista]
            );
            setErro(aviso);
            setEditando(null);
          }}
        />
      )}
    </div>
  );
}

function CartaoDoTalento({
  talento: t,
  apagando,
  ocupado,
  aoMudar,
  aoEditar,
  aoApagar,
}: {
  talento: Talento;
  apagando: boolean;
  ocupado: boolean;
  aoMudar: (campos: Partial<Pick<Talento, "etapa" | "nota">>) => void;
  aoEditar: () => void;
  aoApagar: () => void;
}) {
  const whatsapp = linkDoWhatsApp(t.telefone);
  const contato = "text-brand-forte hover:underline";
  return (
    <li className={`rounded-2xl border border-line bg-surface p-4 ${apagando ? "opacity-50" : ""}`}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words text-sm font-semibold text-ink">{t.nome}</h3>
            <Badge tone={ETAPAS[t.etapa].tom}>{ETAPAS[t.etapa].rotulo}</Badge>
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">
            {t.vaga && <span className="font-medium text-ink">{t.vaga} · </span>}
            Cadastro em {dataCurta(t.created_at)}
          </p>
        </div>
        <Estrelas nota={t.nota} aoMudar={(nota) => aoMudar({ nota })} desabilitado={ocupado} />
      </div>

      {(t.email || t.telefone || t.link) && (
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 break-all text-xs text-ink-muted">
          {t.email && (
            <a href={`mailto:${encodeURIComponent(t.email).replace(/%40/g, "@")}`} className={contato}>
              {t.email}
            </a>
          )}
          {t.telefone &&
            (whatsapp ? (
              <a href={whatsapp} target="_blank" rel="noopener noreferrer" title="Abrir no WhatsApp" className={contato}>
                {t.telefone}
              </a>
            ) : (
              <span>{t.telefone}</span>
            ))}
          {t.link && (
            <a href={t.link} target="_blank" rel="noopener noreferrer" className={contato}>
              LinkedIn / portfólio
            </a>
          )}
        </p>
      )}

      {t.avaliacao && (
        <div className="mt-3 rounded-lg bg-canvas px-3 py-2">
          <p className="whitespace-pre-wrap break-words text-sm text-ink">{t.avaliacao}</p>
          {t.avaliado_em && <p className="mt-1 text-[11px] text-ink-muted">Avaliação de {dataCurta(t.avaliado_em)}</p>}
        </div>
      )}

      {t.curriculos.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          {t.curriculos.map((c) => (
            <li key={c.path} className="flex max-w-full items-center rounded-lg border border-line bg-canvas text-xs">
              <a
                href={linkDoArquivo(BUCKET, c.path)}
                target="_blank"
                rel="noopener noreferrer"
                title={`Abrir ${c.name}`}
                className="flex min-w-0 items-center gap-1.5 rounded-l-lg px-2.5 py-1.5 font-medium text-ink hover:bg-surface-hover"
              >
                <FileTextIcon className="h-3.5 w-3.5 flex-shrink-0 text-brand-forte" />
                <span className="truncate">{c.name}</span>
              </a>
              <a
                href={linkParaBaixar(BUCKET, c.path, c.name)}
                aria-label={`Baixar ${c.name}`}
                title="Baixar"
                className="flex-shrink-0 rounded-r-lg border-l border-line px-2 py-1.5 text-ink-muted hover:bg-surface-hover hover:text-ink"
              >
                <DownloadIcon className="h-3.5 w-3.5" />
              </a>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          value={t.etapa}
          disabled={ocupado}
          onChange={(e) => aoMudar({ etapa: e.target.value as EtapaDoTalento })}
          aria-label={`Etapa de ${t.nome}`}
          className="h-8 rounded-lg border border-line bg-surface px-2 text-xs text-ink focus:border-brand focus:outline-none"
        >
          {ORDEM_DAS_ETAPAS.map((e) => (
            <option key={e} value={e}>
              {ETAPAS[e].rotulo}
            </option>
          ))}
        </select>
        <Button size="sm" variant="secondary" onClick={aoEditar} disabled={ocupado}>
          <PencilIcon className="h-3.5 w-3.5" />
          {t.avaliacao ? "Editar" : "Editar / avaliar"}
        </Button>
        <button
          type="button"
          onClick={aoApagar}
          disabled={ocupado}
          aria-label={`Apagar ${t.nome}`}
          title="Apagar o candidato e os currículos"
          className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-danger-light hover:text-danger disabled:opacity-50"
        >
          <Trash2Icon className="h-3.5 w-3.5" />
        </button>
      </div>
    </li>
  );
}

"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { SearchInput } from "@/components/ui/SearchInput";
import { ChevronDownIcon, ChevronRightIcon } from "@/components/ui/icons";
import { formatarDataBR, formatarMoeda } from "@/lib/format";
import { mesDaFatura } from "@/lib/faturamento-avancado";
import { temaDaEmpresa } from "@/lib/pdf/temas";

export interface DetalheDaFatura {
  itens: { name: string; detail: string | null; quantity: number; unit_price: number; total: number; discount?: number }[];
  subtotal: number;
  desconto: number;
  imposto: number;
  impostoRotulo: string;
  total: number;
  observacoes: string;
  mes: string | null;
  pdf: boolean;
  faturaId: string;
  parcelas: { id: string; posicao: number; valor: number; vencimento: string; paga: boolean; pagoEm: string | null }[];
}

export interface LinhaDeBaixa {
  chave: string;
  alvo: "parcela" | "fatura";
  id: string;
  cliente: string;
  numero: string;
  descricao: string;
  parcela: string;
  vencimento: string;
  valor: number;
  paga: boolean;
  pagoEm: string | null;
  detalhe: DetalheDaFatura;
}

type Aba = "abertas" | "pagas" | "todas";

type AcaoDeBaixa = (alvo: "parcela" | "fatura", id: string, paga: boolean) => Promise<{ ok: true } | { erro: string }>;

// "acao" é a ação de servidor que dá a baixa (a da equipe ou a do acesso do
// financeiro) e "pdfBase" o começo do endereço do PDF da fatura.
export default function BaixaDeFaturas({
  linhas,
  hoje,
  acao,
  pdfBase,
}: {
  linhas: LinhaDeBaixa[];
  hoje: string;
  acao: AcaoDeBaixa;
  pdfBase: string;
}) {
  const router = useRouter();
  const [aba, setAba] = useState<Aba>("abertas");
  const [busca, setBusca] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [aberta, setAberta] = useState<string | null>(null);
  // Empresas e meses começam fechados; ao buscar ou filtrar por empresa, abrem sozinhos.
  const [empresaAberta, setEmpresaAberta] = useState<Record<string, boolean>>({});
  const [mesAberto, setMesAberto] = useState<Record<string, boolean>>({});
  const [trabalhando, setTrabalhando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [, comecar] = useTransition();

  const abertas = linhas.filter((l) => !l.paga);
  const totalAberto = abertas.reduce((s, l) => s + l.valor, 0);
  const vencidas = abertas.filter((l) => l.vencimento < hoje);
  const totalVencido = vencidas.reduce((s, l) => s + l.valor, 0);

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return linhas
      .filter((l) => (aba === "abertas" ? !l.paga : aba === "pagas" ? l.paga : true))
      .filter((l) => !empresa || l.cliente === empresa)
      .filter(
        (l) =>
          !termo ||
          l.cliente.toLowerCase().includes(termo) ||
          l.numero.toLowerCase().includes(termo) ||
          l.descricao.toLowerCase().includes(termo)
      )
      .sort((a, b) => (aba === "pagas" ? (b.pagoEm ?? "").localeCompare(a.pagoEm ?? "") : a.vencimento.localeCompare(b.vencimento)));
  }, [linhas, aba, busca, empresa]);

  const empresas = useMemo(() => Array.from(new Set(linhas.map((l) => l.cliente))).sort((a, b) => a.localeCompare(b, "pt-BR")), [linhas]);

  // Uma seção por empresa, em ordem alfabética; dentro dela vale a ordem da lista.
  const grupos = useMemo(() => {
    const mapa = new Map<string, LinhaDeBaixa[]>();
    for (const l of visiveis) mapa.set(l.cliente, [...(mapa.get(l.cliente) ?? []), l]);
    return Array.from(mapa, ([nome, itens]) => ({ nome, itens })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [visiveis]);

  async function mudar(l: LinhaDeBaixa, paga: boolean) {
    setErro(null);
    setTrabalhando(l.chave);
    const r = await acao(l.alvo, l.id, paga).catch(() => ({ erro: "Não deu pra atualizar o pagamento. Tente de novo." }));
    setTrabalhando(null);
    if ("erro" in r) return setErro(r.erro);
    comecar(() => router.refresh());
  }

  return (
    <div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface px-4 py-3">
          <p className="text-xs text-ink-muted">Em aberto ({abertas.length})</p>
          <p className="text-xl font-semibold text-ink">{formatarMoeda(totalAberto)}</p>
        </div>
        <div className="rounded-2xl border border-line bg-surface px-4 py-3">
          <p className="text-xs text-ink-muted">Vencidas ({vencidas.length})</p>
          <p className={`text-xl font-semibold ${vencidas.length > 0 ? "text-danger" : "text-ink"}`}>{formatarMoeda(totalVencido)}</p>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-line bg-surface p-0.5 text-xs font-medium">
          {(
            [
              ["abertas", "Em aberto"],
              ["pagas", "Pagas"],
              ["todas", "Todas"],
            ] as [Aba, string][]
          ).map(([v, rotulo]) => (
            <button
              key={v}
              type="button"
              onClick={() => setAba(v)}
              className={`rounded-md px-3 py-1.5 ${aba === v ? "bg-brand-light text-brand-forte" : "text-ink-muted hover:text-ink"}`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={empresa}
            onChange={(e) => setEmpresa(e.target.value)}
            aria-label="Filtrar por empresa"
            className="h-10 rounded-lg border border-line bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
          >
            <option value="">Todas as empresas</option>
            {empresas.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
          <SearchInput value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por cliente ou nº da fatura..." />
        </div>
      </div>

      {erro && <p role="alert" className="mb-3 rounded-lg bg-danger-light px-3 py-2 text-sm text-danger">{erro}</p>}

      {visiveis.length === 0 ? (
        <p className="rounded-2xl border border-line bg-surface px-4 py-10 text-center text-sm text-ink-muted">
          {aba === "abertas" ? "Nenhuma fatura em aberto." : "Nada por aqui."}
        </p>
      ) : (
        <div className="space-y-3">
          {grupos.map((g) => {
            const tema = temaDaEmpresa(g.nome);
            const marca = tema.chave !== "now" ? tema : null;
            const procurando = !!empresa || busca.trim() !== "";
            const empresaEstaAberta = empresaAberta[g.nome] ?? procurando;
            const abertosDoGrupo = g.itens.filter((l) => !l.paga);
            const totalDoGrupo = abertosDoGrupo.reduce((soma, l) => soma + l.valor, 0);

            // Meses do mais recente para o mais antigo.
            const porMes = new Map<string, { rotulo: string; itens: LinhaDeBaixa[] }>();
            for (const l of g.itens) {
              const mes = mesDaFatura({ reference_month: l.detalhe.mes, description: l.descricao, created_at: l.vencimento });
              const atual = porMes.get(mes.chave) ?? { rotulo: mes.rotulo, itens: [] };
              atual.itens.push(l);
              porMes.set(mes.chave, atual);
            }
            const meses = Array.from(porMes.entries()).sort((a, b) => b[0].localeCompare(a[0]));
            const Seta = empresaEstaAberta ? ChevronDownIcon : ChevronRightIcon;

            return (
              <section key={g.nome} aria-label={g.nome} className="overflow-hidden rounded-xl border border-line">
                <button
                  type="button"
                  onClick={() => setEmpresaAberta((v) => ({ ...v, [g.nome]: !empresaEstaAberta }))}
                  aria-expanded={empresaEstaAberta}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
                  style={marca ? { backgroundColor: marca.faixa } : undefined}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <Seta className="h-4 w-4 flex-shrink-0" style={marca ? { color: marca.detalheFaixa } : undefined} />
                    {marca?.logo ? (
                      <span className="flex items-center gap-3">
                        <span
                          className={marca.logoComBorda ? "rounded-md px-3 py-1.5" : ""}
                          style={marca.logoComBorda ? { border: `1px solid ${marca.sobreFaixa}` } : undefined}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={`/marcas/${marca.logo.arquivo}`}
                            alt={g.nome}
                            className={marca.mostrarNome ? "rounded-lg" : ""}
                            style={{ width: marca.logo.largura * 0.75, height: (marca.logo.largura * 0.75) / marca.logo.proporcao }}
                          />
                        </span>
                        {marca.mostrarNome && (
                          <span className="text-base font-extrabold tracking-[0.14em]" style={{ color: marca.sobreFaixa }}>
                            {marca.marca}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span
                        className={marca ? "text-base font-extrabold tracking-[0.14em]" : "text-sm font-semibold text-ink"}
                        style={marca ? { color: marca.sobreFaixa } : undefined}
                      >
                        {marca ? marca.marca : g.nome}
                      </span>
                    )}
                  </span>
                  <span className="flex-shrink-0 text-right text-xs" style={marca ? { color: marca.detalheFaixa } : undefined}>
                    <span className={marca ? "" : "text-ink-muted"}>
                      {g.itens.length} {g.itens.length === 1 ? "fatura" : "faturas"}
                      {totalDoGrupo > 0 && " · em aberto "}
                    </span>
                    {totalDoGrupo > 0 && (
                      <span className={`font-semibold ${marca ? "" : "text-ink"}`} style={marca ? { color: marca.sobreFaixa } : undefined}>
                        {formatarMoeda(totalDoGrupo)}
                      </span>
                    )}
                  </span>
                </button>

                {empresaEstaAberta && (
                  <div className="space-y-2 bg-surface p-2.5" style={marca ? { borderTop: `3px solid ${marca.destaque}` } : undefined}>
                    {meses.map(([chave, mes]) => {
                      const idMes = `${g.nome}|${chave}`;
                      const mesEstaAberto = mesAberto[idMes] ?? procurando;
                      const totalMes = mes.itens.reduce((soma, l) => soma + l.valor, 0);
                      const quitado = mes.itens.every((l) => l.paga);
                      const SetaMes = mesEstaAberto ? ChevronDownIcon : ChevronRightIcon;
                      return (
                        <div key={chave} className="rounded-lg border border-line">
                          <button
                            type="button"
                            onClick={() => setMesAberto((v) => ({ ...v, [idMes]: !mesEstaAberto }))}
                            aria-expanded={mesEstaAberto}
                            className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-surface-hover/50"
                          >
                            <span className="flex items-center gap-2 text-sm font-medium text-ink">
                              <SetaMes className="h-3.5 w-3.5 text-ink-muted" />
                              {mes.rotulo}
                            </span>
                            <span className="flex items-center gap-2">
                              <span className="text-sm font-semibold tabular-nums text-ink">{formatarMoeda(totalMes)}</span>
                              {quitado ? <Badge tone="success">Paga</Badge> : <Badge tone="brand">Em aberto</Badge>}
                            </span>
                          </button>
                          {mesEstaAberto && (
        <ul className="space-y-2 border-t border-line p-2.5">
          {mes.itens.map((l) => {
            const vencida = !l.paga && l.vencimento < hoje;
            return (
              <li key={l.chave} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {l.numero ? `Fatura ${l.numero}` : "Fatura"}
                    {l.parcela && <span className="ml-2 text-xs font-normal text-ink-muted">Parcela {l.parcela}</span>}
                  </p>
                  <p className="truncate text-xs text-ink-muted">
                    {l.descricao} · vence {formatarDataBR(l.vencimento)}
                    {l.paga && l.pagoEm && ` · paga em ${formatarDataBR(l.pagoEm)}`}
                  </p>
                </div>
                <div className="flex flex-shrink-0 items-center gap-3">
                  <span className="text-sm font-semibold tabular-nums text-ink">{formatarMoeda(l.valor)}</span>
                  {l.paga ? <Badge tone="success">Paga</Badge> : vencida ? <Badge tone="danger">Vencida</Badge> : <Badge tone="brand">Em aberto</Badge>}
                  {l.detalhe.pdf && (
                    <a
                      href={`${pdfBase}/${l.detalhe.faturaId}/pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center justify-center rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-hover"
                    >
                      Baixar boleto (PDF)
                    </a>
                  )}
                  {l.paga ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={trabalhando === l.chave}
                      onClick={() => {
                        if (window.confirm("Desfazer a baixa e voltar esta fatura para em aberto?")) mudar(l, false);
                      }}
                    >
                      Desfazer
                    </Button>
                  ) : (
                    <Button size="sm" disabled={trabalhando === l.chave} onClick={() => mudar(l, true)}>
                      {trabalhando === l.chave ? "Salvando..." : "Dar baixa"}
                    </Button>
                  )}
                </div>
                <div className="w-full">
                  <button
                    type="button"
                    aria-expanded={aberta === l.chave}
                    onClick={() => setAberta((a) => (a === l.chave ? null : l.chave))}
                    className="text-xs font-medium text-brand-forte hover:underline"
                  >
                    {aberta === l.chave ? "Ocultar detalhamento" : "Ver detalhamento"}
                  </button>
                  {aberta === l.chave && <Detalhamento d={l.detalhe} pdfBase={pdfBase} />}
                </div>
              </li>
            );
          })}
        </ul>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Detalhamento({ d, pdfBase }: { d: DetalheDaFatura; pdfBase: string }) {
  return (
    <div className="mt-3 space-y-3 rounded-xl border border-line bg-canvas p-3 text-xs">
      {d.mes && <p className="text-ink-muted">Referência: {d.mes.slice(5, 7)}/{d.mes.slice(0, 4)}</p>}
      {d.itens.length > 0 && (
        <ul className="divide-y divide-line">
          {d.itens.map((i, k) => (
            <li key={k} className="flex items-start justify-between gap-3 py-1.5">
              <span className="min-w-0">
                <span className="text-ink">
                  {Number(i.quantity) !== 1 && `${Number(i.quantity).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} × `}
                  {i.name}
                </span>
                {i.detail && <span className="mt-0.5 block text-ink-muted">{i.detail}</span>}
              </span>
              <span className="flex-shrink-0 text-right tabular-nums text-ink">
                {Number(i.unit_price) > 0 ? formatarMoeda(Number(i.total)) : "incluso"}
                {Number(i.discount) > 0 && d.desconto > 0 && (
                  <span className="mt-0.5 block font-semibold text-success">− {formatarMoeda(Number(i.discount))}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <dl className="ml-auto max-w-xs space-y-1">
        <div className="flex justify-between text-ink-muted">
          <dt>Subtotal</dt>
          <dd className="tabular-nums text-ink">{formatarMoeda(d.subtotal)}</dd>
        </div>
        {d.desconto > 0 && (
          <div className="flex justify-between text-success">
            <dt>Desconto</dt>
            <dd className="tabular-nums">− {formatarMoeda(d.desconto)}</dd>
          </div>
        )}
        {d.imposto > 0 && (
          <div className="flex justify-between text-ink-muted">
            <dt>{d.impostoRotulo}</dt>
            <dd className="tabular-nums text-ink">{formatarMoeda(d.imposto)}</dd>
          </div>
        )}
        <div className="flex justify-between border-t border-line pt-1 font-semibold text-ink">
          <dt>Total</dt>
          <dd className="tabular-nums">{formatarMoeda(d.total)}</dd>
        </div>
      </dl>
      {d.parcelas.length > 1 && (
        <div>
          <p className="mb-1 font-semibold text-ink">Parcelas</p>
          <ul className="space-y-0.5 text-ink-muted">
            {d.parcelas.map((p) => (
              <li key={p.id} className="flex justify-between gap-3">
                <span>
                  {p.posicao}ª · vence {formatarDataBR(p.vencimento)}
                  {p.paga && p.pagoEm && ` · paga em ${formatarDataBR(p.pagoEm)}`}
                </span>
                <span className="tabular-nums text-ink">
                  {formatarMoeda(p.valor)} {p.paga ? "· paga" : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {d.observacoes && <p className="whitespace-pre-wrap text-ink-muted">{d.observacoes}</p>}
      {d.pdf && (
        <a href={`${pdfBase}/${d.faturaId}/pdf`} target="_blank" rel="noopener noreferrer" className="inline-block font-medium text-brand-forte hover:underline">
          Abrir o PDF da fatura
        </a>
      )}
    </div>
  );
}

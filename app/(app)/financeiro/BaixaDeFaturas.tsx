"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { SearchInput } from "@/components/ui/SearchInput";
import { formatarDataBR, formatarMoeda } from "@/lib/format";
import { darBaixa } from "@/lib/actions/baixa-faturamento";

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
}

type Aba = "abertas" | "pagas" | "todas";

export default function BaixaDeFaturas({ linhas, hoje }: { linhas: LinhaDeBaixa[]; hoje: string }) {
  const router = useRouter();
  const [aba, setAba] = useState<Aba>("abertas");
  const [busca, setBusca] = useState("");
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
      .filter(
        (l) =>
          !termo ||
          l.cliente.toLowerCase().includes(termo) ||
          l.numero.toLowerCase().includes(termo) ||
          l.descricao.toLowerCase().includes(termo)
      )
      .sort((a, b) => (aba === "pagas" ? (b.pagoEm ?? "").localeCompare(a.pagoEm ?? "") : a.vencimento.localeCompare(b.vencimento)));
  }, [linhas, aba, busca]);

  async function mudar(l: LinhaDeBaixa, paga: boolean) {
    setErro(null);
    setTrabalhando(l.chave);
    const r = await darBaixa(l.alvo, l.id, paga).catch(() => ({ erro: "Não deu pra atualizar o pagamento. Tente de novo." }));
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
        <SearchInput value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por cliente ou nº da fatura..." />
      </div>

      {erro && <p role="alert" className="mb-3 rounded-lg bg-danger-light px-3 py-2 text-sm text-danger">{erro}</p>}

      {visiveis.length === 0 ? (
        <p className="rounded-2xl border border-line bg-surface px-4 py-10 text-center text-sm text-ink-muted">
          {aba === "abertas" ? "Nenhuma fatura em aberto." : "Nada por aqui."}
        </p>
      ) : (
        <ul className="space-y-2">
          {visiveis.map((l) => {
            const vencida = !l.paga && l.vencimento < hoje;
            return (
              <li key={l.chave} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {l.cliente}
                    {l.numero && <span className="ml-2 text-xs font-normal text-ink-muted">Fatura {l.numero}</span>}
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
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

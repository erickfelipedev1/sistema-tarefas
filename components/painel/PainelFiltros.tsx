"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/Button";

// Período (7/30/90 dias) e — só pra quem tem "ve_tudo" — de quem é o painel.
// O estado fica na URL (?periodo=&pessoa=), então dá pra compartilhar o link.
// "Exportar PDF" abre a impressão do navegador ("Salvar como PDF") com o painel
// como está na tela; a folha é ajustada em .painel-folha, no globals.css.
export default function PainelFiltros({
  periodoAtual,
  periodos,
  pessoas,
  pessoaAtual,
  nomeDoPdf,
}: {
  periodoAtual: string;
  periodos: { valor: string; rotulo: string }[];
  pessoas: { id: string; nome: string }[] | null;
  pessoaAtual: string;
  // Vira o nome do arquivo (o navegador usa o título da aba).
  nomeDoPdf: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  function trocar(chave: string, valor: string) {
    const novo = new URLSearchParams(params.toString());
    novo.set(chave, valor);
    router.push(`${pathname}?${novo}`);
  }

  function exportarPdf() {
    const tituloAnterior = document.title;
    document.title = nomeDoPdf.replace(/[\\/:*?"<>|]/g, "-");
    window.addEventListener("afterprint", () => { document.title = tituloAnterior; }, { once: true });
    window.print();
  }

  return (
    <div className="nao-imprime mb-5 flex flex-wrap items-center gap-3">
      <div className="inline-flex rounded-lg border border-line bg-surface p-1" role="group" aria-label="Período">
        {periodos.map((p) => (
          <button
            key={p.valor}
            onClick={() => trocar("periodo", p.valor)}
            aria-pressed={p.valor === periodoAtual}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              p.valor === periodoAtual
                ? "bg-brand text-navy"
                : "text-ink-muted hover:bg-surface-hover hover:text-ink"
            }`}
          >
            {p.rotulo}
          </button>
        ))}
      </div>

      {pessoas && (
        <select
          value={pessoaAtual}
          onChange={(e) => trocar("pessoa", e.target.value)}
          aria-label="Pessoa"
          className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
        >
          {pessoas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
        </select>
      )}

      <Button variant="secondary" size="sm" onClick={exportarPdf} className="ml-auto">
        Exportar PDF
      </Button>
    </div>
  );
}

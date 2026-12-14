import { redirect } from "next/navigation";
import { lerSessaoFinanceiro } from "@/lib/financeiro-auth";
import { carregarLinhasDeBaixa } from "@/lib/financeiro-dados";
import BaixaDeFaturas from "@/components/financeiro/BaixaDeFaturas";
import { Logo } from "@/components/ui/Logo";
import TrocarSenha from "@/components/TrocarSenhaDoPortal";
import { darBaixaFinanceiro, sairFinanceiro, trocarSenhaFinanceiro } from "./actions";

export const dynamic = "force-dynamic";

export const metadata = { title: "Financeiro · d.hub" };

// Área do financeiro (migration 0146): as faturas emitidas de todos os clientes,
// com o detalhamento, o PDF e a baixa do pagamento. Login próprio, sem conta no
// d.hub: não alcança tarefas, clientes nem qualquer outra tela.
export default async function AcessoFinanceiroPage() {
  const sessao = await lerSessaoFinanceiro();
  if (!sessao) redirect("/acesso-financeiro/login");

  const { linhas, hoje } = await carregarLinhasDeBaixa();

  return (
    <main className="mx-auto min-h-screen max-w-5xl bg-canvas px-4 py-8 sm:px-6">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <Logo tamanho="sm" className="mb-4" />
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Financeiro</h1>
          <p className="mt-1 text-sm text-ink-muted">As faturas emitidas. Dê baixa quando o pagamento cair.</p>
        </div>
        <div className="relative ml-auto flex items-center gap-1">
          <TrocarSenha acao={trocarSenhaFinanceiro} />
          <form action={sairFinanceiro}>
            <button
              type="submit"
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-ink-muted hover:bg-surface-hover hover:text-ink"
            >
              Sair ({sessao.username})
            </button>
          </form>
        </div>
      </header>
      <BaixaDeFaturas linhas={linhas} hoje={hoje} acao={darBaixaFinanceiro} pdfBase="/api/acesso-financeiro/faturas" />
    </main>
  );
}

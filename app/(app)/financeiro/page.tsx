import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/PageHeader";
import { WalletIcon } from "@/components/ui/icons";
import { perfilAtual } from "@/lib/sessao";
import { carregarLinhasDeBaixa } from "@/lib/financeiro-dados";
import { darBaixa } from "@/lib/actions/baixa-faturamento";
import BaixaDeFaturas from "@/components/financeiro/BaixaDeFaturas";

export const dynamic = "force-dynamic";

// Menu "Financeiro": as faturas emitidas de todos os clientes, pra dar baixa no
// pagamento (migration 0145). Só pra quem tem profiles.baixa_faturamento (ou já
// vê o faturamento); pra quem não tem, a página não existe. A baixa é a ação
// darBaixa (lib/actions/baixa-faturamento.ts), que não mexe em valores.
export default async function FinanceiroPage() {
  const perfil = await perfilAtual();
  const autorizado =
    perfil?.ativo !== false &&
    (perfil?.baixa_faturamento === true || perfil?.ve_faturamento === true || perfil?.ve_tudo === true);
  if (!autorizado) notFound();

  const { linhas, hoje } = await carregarLinhasDeBaixa();

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader
        icon={<WalletIcon className="h-8 w-8" />}
        title="Financeiro"
        subtitle="As faturas emitidas de todos os clientes. Dê baixa quando o pagamento cair."
      />
      <BaixaDeFaturas linhas={linhas} hoje={hoje} acao={darBaixa} pdfBase="/api/faturas" />
    </main>
  );
}

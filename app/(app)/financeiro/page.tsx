import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/PageHeader";
import { WalletIcon } from "@/components/ui/icons";
import { createAdminClient } from "@/lib/supabase/admin";
import { perfilAtual } from "@/lib/sessao";
import { calcularFatura, type ItemDaFatura } from "@/lib/faturamento-avancado";
import BaixaDeFaturas, { type DetalheDaFatura, type LinhaDeBaixa } from "./BaixaDeFaturas";

export const dynamic = "force-dynamic";

// Menu "Financeiro": as faturas emitidas de todos os clientes, pra dar baixa no
// pagamento (migration 0145). Só pra quem tem profiles.baixa_faturamento (ou já
// vê o faturamento); pra quem não tem, a página não existe. Lê com a
// service_role depois de conferir a permissão aqui; a baixa em si é a ação
// darBaixa (lib/actions/baixa-faturamento.ts), que não mexe em valores.
export default async function FinanceiroPage() {
  const perfil = await perfilAtual();
  const autorizado =
    perfil?.ativo !== false &&
    (perfil?.baixa_faturamento === true || perfil?.ve_faturamento === true || perfil?.ve_tudo === true);
  if (!autorizado) notFound();

  const admin = createAdminClient();
  const { data: faturas } = await admin
    .from("invoices")
    .select(
      "id, number, description, amount, due_date, status, paid_at, advanced, items, discount, tax_percent, tax_label, tax_added, notes, reference_month, projects(name), invoice_installments(id, position, amount, due_date, status, paid_at)"
    )
    .in("status", ["pending", "paid"])
    .order("due_date", { ascending: true })
    .limit(1000);

  const linhas: LinhaDeBaixa[] = [];
  for (const f of faturas ?? []) {
    const cliente = (f.projects as unknown as { name: string } | null)?.name ?? "—";
    const parcelas = ((f.invoice_installments as unknown as {
      id: string;
      position: number;
      amount: number;
      due_date: string;
      status: string;
      paid_at: string | null;
    }[]) ?? []).sort((a, b) => a.position - b.position);

    const itens = ((f.items as ItemDaFatura[] | null) ?? []).filter((i) => i && typeof i.name === "string");
    const totais = calcularFatura(itens, Number(f.discount) || 0, Number(f.tax_percent) || 0, f.tax_added === true);
    const impostoRotulo = `${(f.tax_label as string | null) || "Imposto"} (${String(Number(f.tax_percent) || 0).replace(".", ",")}%)${
      f.tax_added ? "" : " · incluso"
    }`;
    const detalhe: DetalheDaFatura = {
      itens,
      // Fatura antiga (sem itens): vale o valor gravado.
      subtotal: f.advanced === true ? totais.subtotal : Number(f.amount),
      desconto: f.advanced === true ? totais.desconto : 0,
      imposto: Number(f.tax_percent) > 0 ? totais.imposto : 0,
      impostoRotulo,
      total: f.advanced === true ? totais.total : Number(f.amount),
      observacoes: (f.notes as string | null) ?? "",
      mes: (f.reference_month as string | null) ?? null,
      pdf: f.advanced === true,
      faturaId: f.id as string,
      parcelas: parcelas.map((p) => ({ id: p.id, posicao: p.position, valor: Number(p.amount), vencimento: p.due_date, paga: p.status === "paid", pagoEm: p.paid_at })),
    };

    if (parcelas.length === 0) {
      linhas.push({
        chave: `fatura-${f.id}`,
        alvo: "fatura",
        id: f.id as string,
        cliente,
        numero: (f.number as string | null) ?? "",
        descricao: f.description as string,
        parcela: "",
        vencimento: f.due_date as string,
        valor: Number(f.amount),
        paga: f.status === "paid",
        pagoEm: (f.paid_at as string | null) ?? null,
        detalhe,
      });
      continue;
    }
    for (const p of parcelas) {
      linhas.push({
        chave: `parcela-${p.id}`,
        alvo: "parcela",
        id: p.id,
        cliente,
        numero: (f.number as string | null) ?? "",
        descricao: f.description as string,
        parcela: parcelas.length > 1 ? `${p.position}/${parcelas.length}` : "",
        vencimento: p.due_date,
        valor: Number(p.amount),
        paga: p.status === "paid",
        pagoEm: p.paid_at,
        detalhe,
      });
    }
  }

  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader
        icon={<WalletIcon className="h-8 w-8" />}
        title="Financeiro"
        subtitle="As faturas emitidas de todos os clientes. Dê baixa quando o pagamento cair."
      />
      <BaixaDeFaturas linhas={linhas} hoje={hoje} />
    </main>
  );
}

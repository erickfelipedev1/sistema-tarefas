import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { calcularFatura, type ItemDaFatura } from "@/lib/faturamento-avancado";
import type { DetalheDaFatura, LinhaDeBaixa } from "@/components/financeiro/BaixaDeFaturas";

// As faturas emitidas (pendentes e pagas) de todos os clientes, no formato da
// tela do financeiro. Lê com a service_role: quem chama confere a permissão.
export async function carregarLinhasDeBaixa(): Promise<{ linhas: LinhaDeBaixa[]; hoje: string }> {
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
    const nova = f.advanced === true;
    const detalhe: DetalheDaFatura = {
      itens,
      // Fatura antiga (sem itens): vale o valor gravado.
      subtotal: nova ? totais.subtotal : Number(f.amount),
      desconto: nova ? totais.desconto : 0,
      imposto: Number(f.tax_percent) > 0 ? totais.imposto : 0,
      impostoRotulo,
      total: nova ? totais.total : Number(f.amount),
      observacoes: (f.notes as string | null) ?? "",
      mes: (f.reference_month as string | null) ?? null,
      pdf: nova,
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
  return { linhas, hoje };
}

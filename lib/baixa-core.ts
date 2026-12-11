import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Núcleo da baixa de pagamento, sem autenticação: quem chama (a ação da equipe,
// lib/actions/baixa-faturamento.ts, ou a do acesso do financeiro,
// app/acesso-financeiro/actions.ts) confere a permissão antes. Só muda o status
// do pagamento — nunca valores, itens ou vencimentos.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ResultadoDaBaixa = { ok: true } | { erro: string };

// alvo "parcela": fatura nova, paga parcela a parcela (a fatura vira paga sozinha,
// pelo banco, quando a última é paga). alvo "fatura": fatura antiga, sem parcelas.
export async function aplicarBaixa(alvo: unknown, id: unknown, paga: unknown): Promise<ResultadoDaBaixa> {
  if (alvo !== "parcela" && alvo !== "fatura") return { erro: "Pedido inválido." };
  if (typeof id !== "string" || !UUID.test(id) || typeof paga !== "boolean") return { erro: "Pedido inválido." };

  const admin = createAdminClient();
  const campos = { status: paga ? "paid" : "pending", paid_at: paga ? new Date().toISOString() : null };

  if (alvo === "parcela") {
    const { data: parcela } = await admin
      .from("invoice_installments")
      .select("id, invoices!inner(status)")
      .eq("id", id)
      .maybeSingle();
    const faturaStatus = (parcela?.invoices as unknown as { status: string } | null)?.status;
    if (!parcela || (faturaStatus !== "pending" && faturaStatus !== "paid")) {
      return { erro: "Essa parcela não está disponível para baixa." };
    }
    // Só muda se o status for o oposto: repetir o pedido não regrava a data do pagamento.
    const { error } = await admin
      .from("invoice_installments")
      .update(campos)
      .eq("id", id)
      .eq("status", paga ? "pending" : "paid");
    if (error) return { erro: "Não deu pra atualizar o pagamento. Tente de novo." };
  } else {
    const { error, data } = await admin
      .from("invoices")
      .update(campos)
      .eq("id", id)
      .eq("advanced", false) // fatura nova tem parcelas: a baixa é por parcela
      .eq("status", paga ? "pending" : "paid")
      .select("id");
    if (error) return { erro: "Não deu pra atualizar o pagamento. Tente de novo." };
    if (!data || data.length === 0) {
      const { data: f } = await admin.from("invoices").select("advanced").eq("id", id).maybeSingle();
      if (f?.advanced) return { erro: "Essa fatura tem parcelas: dê baixa em cada parcela." };
    }
  }
  return { ok: true };
}

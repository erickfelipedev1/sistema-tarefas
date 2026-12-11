"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Dar baixa no pagamento (tela /financeiro). Roda com a service_role, então a
// autorização é conferida aqui: quem tem "baixa_faturamento" (migration 0145),
// "ve_faturamento" ou "ve_tudo", e ativo. Só mexe no status do pagamento — nunca
// em valores, itens ou vencimentos.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function pessoaAutorizada() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data } = await createAdminClient()
    .from("profiles")
    .select("ativo, ve_tudo, ve_faturamento, baixa_faturamento")
    .eq("id", user.id)
    .maybeSingle();
  if (!data || data.ativo === false) return false;
  return data.ve_tudo === true || data.ve_faturamento === true || data.baixa_faturamento === true;
}

// alvo "parcela": fatura nova, paga parcela a parcela (a fatura vira paga sozinha,
// pelo banco, quando a última é paga). alvo "fatura": fatura antiga, sem parcelas.
export async function darBaixa(
  alvo: "parcela" | "fatura",
  id: string,
  paga: boolean
): Promise<{ ok: true } | { erro: string }> {
  if (alvo !== "parcela" && alvo !== "fatura") return { erro: "Pedido inválido." };
  if (typeof id !== "string" || !UUID.test(id) || typeof paga !== "boolean") return { erro: "Pedido inválido." };
  if (!(await pessoaAutorizada())) return { erro: "Você não tem permissão para dar baixa." };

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
      // Já estava nesse estado, ou é uma fatura com parcelas: só avisa no segundo caso.
      const { data: f } = await admin.from("invoices").select("advanced").eq("id", id).maybeSingle();
      if (f?.advanced) return { erro: "Essa fatura tem parcelas: dê baixa em cada parcela." };
    }
  }

  revalidatePath("/financeiro");
  return { ok: true };
}

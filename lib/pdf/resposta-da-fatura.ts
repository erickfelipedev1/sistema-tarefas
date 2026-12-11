import "server-only";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { gerarPdfDaFatura } from "@/lib/pdf/fatura-pdf";
import type { DadosDoCliente, Emissor, FaturaAvancada, ParcelaDaFatura } from "@/lib/faturamento-avancado";

// Gera o PDF da fatura avançada (migration 0098) como resposta HTTP. Quem chama
// confere a permissão e escolhe o cliente do banco: o da pessoa logada (a RLS
// decide) ou a service_role (financeiro). somenteEmitidas = só pendente ou paga.
export async function respostaPdfDaFatura(db: SupabaseClient, id: string, somenteEmitidas: boolean) {
  const { data: fatura } = await db.from("invoices").select("*").eq("id", id).maybeSingle();
  if (!fatura || !(fatura as FaturaAvancada & { advanced?: boolean }).advanced) {
    return NextResponse.json({ erro: "Fatura não encontrada." }, { status: 404 });
  }
  if (somenteEmitidas && fatura.status !== "pending" && fatura.status !== "paid") {
    return NextResponse.json({ erro: "Fatura não encontrada." }, { status: 404 });
  }
  const f = fatura as FaturaAvancada;

  const [{ data: parcelas }, { data: emissor }, { data: cliente }, { data: projeto }] = await Promise.all([
    db.from("invoice_installments").select("*").eq("invoice_id", f.id).order("position"),
    db.from("billing_issuer").select("*").eq("id", 1).maybeSingle(),
    db.from("client_billing_info").select("*").eq("project_id", f.project_id).maybeSingle(),
    db.from("projects").select("name").eq("id", f.project_id).maybeSingle(),
  ]);

  try {
    const pdf = await gerarPdfDaFatura({
      fatura: f,
      parcelas: (parcelas ?? []) as ParcelaDaFatura[],
      emissor: (emissor as Emissor | null) ?? null,
      cliente: (cliente as DadosDoCliente | null) ?? null,
      nomeDoCliente: (projeto?.name as string | undefined) ?? "Cliente",
    });
    const nome = `fatura-${f.number ?? f.id.slice(0, 8)}.pdf`;
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${nome}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    console.error("PDF da fatura falhou:", e);
    return NextResponse.json({ erro: "Não deu pra gerar o PDF da fatura." }, { status: 500 });
  }
}

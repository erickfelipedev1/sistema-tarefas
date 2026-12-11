import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { lerSessaoFinanceiro } from "@/lib/financeiro-auth";
import { respostaPdfDaFatura } from "@/lib/pdf/resposta-da-fatura";

// PDF da fatura para o acesso do financeiro (migration 0146): sessão própria,
// só faturas emitidas.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  if (!(await lerSessaoFinanceiro())) {
    return NextResponse.json({ erro: "Entre no acesso do financeiro pra abrir a fatura." }, { status: 401 });
  }
  return respostaPdfDaFatura(createAdminClient(), params.id, true);
}

import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { respostaPdfDaFatura } from "@/lib/pdf/resposta-da-fatura";

// PDF da fatura avançada (migration 0098). Quem pede precisa estar logado e a
// RLS decide o resto: só quem pode ver faturamento enxerga a fatura, então
// para os outros a resposta é "não encontrada". Quem tem só a permissão de
// Financeiro (migration 0145) não passa pela RLS do faturamento: a leitura vai
// pela service_role, só das faturas emitidas.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ erro: "Entre no d.hub pra baixar a fatura." }, { status: 401 });

  const { data: perfil } = await createAdminClient()
    .from("profiles")
    .select("ativo, baixa_faturamento")
    .eq("id", user.id)
    .maybeSingle();
  const soFinanceiro = perfil?.ativo !== false && perfil?.baixa_faturamento === true;
  return respostaPdfDaFatura(soFinanceiro ? createAdminClient() : supabase, params.id, soFinanceiro);
}

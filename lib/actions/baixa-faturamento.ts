"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { aplicarBaixa, type ResultadoDaBaixa } from "@/lib/baixa-core";

// Dar baixa no pagamento (tela /financeiro, da equipe). A autorização é
// conferida aqui: quem tem "baixa_faturamento" (migration 0145),
// "ve_faturamento" ou "ve_tudo", e ativo. A baixa em si é lib/baixa-core.ts.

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

export async function darBaixa(alvo: "parcela" | "fatura", id: string, paga: boolean): Promise<ResultadoDaBaixa> {
  if (!(await pessoaAutorizada())) return { erro: "Você não tem permissão para dar baixa." };
  const r = await aplicarBaixa(alvo, id, paga);
  if ("ok" in r) revalidatePath("/financeiro");
  return r;
}

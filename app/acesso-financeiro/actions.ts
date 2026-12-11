"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { conferirSenha, normalizarUsuarioCliente } from "@/lib/client-auth";
import { apagarSessaoFinanceiro, gravarSessaoFinanceiro, lerSessaoFinanceiro } from "@/lib/financeiro-auth";
import { aplicarBaixa, type ResultadoDaBaixa } from "@/lib/baixa-core";

// Server Actions do acesso do financeiro (migration 0146). Tudo roda com a
// service_role; a autorização é o cookie assinado de lib/financeiro-auth.ts.

// Hash de mentira, só pra gastar o mesmo tempo quando o usuário não existe (o
// tempo da resposta não revela quais usuários existem).
const HASH_FALSO = `scrypt$${"0".repeat(32)}$${"0".repeat(128)}`;

export async function entrarFinanceiro(usuario: string, senha: string): Promise<{ erro: string }> {
  const username = normalizarUsuarioCliente(typeof usuario === "string" ? usuario : "");
  const admin = createAdminClient();
  const { data: login } = await admin
    .from("financeiro_logins")
    .select("id, password_hash, ativo, bloqueado_ate")
    .eq("username", username)
    .maybeSingle();

  if (login?.bloqueado_ate && Date.parse(login.bloqueado_ate) > Date.now()) {
    return { erro: "Muitas tentativas. Espere alguns minutos e tente de novo." };
  }

  // Mesmo erro (e mesmo tempo) pra usuário inexistente, desativado e senha errada.
  const senhaTexto = typeof senha === "string" && senha.length <= 200 ? senha : "";
  const confere = await conferirSenha(senhaTexto, login?.password_hash ?? HASH_FALSO);
  if (!login || login.ativo !== true || !senhaTexto || !confere) {
    // A contagem e o bloqueio são feitos no banco, num passo só (migration 0146).
    if (login) await admin.rpc("financeiro_registrar_falha", { p_id: login.id });
    return { erro: "Usuário ou senha incorretos." };
  }

  await admin
    .from("financeiro_logins")
    .update({ falhas: 0, bloqueado_ate: null, last_login_at: new Date().toISOString() })
    .eq("id", login.id);

  gravarSessaoFinanceiro(login.id, login.password_hash);
  redirect("/acesso-financeiro");
}

export async function sairFinanceiro() {
  apagarSessaoFinanceiro();
  redirect("/acesso-financeiro/login");
}

export async function darBaixaFinanceiro(alvo: "parcela" | "fatura", id: string, paga: boolean): Promise<ResultadoDaBaixa> {
  if (!(await lerSessaoFinanceiro())) return { erro: "Sua sessão expirou. Entre de novo." };
  const r = await aplicarBaixa(alvo, id, paga);
  if ("ok" in r) revalidatePath("/acesso-financeiro");
  return r;
}

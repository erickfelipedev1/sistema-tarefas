"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { conferirSenha, hashSenha, normalizarUsuarioCliente } from "@/lib/client-auth";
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

// Troca a senha do próprio login (o id vem do cookie, nunca da tela). Pede a
// atual, e errar conta pro mesmo bloqueio da tela de entrada.
export async function trocarSenhaFinanceiro(
  senhaAtual: string,
  senhaNova: string
): Promise<{ ok: true } | { erro: string }> {
  const sessao = await lerSessaoFinanceiro();
  if (!sessao) return { erro: "Sua sessão expirou. Entre de novo." };
  if (typeof senhaAtual !== "string" || typeof senhaNova !== "string") return { erro: "Preencha as senhas." };
  if (senhaNova.length < 8) return { erro: "A senha nova precisa ter pelo menos 8 caracteres." };
  if (senhaAtual.length > 200 || senhaNova.length > 200) return { erro: "A senha pode ter até 200 caracteres." };
  if (senhaNova === senhaAtual) return { erro: "A senha nova precisa ser diferente da atual." };

  const admin = createAdminClient();
  const { data: login } = await admin
    .from("financeiro_logins")
    .select("password_hash, bloqueado_ate")
    .eq("id", sessao.loginId)
    .maybeSingle();
  if (!login) return { erro: "Sua sessão expirou. Entre de novo." };
  if (login.bloqueado_ate && Date.parse(login.bloqueado_ate) > Date.now()) {
    return { erro: "Muitas tentativas. Espere alguns minutos e tente de novo." };
  }
  if (!(await conferirSenha(senhaAtual, login.password_hash))) {
    await admin.rpc("financeiro_registrar_falha", { p_id: sessao.loginId });
    return { erro: "A senha atual não confere." };
  }

  const novoHash = await hashSenha(senhaNova);
  const { error } = await admin
    .from("financeiro_logins")
    .update({ password_hash: novoHash, falhas: 0, bloqueado_ate: null })
    .eq("id", sessao.loginId);
  if (error) return { erro: "Não deu pra trocar a senha. Tente de novo." };

  // A senha nova derruba as sessões abertas; esta continua, com cookie novo.
  gravarSessaoFinanceiro(sessao.loginId, novoHash);
  return { ok: true };
}

export async function darBaixaFinanceiro(alvo: "parcela" | "fatura", id: string, paga: boolean): Promise<ResultadoDaBaixa> {
  if (!(await lerSessaoFinanceiro())) return { erro: "Sua sessão expirou. Entre de novo." };
  const r = await aplicarBaixa(alvo, id, paga);
  if ("ok" in r) revalidatePath("/acesso-financeiro");
  return r;
}

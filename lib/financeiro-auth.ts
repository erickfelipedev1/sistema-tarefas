import { createHash, createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

// Login do financeiro (/acesso-financeiro) — separado do login da equipe e do
// do cliente (migration 0146). Sem Supabase Auth: a senha fica com hash scrypt
// em financeiro_logins (mesmo formato de lib/client-auth.ts) e a sessão é um
// cookie assinado com HMAC. A assinatura inclui uma marca da senha atual, então
// trocar a senha derruba as sessões abertas. Só roda no servidor.

export const COOKIE_FINANCEIRO = "now_financeiro";
const DURACAO_SESSAO_SEGUNDOS = 60 * 60 * 24 * 7; // 7 dias

function chaveAssinatura() {
  const segredo = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!segredo) throw new Error("SUPABASE_SERVICE_ROLE_KEY não configurada.");
  return createHash("sha256").update(`now-financeiro-sessao:${segredo}`).digest();
}

const marcaDaSenha = (hash: string) => createHash("sha256").update(hash).digest("hex").slice(0, 16);
const assinar = (conteudo: string) => createHmac("sha256", chaveAssinatura()).update(conteudo).digest("base64url");

export function gravarSessaoFinanceiro(loginId: string, passwordHash: string) {
  const expira = Math.floor(Date.now() / 1000) + DURACAO_SESSAO_SEGUNDOS;
  const conteudo = `${loginId}.${expira}`;
  cookies().set(COOKIE_FINANCEIRO, `${conteudo}.${assinar(`${conteudo}.${marcaDaSenha(passwordHash)}`)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: DURACAO_SESSAO_SEGUNDOS,
  });
}

export function apagarSessaoFinanceiro() {
  cookies().delete(COOKIE_FINANCEIRO);
}

export interface SessaoFinanceiro {
  loginId: string;
  username: string;
}

// Confere o cookie e relê o login no banco a cada acesso: se a equipe desativar
// o acesso ou a senha mudar, a sessão para de valer na hora.
export async function lerSessaoFinanceiro(): Promise<SessaoFinanceiro | null> {
  const valor = cookies().get(COOKIE_FINANCEIRO)?.value;
  if (!valor) return null;
  const partes = valor.split(".");
  if (partes.length !== 3) return null;
  const [loginId, expira, assinatura] = partes;
  if (Number(expira) < Math.floor(Date.now() / 1000)) return null;

  const { data } = await createAdminClient()
    .from("financeiro_logins")
    .select("id, username, password_hash, ativo")
    .eq("id", loginId)
    .maybeSingle();
  if (!data || data.ativo !== true) return null;

  const esperada = Buffer.from(assinar(`${loginId}.${expira}.${marcaDaSenha(data.password_hash)}`));
  const recebida = Buffer.from(assinatura);
  if (esperada.length !== recebida.length || !timingSafeEqual(esperada, recebida)) return null;
  return { loginId: data.id, username: data.username };
}

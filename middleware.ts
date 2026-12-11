import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Protege as rotas: quem não está logado é mandado para /login. Quem
 * ainda não preencheu o próprio nome é mandado para /onboarding.
 */
export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(
          cookiesToSet: { name: string; value: string; options: CookieOptions }[]
        ) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // getClaims confere o token localmente quando o projeto usa chave
  // assimétrica (sem ida ao Supabase); senão cai no getUser. Também renova a
  // sessão vencida.
  const { data: claims } = await supabase.auth.getClaims();
  const user = claims?.claims?.sub ? { id: claims.claims.sub as string } : null;

  const { pathname } = request.nextUrl;
  const isLoginRoute = pathname.startsWith("/login");
  // Página pública de progresso do projeto (link que o cliente recebe) —
  // não passa por login, o acesso é controlado pelo token na própria URL.
  // Área do cliente (/cliente) tem login próprio (lib/client-auth.ts), sem
  // sessão do Supabase — também não passa pelo login da equipe.
  const isPublicRoute =
    pathname.startsWith("/progresso") ||
    // Política de privacidade (o Google exige um endereço público dela).
    pathname === "/privacidade" ||
    pathname === "/cliente" ||
    pathname.startsWith("/cliente/") ||
    // Acesso do financeiro (migration 0146): login próprio, sem sessão do Supabase.
    pathname === "/acesso-financeiro" ||
    pathname.startsWith("/acesso-financeiro/");
  // Rotas de API (ex: /api/mcp) cuidam da própria autenticação (Bearer
  // token pessoal, no caso do MCP) — não fazem parte do fluxo de login por
  // cookie, então não podem ser redirecionadas pra /login aqui.
  const isApiRoute = pathname.startsWith("/api/");
  // Endpoints OAuth chamados de servidor pra servidor pelo app de IA
  // (ChatGPT) — sem cookie. /oauth/authorize NÃO entra aqui: precisa do
  // login da equipe.
  const isOAuthMachineRoute =
    pathname.startsWith("/.well-known/") ||
    pathname === "/oauth/token" ||
    pathname === "/oauth/register";
  if (isOAuthMachineRoute) return response;

  // Arquivos do PWA (manifesto, service worker, tela offline) abrem sem login.
  if (
    pathname === "/sw.js" ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/offline.html"
  ) {
    return response;
  }

  if (!user && !isLoginRoute && !isPublicRoute && !isApiRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    // Volta pra onde a pessoa estava depois de entrar (ex: a tela de
    // autorizar o ChatGPT).
    url.search = "";
    url.searchParams.set("next", pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }

  if (user && isLoginRoute) {
    const next = request.nextUrl.searchParams.get("next");
    if (next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\")) {
      return NextResponse.redirect(new URL(next, request.url));
    }
    const url = request.nextUrl.clone();
    url.search = "";
    url.pathname = "/board";
    return NextResponse.redirect(url);
  }

  // Nas telas do sistema (app/(app)) o nome e a senha padrão são conferidos
  // no layout, que já lê o perfil — aqui sobrou só a tela de autorizar a IA,
  // que fica fora desse layout. Economiza uma consulta em toda navegação.
  if (user && pathname.startsWith("/oauth/authorize")) {
    // "*" em vez de listar colunas: precisa_trocar_senha só existe depois da
    // migration 0037, e sem ela esta consulta não pode falhar (senão todo
    // mundo cairia no onboarding).
    const { data: profile } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (!profile?.name) {
      const url = request.nextUrl.clone();
      url.pathname = "/onboarding";
      return NextResponse.redirect(url);
    }

    // Senha padrão: só libera o sistema depois de criar uma senha nova.
    const isTrocarSenhaRoute = pathname.startsWith("/trocar-senha");
    if (profile.precisa_trocar_senha === true && !isTrocarSenhaRoute) {
      const url = request.nextUrl.clone();
      url.pathname = "/trocar-senha";
      url.search = "";
      url.searchParams.set("next", pathname + request.nextUrl.search);
      return NextResponse.redirect(url);
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp4)$).*)",
  ],
};

import { redirect } from "next/navigation";
import { clienteDaRequisicao, perfilAtual, usuarioAtual } from "@/lib/sessao";
import AppShell from "@/components/AppShell";
import { carregarClientesVisiveis, estaArquivado } from "@/lib/clientes-visiveis";
import NotificationsProvider from "@/lib/notifications";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await clienteDaRequisicao();
  const user = await usuarioAtual();

  if (!user) redirect("/login");

  // Uma consulta só pro perfil (nome, foto, cargo, ve_tudo, senha padrão).
  const profile = await perfilAtual();

  // Portões que antes rodavam no middleware em toda requisição: sem nome →
  // onboarding; senha padrão → trocar a senha antes de usar o sistema.
  // Saiu da equipe (migration 0084): encerra a sessão que ainda estava aberta.
  if (profile?.ativo === false) redirect("/sair");
  if (!profile?.name) redirect("/onboarding");
  if (profile.precisa_trocar_senha === true) redirect("/trocar-senha");

  const userLabel =
    (user.user_metadata?.username as string | undefined) ?? user.email?.split("@")[0] ?? "";

  // No menu: os clientes da pessoa (todos, pra quem tem "ve_tudo"), sem os
  // arquivados. Mesma regra da lista (lib/clientes-visiveis.ts).
  const verTudo = profile.ve_tudo === true;
  const projects = (
    await carregarClientesVisiveis(supabase, user.id, verTudo, { coluna: "name", crescente: true })
  ).filter((p) => !estaArquivado(p));

  return (
    <NotificationsProvider currentUserId={user.id}>
      <AppShell
        currentUserId={user.id}
        verTudo={verTudo}
        veTalentos={profile.ve_talentos === true}
        veFinanceiro={profile.baixa_faturamento === true}
        userLabel={userLabel}
        userName={(profile.name as string | null) ?? null}
        avatarUrl={(profile.avatar_url as string | null) ?? null}
        userCargo={(profile.cargo as string | null | undefined) ?? null}
        initialProjects={projects}
      >
        {children}
      </AppShell>
    </NotificationsProvider>
  );
}

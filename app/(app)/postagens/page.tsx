import { clienteDaRequisicao, perfilAtual, usuarioAtual } from "@/lib/sessao";
import Coreografia from "@/components/movimento/Coreografia";
import PostagensView from "@/components/posts/PostagensView";
import { PageHeader } from "@/components/ui/PageHeader";
import type { Post } from "@/lib/types";

export const metadata = { title: "Calendário de postagem · d.hub" };

// Calendário de postagem: os posts de todos os clientes por data prevista.
export default async function PostagensPage() {
  const supabase = await clienteDaRequisicao();

  const [user, perfil] = await Promise.all([usuarioAtual(), perfilAtual()]);
  const [{ data: posts }, { data: clientes }, { data: profiles }] = await Promise.all([
    supabase
      .from("posts")
      .select("*")
      .order("scheduled_date", { ascending: true, nullsFirst: false })
      .limit(2000),
    supabase.from("projects").select("id, name, instagram_account_id, instagram_username").order("name", { ascending: true }),
    supabase.from("profiles").select("id, username, name, avatar_url, ativo").order("name", { ascending: true }),
  ]);

  const instagramDosClientes: Record<string, string> = {};
  for (const c of clientes ?? []) {
    if (c.instagram_account_id) instagramDosClientes[c.id] = (c.instagram_username as string | null) ?? "";
  }

  return (
    <Coreografia>
      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 sm:py-8">
        <PageHeader
          title="Calendário de postagem"
          subtitle="Os posts de todos os clientes por data prevista. Arraste pra remarcar, clique pra abrir o post."
        />
        <div data-mov="card" className="rounded-2xl border border-line bg-surface p-3 sm:p-4">
          <PostagensView
            postsIniciais={(posts ?? []) as Post[]}
            clientes={(clientes ?? []).map((c) => ({ id: c.id, name: c.name }))}
            usuario={{
              id: user?.id ?? "",
              label: (user?.user_metadata?.username as string | undefined) ?? user?.email?.split("@")[0] ?? "",
              souLider: perfil?.ve_tudo === true,
            }}
            profiles={profiles ?? []}
            instagramDosClientes={instagramDosClientes}
          />
        </div>
      </main>
    </Coreografia>
  );
}

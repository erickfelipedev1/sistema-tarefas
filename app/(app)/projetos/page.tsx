import { clienteDaRequisicao, usuarioAtual } from "@/lib/sessao";
import ProjectsList from "@/components/ProjectsList";
import Coreografia from "@/components/movimento/Coreografia";
import { podeVerTudo } from "@/lib/permissions";
import { carregarClientesVisiveis } from "@/lib/clientes-visiveis";
import { pacotesDisponiveis, pacotesDosClientes } from "@/lib/pacotes";

export default async function ProjetosPage() {
  const supabase = await clienteDaRequisicao();
  const user = await usuarioAtual();

  const currentUserLabel =
    (user?.user_metadata?.username as string | undefined) ?? user?.email?.split("@")[0] ?? "";

  // A liderança ("ve_tudo") vê todos os clientes; os demais, os seus
  // (lib/clientes-visiveis.ts). Os arquivados vão junto, pra aba deles.
  const verTudo = await podeVerTudo(supabase, user?.id);
  const projects = user
    ? await carregarClientesVisiveis(supabase, user.id, verTudo, { coluna: "created_at", crescente: false })
    : [];

  // O pacote de cada cliente neste mês (migration 0055), só nome e ordem, sem
  // valor — pra lista agrupar por pacote — e os pacotes que dá pra escolher
  // (migration 0056). Sem as migrations, a lista fica sem os grupos e sem a
  // opção de trocar.
  const [pacotes, disponiveis] = await Promise.all([pacotesDosClientes(supabase), pacotesDisponiveis(supabase)]);

  // Fotinha dos responsáveis (ou de quem criou) de cada cliente, mostrada no
  // card, e a lista de pessoas pra escolher os responsáveis.
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, username, name, avatar_url, ativo");

  return (
    <Coreografia>
    <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 sm:py-8">
      <ProjectsList
        initialProjects={projects}
        currentUserId={user?.id ?? null}
        currentUserLabel={currentUserLabel}
        verTudo={verTudo}
        profiles={profiles ?? []}
        pacotes={pacotes}
        pacotesDisponiveis={disponiveis}
        title={verTudo ? "Todos os clientes" : "Meus clientes"}
        subtitle="Organize seus clientes, equipes e entregas em um só lugar."
      />
    </main>
    </Coreografia>
  );
}

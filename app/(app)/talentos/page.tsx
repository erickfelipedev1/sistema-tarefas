import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/PageHeader";
import { FileBadgeIcon } from "@/components/ui/icons";
import Coreografia from "@/components/movimento/Coreografia";
import TalentosView from "@/components/talentos/TalentosView";
import { perfilAtual } from "@/lib/sessao";

export const dynamic = "force-dynamic";

// Menu "Banco de Talentos": candidatos, currículos e avaliação breve
// (migration 0137). Só pra quem tem profiles.ve_talentos; pra quem não tem, a
// página não existe (e o banco não devolve nada de qualquer jeito).
export default async function TalentosPage() {
  const perfil = await perfilAtual();
  if (perfil?.ve_talentos !== true) notFound();

  return (
    <Coreografia>
      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
        <PageHeader
          icon={<FileBadgeIcon className="h-8 w-8" />}
          title="Banco de Talentos"
          subtitle="Guarde os currículos e avalie os candidatos. Só quem tem permissão vê esta página e os arquivos."
        />
        <TalentosView />
      </main>
    </Coreografia>
  );
}

import Coreografia from "@/components/movimento/Coreografia";
import NewsletterView from "@/components/NewsletterView";
import { NewspaperIcon } from "@/components/ui/icons";
import { PageHeader } from "@/components/ui/PageHeader";
import { buscarNoticias } from "@/lib/noticias";
import { diaSP } from "@/lib/painel";

// Menu "Newsletter": últimas notícias de marketing digital, dos feeds dos
// portais (lib/noticias.ts). Todo mundo da equipe vê.
export default async function NewsletterPage() {
  const resposta = await buscarNoticias().catch((e) => {
    console.error("[newsletter]", e);
    return null;
  });
  const agora = new Date();

  return (
    <Coreografia>
      <main className="mx-auto max-w-[1100px] px-4 py-6 sm:px-6 sm:py-8">
        <PageHeader
          icon={<NewspaperIcon className="h-8 w-8" />}
          title="Newsletter"
          subtitle="As últimas notícias de marketing digital, direto dos portais."
        />
        {resposta ? (
          <NewsletterView
            noticias={resposta.noticias}
            buscadoEm={resposta.buscadoEm}
            hoje={diaSP(agora)}
            ontem={diaSP(new Date(agora.getTime() - 86_400_000))}
          />
        ) : (
          <p className="rounded-2xl border border-line bg-surface px-5 py-10 text-center text-sm text-ink-muted">
            Os portais não responderam agora. Tente de novo em alguns minutos.
          </p>
        )}
      </main>
    </Coreografia>
  );
}

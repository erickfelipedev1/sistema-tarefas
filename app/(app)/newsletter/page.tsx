import Link from "next/link";
import Coreografia from "@/components/movimento/Coreografia";
import NewsletterView from "@/components/NewsletterView";
import { NewspaperIcon } from "@/components/ui/icons";
import { PageHeader } from "@/components/ui/PageHeader";
import { buscarNoticias } from "@/lib/noticias";
import { AREAS } from "@/lib/noticias-temas";
import { diaSP } from "@/lib/painel";

// Menu "Newsletter": últimas notícias dos feeds dos portais (lib/noticias.ts),
// em três áreas. A área fica na URL (?area=comex), então dá pra mandar o link.
// Todo mundo da equipe vê.
export default async function NewsletterPage({ searchParams }: { searchParams?: { area?: string } }) {
  const area = AREAS.find((a) => a.id === searchParams?.area) ?? AREAS[0];
  const resposta = await buscarNoticias(area.id).catch((e) => {
    console.error("[newsletter]", e);
    return null;
  });
  const agora = new Date();

  return (
    // key: trocar de área remonta a lista (o filtro de tema volta pra Todas).
    <Coreografia key={area.id}>
      <main className="mx-auto max-w-[1100px] px-4 py-6 sm:px-6 sm:py-8">
        <PageHeader
          icon={<NewspaperIcon className="h-8 w-8" />}
          title="Newsletter"
          subtitle={area.subtitulo}
        />
        <nav aria-label="Áreas" className="mb-4 flex gap-5 overflow-x-auto border-b border-line">
          {AREAS.map((a) => (
            <Link
              key={a.id}
              href={a.id === AREAS[0].id ? "/newsletter" : `/newsletter?area=${a.id}`}
              aria-current={a.id === area.id ? "page" : undefined}
              className={`-mb-px whitespace-nowrap border-b-2 pb-2.5 text-sm font-medium transition-colors ${
                a.id === area.id ? "border-brand-forte text-ink" : "border-transparent text-ink-muted hover:text-ink"
              }`}
            >
              {a.rotulo}
            </Link>
          ))}
        </nav>
        {resposta ? (
          <NewsletterView
            temas={area.temas}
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

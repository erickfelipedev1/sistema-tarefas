"use client";

import { useState } from "react";
import type { Noticia, Tema } from "@/lib/noticias-temas";

const POR_VEZ = 25;
const FUSO = "America/Sao_Paulo";

// Horário de Brasília fixo: igual no servidor e no navegador.
const dia = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: FUSO });
const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });

// Lista da Newsletter: três destaques com capa e o resto agrupado por dia. A
// matéria abre no portal, em outra aba.
export default function NewsletterView({
  temas,
  noticias,
  buscadoEm,
  hoje,
  ontem,
}: {
  temas: Tema[];
  noticias: Noticia[];
  buscadoEm: string;
  hoje: string; // AAAA-MM-DD
  ontem: string;
}) {
  const [tema, setTema] = useState<string | null>(null);
  const [limite, setLimite] = useState(POR_VEZ);
  // Capa que o portal não deixou carregar: a notícia segue sem imagem.
  const [semCapa, setSemCapa] = useState<string[]>([]);

  const filtradas = tema ? noticias.filter((n) => n.temas.includes(tema)) : noticias;
  const comCapa = filtradas.filter((n) => n.imagem && !semCapa.includes(n.link)).slice(0, 3);
  const destaques = comCapa.length === 3 ? comCapa : [];
  const lista = filtradas.filter((n) => !destaques.includes(n));

  const porDia: { dia: string; itens: Noticia[] }[] = [];
  for (const n of lista.slice(0, limite)) {
    const d = dia(n.publicadaEm);
    const ultimo = porDia[porDia.length - 1];
    if (ultimo?.dia === d) ultimo.itens.push(n);
    else porDia.push({ dia: d, itens: [n] });
  }

  const nomeDoDia = (d: string) =>
    d === hoje
      ? "Hoje"
      : d === ontem
        ? "Ontem"
        : new Date(`${d}T12:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });

  const quando = (n: Noticia) => {
    const d = dia(n.publicadaEm);
    if (d === hoje) return hora(n.publicadaEm);
    if (d === ontem) return "Ontem";
    return `${d.slice(8)}/${d.slice(5, 7)}`;
  };

  function tirarCapa(link: string) {
    setSemCapa((s) => (s.includes(link) ? s : [...s, link]));
  }

  function escolher(novo: string | null) {
    setTema(novo);
    setLimite(POR_VEZ);
  }

  return (
    <>
      <div data-mov="topo" className="mb-5 flex flex-wrap items-center gap-2">
        {[{ id: null, rotulo: "Todas" }, ...temas].map((t) => (
          <button
            key={t.id ?? "todas"}
            type="button"
            onClick={() => escolher(t.id)}
            aria-pressed={tema === t.id}
            className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
              tema === t.id
                ? "border-brand bg-brand text-navy"
                : "border-line bg-surface text-ink-muted hover:bg-surface-hover hover:text-ink"
            }`}
          >
            {t.rotulo}
          </button>
        ))}
        <span className="text-xs text-ink-muted sm:ml-auto">Atualizado às {hora(buscadoEm)}</span>
      </div>

      {destaques.length > 0 && (
        <div className="mb-3 grid gap-3 md:grid-cols-3">
          {destaques.map((n) => (
            <a
              key={n.link}
              href={n.link}
              target="_blank"
              rel="noopener noreferrer"
              data-mov="card"
              className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-surface hover:border-brand-forte/50"
            >
              {/* Capa de portal externo: domínio varia, então sem next/image. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={n.imagem!}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => tirarCapa(n.link)}
                // A capa pode ter falhado antes de o React assumir a página,
                // e aí o onError não dispara.
                ref={(img) => {
                  if (img?.complete && img.naturalWidth === 0) tirarCapa(n.link);
                }}
                className="aspect-video w-full bg-surface-hover object-cover"
              />
              <span className="flex flex-1 flex-col p-4">
                <span className="text-xs text-ink-muted">
                  <span className="font-medium text-brand-forte">{n.fonte}</span> · {quando(n)}
                </span>
                <span className="mt-1.5 line-clamp-3 font-semibold leading-snug text-ink group-hover:text-brand-forte">
                  {n.titulo}
                </span>
                {n.resumo && <span className="mt-1.5 line-clamp-2 text-sm text-ink-muted">{n.resumo}</span>}
              </span>
            </a>
          ))}
        </div>
      )}

      {filtradas.length === 0 && (
        <p className="rounded-2xl border border-line bg-surface px-5 py-10 text-center text-sm text-ink-muted">
          Nenhuma notícia deste tema nos últimos dias.
        </p>
      )}

      {porDia.map((g) => (
        <section key={g.dia} data-mov="card" className="mb-3 rounded-2xl border border-line bg-surface p-5">
          <h2 className="text-sm font-semibold text-ink first-letter:uppercase">{nomeDoDia(g.dia)}</h2>
          <ul className="mt-2 divide-y divide-line">
            {g.itens.map((n) => (
              <li key={n.link}>
                <a href={n.link} target="_blank" rel="noopener noreferrer" className="group block py-3">
                  <span className="block text-sm font-medium text-ink group-hover:text-brand-forte">{n.titulo}</span>
                  {n.resumo && <span className="mt-0.5 line-clamp-2 text-sm text-ink-muted">{n.resumo}</span>}
                  <span className="mt-1 block text-xs text-ink-muted">
                    <span className="font-medium text-brand-forte">{n.fonte}</span> · {hora(n.publicadaEm)}
                    {" · "}
                    {temas.filter((t) => n.temas.includes(t.id)).map((t) => t.rotulo).join(", ")}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {lista.length > limite && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => setLimite((l) => l + POR_VEZ)}
            className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-hover"
          >
            Mostrar mais
          </button>
        </div>
      )}
    </>
  );
}

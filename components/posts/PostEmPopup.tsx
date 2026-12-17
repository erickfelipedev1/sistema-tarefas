"use client";

import { useEffect, useRef } from "react";
import type { Post, Profile } from "@/lib/types";
import PostsManager from "../PostsManager";
import { XIcon } from "../ui/icons";

// Popup do post no Calendário de postagem: o mesmo post da aba Posts do
// cliente (preview, comentários, editar, enviar, excluir), sem sair da tela.
// Com "novoEm" no lugar de "postId", é o formulário de um post novo.
export default function PostEmPopup({
  postId,
  novoEm,
  aoCriar,
  projectId,
  clienteNome,
  instagramLigado,
  currentUserId,
  currentUserLabel,
  souLider,
  profiles,
  aoFechar,
}: {
  postId?: string;
  novoEm?: string; // AAAA-MM-DD
  aoCriar?: (post: Post) => void;
  projectId: string;
  clienteNome: string;
  instagramLigado: string | null;
  currentUserId: string;
  currentUserLabel: string;
  souLider: boolean;
  profiles: Profile[];
  aoFechar: () => void;
}) {
  // Post novo já preenchido (ou com arquivo subindo): pergunta antes de fechar.
  const temRascunho = useRef(false);
  function fechar() {
    if (temRascunho.current && !window.confirm("Descartar este post? O que você preencheu não foi salvo.")) return;
    aoFechar();
  }

  useEffect(() => {
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") fechar();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => {
      document.body.style.overflow = original;
      window.removeEventListener("keydown", aoTeclar);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-navy/50 p-2 sm:p-4" onClick={fechar} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={novoEm ? `Novo post de ${clienteNome}` : `Post de ${clienteNome}`}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-line bg-canvas shadow-dropdown"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3">
          <p className="min-w-0 truncate text-sm font-semibold text-ink">
            {novoEm ? "Novo post" : "Post"} · <span className="font-normal text-ink-muted">{clienteNome}</span>
          </p>
          <button
            type="button"
            onClick={fechar}
            aria-label="Fechar"
            className="rounded-md p-1.5 text-ink-muted hover:bg-surface-hover hover:text-ink"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-4">
          <PostsManager
            projectId={projectId}
            projectName={clienteNome}
            currentUserId={currentUserId}
            currentUserLabel={currentUserLabel}
            souLider={souLider}
            profiles={profiles}
            instagramLigado={instagramLigado}
            somentePost={postId}
            postInicial={postId}
            aoSumir={aoFechar}
            soNovo={!!novoEm}
            novoEm={novoEm}
            aoCriar={aoCriar}
            aoCancelar={fechar}
            aoMudarRascunho={(tem) => {
              temRascunho.current = !!novoEm && tem;
            }}
          />
        </div>
      </div>
    </div>
  );
}

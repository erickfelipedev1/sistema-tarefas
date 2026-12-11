"use client";

import { useState } from "react";
import Sidebar from "./Sidebar";
import BotaoAtualizar from "./BotaoAtualizar";
import Sininho from "./Sininho";
import BolinhaDeAjuda from "./BolinhaDeAjuda";
import VideoDeNovidades from "./VideoDeNovidades";
import { Logo } from "./ui/Logo";
import { MenuIcon, XIcon } from "./ui/icons";
import type { Project } from "@/lib/types";

// Envolve a Sidebar numa casca responsiva: no desktop ela fica fixa como
// sempre foi; em telas menores vira um menu/drawer que abre por cima do
// conteúdo, com uma barrinha superior pra abrir/fechar.
export default function AppShell({
  children,
  currentUserId,
  verTudo = false,
  veTalentos = false,
  veFinanceiro = false,
  userLabel,
  userName,
  userCargo,
  avatarUrl,
  initialProjects,
}: {
  children: React.ReactNode;
  currentUserId: string;
  verTudo?: boolean;
  // Mostra o Banco de Talentos no menu (profiles.ve_talentos, migration 0137).
  veTalentos?: boolean;
  // Mostra o Financeiro no menu (profiles.baixa_faturamento, migration 0145).
  veFinanceiro?: boolean;
  userLabel: string;
  userName: string | null;
  userCargo: string | null;
  avatarUrl: string | null;
  initialProjects: Project[];
}) {
  const [aberto, setAberto] = useState(false);

  const sidebarProps = {
    currentUserId,
    verTudo,
    veTalentos,
    veFinanceiro,
    userLabel,
    userName,
    userCargo,
    avatarUrl,
    initialProjects,
  };

  return (
    <div className="flex min-h-screen">
      <div className="nao-imprime fixed inset-x-0 top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface px-4 lg:hidden">
        <button
          onClick={() => setAberto(true)}
          aria-label="Abrir menu"
          className="rounded-lg p-2 text-ink-muted hover:bg-surface-hover"
        >
          <MenuIcon className="h-5 w-5" />
        </button>
        <Logo tamanho="sm" />
        <div className="ml-auto flex items-center gap-0.5">
          <Sininho currentUserId={currentUserId} className="text-ink-muted hover:bg-surface-hover hover:text-ink" />
          <BotaoAtualizar className="text-ink-muted hover:bg-surface-hover hover:text-ink" />
        </div>
      </div>

      {/* Menu lateral fixo na altura da tela: se a lista de clientes passar
          disso, quem rola é só o miolo do menu (e não a página inteira, que
          deixava telas de altura fixa, como Mensagens, cortadas). */}
      <div className="nao-imprime hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:self-start">
        <Sidebar {...sidebarProps} />
      </div>

      {aberto && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-navy/40"
            onClick={() => setAberto(false)}
          />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw]">
            <div className="relative h-full">
              <button
                onClick={() => setAberto(false)}
                aria-label="Fechar menu"
                className="absolute right-3 top-3 z-10 rounded-lg p-1.5 text-ink-muted hover:bg-white/10 hover:text-white"
              >
                <XIcon className="h-4 w-4" />
              </button>
              <Sidebar {...sidebarProps} onNavigate={() => setAberto(false)} />
            </div>
          </div>
        </div>
      )}

      <div className="conteudo-do-app min-h-screen min-w-0 flex-1 pt-14 lg:pt-0">{children}</div>
      <BolinhaDeAjuda />
      {/* Vídeo de novidades: abre sozinho uma vez por pessoa (lib/video-de-novidades.ts). */}
      <VideoDeNovidades euId={currentUserId} />
    </div>
  );
}

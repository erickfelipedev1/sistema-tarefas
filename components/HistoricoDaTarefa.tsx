"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { STATUS_OPTIONS } from "@/lib/task-options";

// Aba "Histórico" da tarefa (migration 0147): quando foi solicitada e cada
// mudança importante depois, com quem fez e a hora. Só leitura — quem grava é
// o gatilho do banco.

interface Evento {
  id: string;
  evento: "criada" | "status" | "responsaveis" | "prazo" | "titulo" | "iniciada" | "concluida";
  de: string | null;
  para: string | null;
  autor_label: string | null;
  created_at: string;
}

const rotuloDoStatus = (chave: string | null) => STATUS_OPTIONS.find((s) => s.key === chave)?.label ?? chave ?? "—";

function quando(iso: string) {
  const d = new Date(iso);
  const data = d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const hora = d.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  return `${data} às ${hora}`;
}

function descricao(e: Evento): string {
  switch (e.evento) {
    case "criada":
      return "Tarefa solicitada";
    case "status":
      return `Status: ${rotuloDoStatus(e.de)} → ${rotuloDoStatus(e.para)}`;
    case "responsaveis":
      return `Responsáveis: ${e.de ?? "ninguém"} → ${e.para ?? "ninguém"}`;
    case "prazo":
      return `Prazo: ${e.de ?? "sem prazo"} → ${e.para ?? "sem prazo"}`;
    case "titulo":
      return `Título: “${e.de ?? ""}” → “${e.para ?? ""}”`;
    case "iniciada":
      return "Execução iniciada (Em andamento)";
    case "concluida":
      return "Tarefa concluída";
  }
}

export default function HistoricoDaTarefa({ taskId }: { taskId: string }) {
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [falhou, setFalhou] = useState(false);

  useEffect(() => {
    let ativo = true;
    createClient()
      .from("task_history")
      .select("id, evento, de, para, autor_label, created_at")
      .eq("task_id", taskId)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (!ativo) return;
        if (error) setFalhou(true);
        else setEventos((data ?? []) as Evento[]);
        setCarregando(false);
      });
    return () => {
      ativo = false;
    };
  }, [taskId]);

  if (carregando) return <p className="text-sm text-ink-muted">Carregando...</p>;
  if (falhou) {
    return (
      <p className="text-sm text-danger">
        Não deu pra carregar o histórico. Confere se a migration 0147_historico_da_tarefa.sql já foi rodada no Supabase.
      </p>
    );
  }
  if (eventos.length === 0) return <p className="text-sm text-ink-muted">Sem registros ainda.</p>;

  return (
    <ol className="space-y-3">
      {eventos.map((e) => (
        <li key={e.id} className="flex gap-3">
          <span className="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-brand-forte" aria-hidden />
          <div className="min-w-0">
            <p className="break-words text-sm text-ink">{descricao(e)}</p>
            <p className="text-xs text-ink-muted">
              {quando(e.created_at)}
              {e.autor_label ? ` · ${e.autor_label}` : e.evento === "criada" ? "" : " · Sistema"}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

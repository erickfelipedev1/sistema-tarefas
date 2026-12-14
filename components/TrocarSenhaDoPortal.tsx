"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { CampoDeSenha } from "@/components/ui/CampoDeSenha";

const campoClasse =
  "w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15";

// "Trocar senha" na área do cliente e no acesso do financeiro: um botão no topo
// que abre o formulário. A ação (server action) vem de quem usa.
export default function TrocarSenha({
  acao,
}: {
  acao: (senhaAtual: string, senhaNova: string) => Promise<{ ok: true } | { erro: string }>;
}) {
  const [aberto, setAberto] = useState(false);
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [repetida, setRepetida] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState(false);
  const [salvando, setSalvando] = useState(false);

  // O aviso fica por cima da página: some sozinho depois de uns segundos.
  useEffect(() => {
    if (!feito) return;
    const t = setTimeout(() => setFeito(false), 6000);
    return () => clearTimeout(t);
  }, [feito]);

  function limpar() {
    setAtual("");
    setNova("");
    setRepetida("");
    setErro(null);
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    if (nova !== repetida) {
      setErro("A senha nova e a repetição não são iguais.");
      return;
    }
    setSalvando(true);
    const resultado = await acao(atual, nova).catch(() => ({ erro: "Não deu pra trocar a senha. Tente de novo." }));
    setSalvando(false);
    if ("erro" in resultado) {
      setErro(resultado.erro);
      return;
    }
    limpar();
    setAberto(false);
    setFeito(true);
  }

  return (
    <>
      <button
        type="button"
        aria-expanded={aberto}
        onClick={() => {
          limpar();
          setFeito(false);
          setAberto((a) => !a);
        }}
        className="rounded-lg px-3 py-1.5 text-xs font-medium text-ink-muted hover:bg-surface-hover hover:text-ink"
      >
        Trocar senha
      </button>

      {feito && (
        <p role="status" className="absolute right-0 top-full z-20 mt-2 w-80 max-w-[calc(100vw-2rem)] shadow-lg rounded-lg border border-brand-forte/25 bg-surface px-3 py-2 text-sm text-ink">
          Senha trocada. Na próxima vez, entre com a nova.
        </p>
      )}

      {aberto && (
        <form onSubmit={salvar} className="absolute right-0 top-full z-20 mt-2 w-80 max-w-[calc(100vw-2rem)] shadow-lg space-y-3 rounded-2xl border border-line bg-surface p-4 text-left">
          <div>
            <label htmlFor="senha-atual" className="mb-1.5 block text-xs font-medium text-ink-muted">
              Senha atual
            </label>
            <CampoDeSenha id="senha-atual" required autoComplete="current-password" value={atual} onChange={(e) => setAtual(e.target.value)} className={campoClasse} />
          </div>
          <div>
            <label htmlFor="senha-nova" className="mb-1.5 block text-xs font-medium text-ink-muted">
              Senha nova (mínimo de 8 caracteres)
            </label>
            <CampoDeSenha id="senha-nova" required minLength={8} autoComplete="new-password" value={nova} onChange={(e) => setNova(e.target.value)} className={campoClasse} />
          </div>
          <div>
            <label htmlFor="senha-repetida" className="mb-1.5 block text-xs font-medium text-ink-muted">
              Repita a senha nova
            </label>
            <CampoDeSenha id="senha-repetida" required minLength={8} autoComplete="new-password" value={repetida} onChange={(e) => setRepetida(e.target.value)} className={campoClasse} />
          </div>
          {erro && <p className="rounded-lg bg-danger-light px-3 py-2 text-sm text-danger">{erro}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setAberto(false)}>
              Cancelar
            </Button>
            <Button type="submit" size="sm" disabled={salvando}>
              {salvando ? "Salvando..." : "Salvar senha nova"}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}

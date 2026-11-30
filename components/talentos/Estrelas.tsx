"use client";

// Nota de 1 a 5. Clicar na nota que já está marcada tira a nota.
export default function Estrelas({
  nota,
  aoMudar,
  desabilitado = false,
}: {
  nota: number | null;
  aoMudar: (nota: number | null) => void;
  desabilitado?: boolean;
}) {
  return (
    <div role="group" aria-label={nota ? `Nota ${nota} de 5` : "Sem nota"} className="inline-flex">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={desabilitado}
          onClick={() => aoMudar(nota === n ? null : n)}
          aria-label={nota === n ? `Tirar a nota ${n}` : `Dar nota ${n}`}
          aria-pressed={nota === n}
          title={nota === n ? "Clique pra tirar a nota" : `Nota ${n}`}
          className={`px-0.5 text-xl leading-none transition-transform hover:scale-110 disabled:opacity-50 disabled:hover:scale-100 ${
            nota !== null && n <= nota ? "text-warning" : "text-ink-muted/40 hover:text-warning"
          }`}
        >
          ★
        </button>
      ))}
    </div>
  );
}

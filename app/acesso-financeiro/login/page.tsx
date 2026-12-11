import { redirect } from "next/navigation";
import { lerSessaoFinanceiro } from "@/lib/financeiro-auth";
import { Logo } from "@/components/ui/Logo";
import FinanceiroLoginForm from "./FinanceiroLoginForm";

export const dynamic = "force-dynamic";

export const metadata = { title: "Financeiro · d.hub" };

export default async function AcessoFinanceiroLoginPage() {
  if (await lerSessaoFinanceiro()) redirect("/acesso-financeiro");

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-8">
        <Logo tamanho="md" />
        <h1 className="mt-5 text-xl font-semibold text-ink">Financeiro</h1>
        <p className="mb-6 mt-1 text-sm text-ink-muted">Entre com o usuário e a senha que a equipe te enviou.</p>
        <FinanceiroLoginForm />
      </div>
    </main>
  );
}

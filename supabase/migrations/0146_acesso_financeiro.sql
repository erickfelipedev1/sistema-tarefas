-- Acesso separado do financeiro (pedido do Olacyr, 11/12): um login fora do
-- d.hub, só para ver as faturas e dar baixa. Como os acessos do cliente
-- (migration 0032), NÃO é conta do Supabase Auth: as tabelas do sistema liberam
-- leitura a qualquer conta logada, então uma conta normal alcançaria tarefas e
-- clientes pela API. Aqui a senha é conferida no servidor (hash scrypt) e tudo
-- é lido e gravado com a service_role, só pela tela do financeiro.
create table if not exists public.financeiro_logins (
  id uuid primary key default gen_random_uuid(),
  username text not null unique check (username ~ '^[a-z0-9._-]{3,40}$'),
  password_hash text not null,
  ativo boolean not null default true,
  falhas int not null default 0,
  bloqueado_ate timestamptz,
  created_by_label text,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

-- RLS ligada e sem policy nenhuma: só a service_role (servidor) lê e grava.
alter table public.financeiro_logins enable row level security;

-- Conta uma senha errada e, na 5ª seguida, trava o acesso por 15 minutos. Tudo
-- num UPDATE só: com requisições em paralelo, cada tentativa soma de verdade
-- (ler e gravar em dois passos deixaria o atacante furar o limite).
create or replace function public.financeiro_registrar_falha(p_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.financeiro_logins
     set falhas = case when falhas + 1 >= 5 then 0 else falhas + 1 end,
         bloqueado_ate = case when falhas + 1 >= 5 then now() + interval '15 minutes' else bloqueado_ate end
   where id = p_id;
$$;
revoke execute on function public.financeiro_registrar_falha(uuid) from public, anon, authenticated;
grant execute on function public.financeiro_registrar_falha(uuid) to service_role;

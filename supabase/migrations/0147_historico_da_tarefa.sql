-- Histórico da tarefa: quando foi solicitada (criada), por quem, e cada
-- mudança importante depois — status, responsáveis, prazo, título.
--
-- Quem grava é um gatilho em tasks (funciona pra qualquer caminho: quadro,
-- solicitação do cliente, MCP/IA), então não depende do código do site. A
-- tabela não tem policy de escrita: só o gatilho (security definer) insere.
-- Quem mexeu vem do login (auth.uid()); sem login (MCP, rotinas do servidor)
-- fica sem autor e a tela mostra "Sistema".
--
-- Tarefas que já existem ganham os marcos que o banco já sabia: criada,
-- iniciada (iniciada_em, 0132) e concluída (completed_at, 0033).

create table if not exists public.task_history (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  evento text not null check (evento in ('criada', 'status', 'responsaveis', 'prazo', 'titulo', 'iniciada', 'concluida')),
  de text,
  para text,
  autor_id uuid,
  autor_label text,
  created_at timestamptz not null default now()
);

create index if not exists task_history_task_idx on public.task_history (task_id, created_at);

alter table public.task_history enable row level security;

-- Lê quem enxerga a tarefa (a regra da própria tabela tasks decide).
drop policy if exists "ler_historico_da_tarefa" on public.task_history;
create policy "ler_historico_da_tarefa"
  on public.task_history for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_history.task_id));

-- Nomes de uma lista de pessoas, na ordem alfabética ("Ana, Bruno").
create or replace function public.fn_nomes_das_pessoas(ids uuid[])
returns text
language sql
stable
set search_path = public
as $$
  select nullif(string_agg(coalesce(p.name, 'Alguém'), ', ' order by p.name), '')
  from public.profiles p
  where p.id = any(coalesce(ids, '{}'::uuid[]));
$$;

create or replace function public.fn_task_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  quem uuid := auth.uid();
  rotulo text;
  prazo_antigo text;
  prazo_novo text;
begin
  if quem is not null then
    select p.name into rotulo from public.profiles p where p.id = quem;
  end if;

  if tg_op = 'INSERT' then
    insert into public.task_history (task_id, evento, para, autor_id, autor_label, created_at)
    values (new.id, 'criada', new.status::text, coalesce(quem, new.created_by), coalesce(rotulo, new.created_by_label), new.created_at);
    return new;
  end if;

  if new.status is distinct from old.status then
    insert into public.task_history (task_id, evento, de, para, autor_id, autor_label)
    values (new.id, 'status', old.status::text, new.status::text, quem, rotulo);
  end if;

  if new.assigned_to is distinct from old.assigned_to then
    insert into public.task_history (task_id, evento, de, para, autor_id, autor_label)
    values (new.id, 'responsaveis', public.fn_nomes_das_pessoas(old.assigned_to), public.fn_nomes_das_pessoas(new.assigned_to), quem, rotulo);
  end if;

  if new.start_date is distinct from old.start_date
     or new.due_date is distinct from old.due_date
     or new.due_time is distinct from old.due_time then
    prazo_antigo := concat_ws(' → ', to_char(old.start_date, 'DD/MM/YYYY'), concat_ws(' ', to_char(old.due_date, 'DD/MM/YYYY'), to_char(old.due_time, 'HH24:MI')));
    prazo_novo := concat_ws(' → ', to_char(new.start_date, 'DD/MM/YYYY'), concat_ws(' ', to_char(new.due_date, 'DD/MM/YYYY'), to_char(new.due_time, 'HH24:MI')));
    insert into public.task_history (task_id, evento, de, para, autor_id, autor_label)
    values (new.id, 'prazo', nullif(prazo_antigo, ''), nullif(prazo_novo, ''), quem, rotulo);
  end if;

  if new.title is distinct from old.title then
    insert into public.task_history (task_id, evento, de, para, autor_id, autor_label)
    values (new.id, 'titulo', old.title, new.title, quem, rotulo);
  end if;

  return new;
end;
$$;

drop trigger if exists trg_task_history_insert on public.tasks;
create trigger trg_task_history_insert
  after insert on public.tasks
  for each row
  execute function public.fn_task_history();

drop trigger if exists trg_task_history_update on public.tasks;
create trigger trg_task_history_update
  after update of status, assigned_to, start_date, due_date, due_time, title on public.tasks
  for each row
  execute function public.fn_task_history();

-- Tarefas que já existem: criada, iniciada e concluída.
insert into public.task_history (task_id, evento, para, autor_id, autor_label, created_at)
select t.id, 'criada', null, t.created_by, t.created_by_label, t.created_at
from public.tasks t
where not exists (select 1 from public.task_history h where h.task_id = t.id and h.evento = 'criada');

insert into public.task_history (task_id, evento, created_at)
select t.id, 'iniciada', t.iniciada_em
from public.tasks t
where t.iniciada_em is not null
  and not exists (select 1 from public.task_history h where h.task_id = t.id and h.evento = 'iniciada');

insert into public.task_history (task_id, evento, created_at)
select t.id, 'concluida', t.completed_at
from public.tasks t
where t.completed_at is not null
  and not exists (select 1 from public.task_history h where h.task_id = t.id and h.evento = 'concluida');

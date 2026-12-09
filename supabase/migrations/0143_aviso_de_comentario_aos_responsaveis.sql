-- Aviso de comentário novo aos responsáveis (pedido da Emilly, 08/12): quem é
-- responsável por uma tarefa recebe aviso no sininho de qualquer comentário
-- novo nela, sem precisar ser marcado com @ (tipo "comment"). Quem escreveu
-- não recebe o próprio aviso, e quem já é avisado por outro motivo neste mesmo
-- comentário (menção ou resposta ao seu comentário) não recebe um segundo.
-- Só pessoas ativas. Restaurar tarefa da lixeira continua não avisando
-- ninguém (a função de restauração apaga os avisos da tarefa).

alter table public.user_notifications drop constraint if exists user_notifications_type_check;
alter table public.user_notifications
  add constraint user_notifications_type_check
  check (type = any (array['mention', 'subtask', 'assigned', 'pedido', 'estrategia', 'reply', 'solicitacao', 'ressarcimento', 'wiki', 'comment']));

create or replace function public.fn_notifica_comentario_aos_responsaveis()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  quem uuid;
  tarefa record;
  dono_do_original uuid;
  autor text;
begin
  select t.title, coalesce(t.assigned_to, '{}'::uuid[]) as responsaveis
    into tarefa
  from public.tasks t where t.id = new.task_id;
  if not found or cardinality(tarefa.responsaveis) = 0 then
    return new;
  end if;

  -- Quem comentou é quem está logado; no assistente (servidor), o autor gravado.
  quem := coalesce(auth.uid(), new.created_by);

  if new.reply_to is not null then
    select c.created_by into dono_do_original from public.task_comments c where c.id = new.reply_to;
  end if;

  select coalesce(nullif(btrim(p.name), ''), nullif(btrim(p.username), ''))
    into autor
  from public.profiles p where p.id = quem;
  autor := coalesce(autor, nullif(btrim(new.created_by_label), ''), 'Alguém');

  insert into public.user_notifications (profile_id, type, title, body, url, actor_id, task_id, comment_id)
  select r,
         'comment',
         left(autor || ' comentou numa tarefa sua', 200),
         left('Em "' || tarefa.title || '": ' || new.content, 500),
         '/board?tarefa=' || new.task_id::text,
         quem,
         new.task_id,
         new.id
    from unnest(tarefa.responsaveis) as r
   where r is distinct from quem
     and r is distinct from dono_do_original
     and not (r = any (coalesce(new.mentions, '{}'::uuid[])))
     and exists (select 1 from public.profiles p where p.id = r and p.ativo is not false)
  group by r;
  return new;
end;
$$;

drop trigger if exists trg_notifica_comentario_aos_responsaveis on public.task_comments;
create trigger trg_notifica_comentario_aos_responsaveis
  after insert on public.task_comments
  for each row
  execute function public.fn_notifica_comentario_aos_responsaveis();

revoke execute on function public.fn_notifica_comentario_aos_responsaveis() from public, anon, authenticated;

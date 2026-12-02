-- Comentário da tarefa: só quem escreveu muda o texto (pedido da Emilly).
-- Antes a trava era só na tela; qualquer pessoa logada alterava pela API.
-- Excluir continua como estava. O servidor (sem auth.uid) não é afetado.
-- Pode rodar de novo sem problema.
create or replace function public.fn_comentario_so_o_autor_edita()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if (new.content is distinct from old.content
      or new.mentions is distinct from old.mentions
      or new.edited_at is distinct from old.edited_at
      or new.created_by_label is distinct from old.created_by_label
      or new.task_id is distinct from old.task_id
      or new.created_at is distinct from old.created_at)
     and old.created_by is distinct from auth.uid() then
    raise exception 'Só quem escreveu o comentário pode editar.' using errcode = '42501';
  end if;
  -- A autoria não troca de dono (só fica vazia quando a conta é apagada).
  if new.created_by is distinct from old.created_by and new.created_by is not null then
    raise exception 'A autoria do comentário não pode mudar.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.fn_comentario_so_o_autor_edita() from public, anon;

drop trigger if exists trg_comentario_so_o_autor_edita on public.task_comments;
create trigger trg_comentario_so_o_autor_edita
  before update on public.task_comments
  for each row
  execute function public.fn_comentario_so_o_autor_edita();

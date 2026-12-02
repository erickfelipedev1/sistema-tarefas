-- Arquivar cliente (pedido da Emilly): sai da lista e do menu sem apagar
-- nada. Só a liderança (ve_tudo) arquiva e desarquiva. Pode rodar de novo.
alter table public.projects
  add column if not exists arquivado_em timestamptz,
  add column if not exists arquivado_por uuid references public.profiles(id) on delete set null;

create or replace function public.fn_so_lideranca_arquiva_cliente()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Servidor (sem auth.uid) não é afetado.
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.arquivado_em := null;
    new.arquivado_por := null;
    return new;
  end if;
  if new.arquivado_em is distinct from old.arquivado_em then
    if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.ve_tudo) then
      raise exception 'Só a liderança arquiva clientes.' using errcode = '42501';
    end if;
    -- Hora e autor quem põe é o banco.
    if new.arquivado_em is null then
      new.arquivado_por := null;
    else
      new.arquivado_em := now();
      new.arquivado_por := auth.uid();
    end if;
  elsif new.arquivado_por is distinct from old.arquivado_por and new.arquivado_por is not null then
    new.arquivado_por := old.arquivado_por;
  end if;
  return new;
end;
$$;

revoke all on function public.fn_so_lideranca_arquiva_cliente() from public, anon;

drop trigger if exists trg_so_lideranca_arquiva_cliente on public.projects;
create trigger trg_so_lideranca_arquiva_cliente
  before insert or update on public.projects
  for each row
  execute function public.fn_so_lideranca_arquiva_cliente();

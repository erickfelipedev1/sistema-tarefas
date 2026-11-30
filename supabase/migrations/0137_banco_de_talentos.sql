-- Banco de Talentos (pedido da liderança, 30/11): cadastro de candidatos com
-- currículo anexado, etapa do processo e uma avaliação breve (nota de 1 a 5 e
-- comentário).
--
-- Currículo é dado pessoal (LGPD), então o acesso é fechado:
-- * Só quem tem profiles.ve_talentos (marca nova; hoje só a Emilly) lê, cria,
--   edita e apaga, na tabela e nos arquivos. A marca só muda pelo
--   administrador (protege_flags_de_acesso). ve_tudo não dá acesso.
-- * Os currículos ficam no bucket privado "curriculos", na pasta do candidato
--   (<candidato>/<arquivo>): até 5 por pessoa, PDF, Word ou imagem, 10 MB.
-- * Nada disso entra no tempo real, no agente de IA nem no portal do cliente.

-- ---------------------------------------------------------------- quem vê

alter table public.profiles add column if not exists ve_talentos boolean not null default false;

create or replace function public.ve_banco_de_talentos()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.ve_talentos is true and coalesce(p.ativo, true)
  );
$$;

revoke execute on function public.ve_banco_de_talentos() from public, anon;
grant execute on function public.ve_banco_de_talentos() to authenticated, service_role;

-- A marca nova entra na trava das permissões especiais (o resto é igual).
create or replace function public.protege_flags_de_acesso()
returns trigger
language plpgsql
set search_path = public
as $function$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.ve_tudo is true or new.ve_faturamento is true or new.faz_otimizacoes is true
       or new.gerencia_status_postagem is true or new.aprova_pedidos_dhub is true or new.executa_pedidos_dhub is true
       or new.cuida_ressarcimentos is true or new.ve_talentos is true then
      raise exception 'Só o administrador define as permissões especiais.';
    end if;
  elsif new.ve_tudo is distinct from old.ve_tudo
     or new.ve_faturamento is distinct from old.ve_faturamento
     or new.faz_otimizacoes is distinct from old.faz_otimizacoes
     or new.gerencia_status_postagem is distinct from old.gerencia_status_postagem
     or new.aprova_pedidos_dhub is distinct from old.aprova_pedidos_dhub
     or new.executa_pedidos_dhub is distinct from old.executa_pedidos_dhub
     or new.cuida_ressarcimentos is distinct from old.cuida_ressarcimentos
     or new.ve_talentos is distinct from old.ve_talentos
     or new.ativo is distinct from old.ativo then
    raise exception 'Só o administrador muda as permissões especiais ou quem está ativo.';
  end if;
  return new;
end;
$function$;

-- Hoje quem vê é a Emilly.
update public.profiles set ve_talentos = true where username = 'emilly.santos';

-- ---------------------------------------------------------------- tabela

create table if not exists public.talentos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 2 and 120),
  vaga text not null default '' check (length(vaga) <= 120),
  email text not null default '' check (length(email) <= 160),
  telefone text not null default '' check (length(telefone) <= 40),
  -- LinkedIn ou portfólio. Só endereço http(s), pra não virar link malicioso.
  link text not null default '' check (link = '' or (length(link) <= 500 and link ~* '^https?://')),
  etapa text not null default 'novo'
    check (etapa in ('novo', 'em_analise', 'entrevista', 'aprovado', 'contratado', 'nao_selecionado')),
  nota smallint check (nota between 1 and 5),
  avaliacao text not null default '' check (length(avaliacao) <= 2000),
  avaliado_por uuid references public.profiles(id) on delete set null,
  avaliado_em timestamptz,
  curriculos jsonb not null default '[]'::jsonb
    check (jsonb_typeof(curriculos) = 'array' and jsonb_array_length(curriculos) <= 5),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists talentos_etapa_idx on public.talentos (etapa, created_at desc);

alter table public.talentos enable row level security;

drop policy if exists talentos_ler on public.talentos;
create policy talentos_ler on public.talentos for select to authenticated
  using (public.ve_banco_de_talentos());

drop policy if exists talentos_criar on public.talentos;
create policy talentos_criar on public.talentos for insert to authenticated
  with check (public.ve_banco_de_talentos());

drop policy if exists talentos_atualizar on public.talentos;
create policy talentos_atualizar on public.talentos for update to authenticated
  using (public.ve_banco_de_talentos())
  with check (public.ve_banco_de_talentos());

drop policy if exists talentos_apagar on public.talentos;
create policy talentos_apagar on public.talentos for delete to authenticated
  using (public.ve_banco_de_talentos());

-- O anon não precisa de nada aqui (o RLS já barra; isto deixa explícito).
revoke all on public.talentos from anon;

-- ---------------------------------------------------------------- regras ao gravar

create or replace function public.fn_talento_antes_de_gravar()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  eu uuid := auth.uid();
  item jsonb;
  caminho text;
begin
  new.nome := btrim(new.nome);
  new.updated_at := now();

  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  elsif eu is not null then
    new.created_by := eu;
    new.created_at := now();
  end if;

  -- Quem avaliou e quando: sempre pelo banco.
  if eu is not null then
    if new.nota is null and btrim(new.avaliacao) = '' then
      new.avaliado_por := null;
      new.avaliado_em := null;
    elsif tg_op = 'INSERT'
       or new.nota is distinct from old.nota
       or new.avaliacao is distinct from old.avaliacao then
      new.avaliado_por := eu;
      new.avaliado_em := now();
    else
      new.avaliado_por := old.avaliado_por;
      new.avaliado_em := old.avaliado_em;
    end if;
  end if;

  -- Currículos: só arquivos da pasta deste candidato.
  for item in select * from jsonb_array_elements(new.curriculos) loop
    caminho := item->>'path';
    if jsonb_typeof(item) <> 'object' or caminho is null or caminho like '%..%'
       or caminho not like new.id::text || '/%' then
      raise exception 'Currículo inválido.';
    end if;
  end loop;

  return new;
end;
$$;

revoke execute on function public.fn_talento_antes_de_gravar() from public, anon, authenticated;

drop trigger if exists trg_talento_antes_de_gravar on public.talentos;
create trigger trg_talento_antes_de_gravar
  before insert or update on public.talentos
  for each row execute function public.fn_talento_antes_de_gravar();

-- ---------------------------------------------------------------- currículos

insert into storage.buckets (id, name, public, allowed_mime_types, file_size_limit)
values (
  'curriculos', 'curriculos', false,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg', 'image/png', 'image/webp'
  ],
  10485760
)
on conflict (id) do update
  set public = false, allowed_mime_types = excluded.allowed_mime_types, file_size_limit = excluded.file_size_limit;

drop policy if exists "curriculos_storage_ler" on storage.objects;
create policy "curriculos_storage_ler" on storage.objects for select to authenticated
  using (bucket_id = 'curriculos' and public.ve_banco_de_talentos());

drop policy if exists "curriculos_storage_enviar" on storage.objects;
create policy "curriculos_storage_enviar" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'curriculos'
    and public.ve_banco_de_talentos()
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  );

drop policy if exists "curriculos_storage_apagar" on storage.objects;
create policy "curriculos_storage_apagar" on storage.objects for delete to authenticated
  using (bucket_id = 'curriculos' and public.ve_banco_de_talentos());

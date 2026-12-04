-- Arquivos nas atas (pedido da Emilly): PDF, imagens e documentos junto da
-- reunião. Mesmo acesso das atas (toda a equipe logada). Pode rodar de novo.
create table if not exists public.ata_arquivos (
  id uuid primary key default gen_random_uuid(),
  ata_id uuid not null references public.atas(id) on delete cascade,
  file_name text not null check (char_length(file_name) between 1 and 255),
  file_path text not null unique,
  file_size bigint,
  uploaded_by_label text,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  -- O arquivo fica na pasta da própria ata no bucket.
  constraint ata_arquivos_na_pasta_da_ata check (file_path like ata_id::text || '/%')
);

create index if not exists ata_arquivos_ata_idx on public.ata_arquivos (ata_id, created_at);

alter table public.ata_arquivos enable row level security;

drop policy if exists authenticated_all_ata_arquivos on public.ata_arquivos;
create policy authenticated_all_ata_arquivos on public.ata_arquivos
  for all to authenticated using (true) with check (true);

revoke all on public.ata_arquivos from anon;
revoke all on public.ata_arquivos from authenticated;
grant select, insert, delete on public.ata_arquivos to authenticated;
grant all on public.ata_arquivos to service_role;

-- Bucket privado: PDF, imagem, documento de escritório e texto, até 45 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ata-arquivos', 'ata-arquivos', false, 47185920,
  array[
    'application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/heic', 'image/heif',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain', 'text/csv'
  ]
)
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists authenticated_all_ata_arquivos_storage on storage.objects;
create policy authenticated_all_ata_arquivos_storage on storage.objects
  for all to authenticated using (bucket_id = 'ata-arquivos') with check (bucket_id = 'ata-arquivos');

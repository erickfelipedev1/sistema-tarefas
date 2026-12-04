-- Anexos da tarefa em duas pastas (pedido da Mariana): referência e entrega.
-- O que já existe fica em referência. Pode rodar de novo.
alter table public.task_attachments
  add column if not exists pasta text not null default 'referencia';

alter table public.task_attachments drop constraint if exists task_attachments_pasta_check;
alter table public.task_attachments
  add constraint task_attachments_pasta_check check (pasta in ('referencia', 'entrega'));

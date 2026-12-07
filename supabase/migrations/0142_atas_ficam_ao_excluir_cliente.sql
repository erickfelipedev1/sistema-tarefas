-- Excluir um cliente apagava as atas dele (e a gravação e os arquivos ficavam
-- sem dono). Agora a ata fica e vira reunião interna. Pode rodar de novo.
alter table public.atas drop constraint if exists atas_project_id_fkey;
alter table public.atas
  add constraint atas_project_id_fkey foreign key (project_id) references public.projects(id) on delete set null;

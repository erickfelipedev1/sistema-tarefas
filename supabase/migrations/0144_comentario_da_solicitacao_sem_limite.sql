-- Comentário da solicitação do cliente sem limite de tamanho (pedido do Erick,
-- 09/12): antes o banco recusava mais de 2000 letras (migration 0115). Fica só a
-- regra de não gravar comentário vazio. A descrição da solicitação
-- (task_requests.description) nunca teve limite no banco; o limite de 2000 era só
-- da tela e da função do servidor.

alter table public.task_request_comments drop constraint if exists task_request_comments_content_check;
alter table public.task_request_comments
  add constraint task_request_comments_content_check check (char_length(content) >= 1);

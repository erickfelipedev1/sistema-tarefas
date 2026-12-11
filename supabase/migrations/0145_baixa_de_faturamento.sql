-- Permissão "baixa_faturamento" (pedido do Olacyr, 11/12): o financeiro dele vê as
-- faturas de todos os clientes e dá baixa no pagamento, sem acesso ao resto do
-- faturamento (não edita valores, não apaga, não vê pacotes nem relatório).
--
-- A tela /financeiro e a ação de dar baixa rodam no servidor (service_role) e
-- conferem esta permissão; as tabelas de fatura continuam com a RLS de sempre
-- (pode_ver_faturamento), então esta pessoa não lê nem grava nada por fora.
-- Quem liga e desliga é o administrador, pelo SQL:
--   update public.profiles set baixa_faturamento = true where username = 'fulana';

alter table public.profiles
  add column if not exists baixa_faturamento boolean not null default false;

-- A trava de permissões especiais passa a incluir a nova (mesma função da 0137,
-- mais uma linha): ninguém liga a própria permissão pela API.
create or replace function public.protege_flags_de_acesso()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.ve_tudo is true or new.ve_faturamento is true or new.faz_otimizacoes is true
       or new.gerencia_status_postagem is true or new.aprova_pedidos_dhub is true or new.executa_pedidos_dhub is true
       or new.cuida_ressarcimentos is true or new.ve_talentos is true or new.baixa_faturamento is true then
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
     or new.baixa_faturamento is distinct from old.baixa_faturamento
     or new.ativo is distinct from old.ativo then
    raise exception 'Só o administrador muda as permissões especiais ou quem está ativo.';
  end if;
  return new;
end;
$function$;

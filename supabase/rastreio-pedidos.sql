-- Vivarth — Número único de pedido e rastreio (garantia).
-- RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth), com o login do
-- dono. Idempotente: pode rodar mais de uma vez, não apaga nada.
--
-- O que garante que nenhum número de pedido se repete:
--   1. A sequência vivarth_order_seq gera VIV-1001, VIV-1002, ...
--      (create_order usa nextval; sequência nunca volta atrás).
--   2. A trava UNIQUE em orders.order_no impede dois pedidos com o
--      mesmo número, mesmo se algo tentar inserir repetido.
--   3. Este arquivo realinha a sequência acima do maior número já
--      usado, para nunca tentar reutilizar um número antigo.
--   4. Recria a RPC track_order (consulta pública só com número,
--      total, status e envio — sem dados pessoais).

create sequence if not exists public.vivarth_order_seq start with 1001;

-- Trava de unicidade (se já existir como constraint, o índice abaixo
-- é redundante mas inofensivo; se houver número repetido no banco, a
-- criação falha e mostra o problema em vez de esconder).
create unique index if not exists orders_order_no_unique_idx
  on public.orders (order_no);

-- Sequência sempre acima do maior VIV-<número> já existente.
select setval(
  'public.vivarth_order_seq',
  greatest(
    1000,
    coalesce((
      select max((substring(order_no from '^VIV-([0-9]+)$'))::bigint)
        from public.orders
       where order_no ~ '^VIV-[0-9]+$'
    ), 1000)
  )
);

-- Colunas de envio usadas pelo Painel do Dono e pelo rastreio.
alter table public.orders
  add column if not exists fulfillment_status text,
  add column if not exists tracking_code text;

-- Consulta de rastreio: só dados do pedido, sem nome/endereço/contato.
create or replace function public.track_order(p_order_no text)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $func$
declare
  v_code text := upper(regexp_replace(coalesce(p_order_no, ''), '\s+', '', 'g'));
  v jsonb;
begin
  -- Aceita 1001, VIV1001 ou VIV-1001.
  if v_code ~ '^[0-9]+$' then
    v_code := 'VIV-' || v_code;
  elsif v_code ~ '^VIV[0-9]+$' then
    v_code := 'VIV-' || substring(v_code from 4);
  end if;
  if length(v_code) < 4 then
    return null;
  end if;
  select jsonb_build_object(
           'order_no', o.order_no,
           'total', o.total,
           'status', o.status,
           'payment', o.payment,
           'created_at', o.created_at,
           'fulfillment_status', to_jsonb(o) ->> 'fulfillment_status',
           'tracking_code', to_jsonb(o) ->> 'tracking_code')
    into v
    from public.orders o
   where upper(o.order_no) = v_code
   limit 1;
  return v;
end;
$func$;
revoke all on function public.track_order(text) from public;
grant execute on function public.track_order(text) to anon, authenticated;

-- Conferência rápida (deve voltar 0 linhas repetidas):
-- select order_no, count(*) from public.orders
--  group by order_no having count(*) > 1;

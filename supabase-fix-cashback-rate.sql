-- Vivarth — CORREÇÃO da taxa de cashback por link (Maicon, 2026-12-10)
-- RODAR NO PAINEL SUPABASE (SQL Editor). Idempotente; pode rodar sozinho.
--
-- PROBLEMA: office_summary calculava o cashback com public.kit_discount
-- (desconto do kit: 20%/30%/50%), mas a regra publicada no site e no
-- código da página é outra: cashback por link de 1% (Básico), 5%
-- (Intermediário) e 10% (Premium), só sobre compras avulsas pelo link,
-- nunca sobre o kit, com carência de 30 dias e saldo em produtos.
-- Prova: pedido de teste VIV-1003 (R$ 119,99, link de VIV721718 Premium)
-- gerou cashback de R$ 60,00 (50%); o certo, por decisão do dono em 2026-12-10, é R$ 12,00 (10% no Premium).
--
-- CORREÇÃO: cria public.cashback_rate(kit) = 0.01/0.05/0.10 e usa ela
-- no cálculo do cashback (amount) e no campo 'rate'. Revenda e margem
-- de revenda continuam usando kit_discount — isso está certo e NÃO muda.
-- NÃO muda: indicação de cliente (+5 p.p.) e recompra dobrada — regras
-- ainda "a confirmar", fora desta correção.
-- Base: supabase-office-orders-items.sql (já inclui 'items' nos pedidos).
--
create or replace function public.cashback_rate(kit text)
returns numeric language sql immutable as $$
  select case kit when 'Básico' then 0.01
                  when 'Intermediário' then 0.05
                  when 'Premium' then 0.10
                  else 0 end;
$$;

create or replace function public.office_summary()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_me public.consultants;
  v_result jsonb;
begin
  select * into v_me from public.consultants where auth_user_id = auth.uid();
  if v_me.id is null then
    raise exception 'Cadastro não encontrado. Faça login com o e-mail do cadastro.'
      using errcode = '28000';
  end if;
  if v_me.code is null then
    return jsonb_build_object('profile', to_jsonb(v_me), 'active', false);
  end if;

  with recursive network as (
    select c.id, c.code, c.nome, c.email, c.celular, c.sponsor_code, c.kit,
           c.payment_status, c.payment_confirmed_at, c.created_at, 1 as level
      from public.consultants c
     where c.sponsor_id = v_me.id and c.code is not null
    union all
    select c.id, c.code, c.nome, c.email, c.celular, c.sponsor_code, c.kit,
           c.payment_status, c.payment_confirmed_at, c.created_at, n.level + 1
      from public.consultants c
      join network n on c.sponsor_id = n.id
     where c.code is not null
  ),
  -- Vendas avulsas de cada pedido (itens fora da cat. Kits): base do
  -- unilevel e do cashback. O kit nunca gera comissão nem cashback.
  order_avulsas as (
    select o.id, coalesce(sum((i ->> 'qty')::integer * (i ->> 'price')::numeric), 0) as avulsas
      from public.orders o, jsonb_array_elements(o.items) i
     where (i ->> 'id') not in ('kitb', 'kiti', 'kitp')
     group by o.id
  ),
  member_sales as (
    select n.id, n.code, n.nome, n.email, n.celular, n.sponsor_code, n.kit, n.level, n.created_at,
           n.payment_status, n.payment_confirmed_at,
           count(o.id) as orders_count,
           coalesce(sum(o.total), 0)
             + case when n.payment_status = 'confirmado'
                    then public.kit_price(n.kit) else 0 end as sales,
           coalesce(sum(o.total), 0) as orders_total,
           coalesce(sum(oa.avulsas), 0) as orders_avulsas,
           -- PP deste mês: compras do mês + PV do kit se confirmado no mês.
           coalesce(sum(case when date_trunc('month', o.created_at) = date_trunc('month', now())
                             then o.pv_total else 0 end), 0)
             + case when n.payment_status = 'confirmado'
                     and date_trunc('month', n.payment_confirmed_at) = date_trunc('month', now())
                    then public.kit_pv(n.kit) else 0 end as month_pv,
           coalesce(sum(o.pv_total), 0)
             + case when n.payment_status = 'confirmado'
                    then public.kit_pv(n.kit) else 0 end as pv,
           case when n.payment_status = 'confirmado'
                then public.kit_price(n.kit) else 0 end as kit_value,
           case when n.payment_status = 'confirmado'
                then public.kit_pv(n.kit) else 0 end as kit_pv
      from network n
      left join public.orders o on o.consultant_code = n.code
      left join order_avulsas oa on oa.id = o.id
     group by n.id, n.code, n.nome, n.email, n.celular, n.sponsor_code, n.kit, n.level,
              n.created_at, n.payment_status, n.payment_confirmed_at
  ),
  my_orders as (
    select * from public.orders where consultant_code = v_me.code
  ),
  -- Vendas pelo link: pedidos com consultant_code = eu mas comprador
  -- diferente de mim (buyer_consultant_id). Compra própria tem
  -- buyer_consultant_id = eu e NÃO gera cashback nem revenda.
  link_orders as (
    select o.order_no, o.created_at, coalesce(oa.avulsas, 0) as sales
      from my_orders o
      left join order_avulsas oa on oa.id = o.id
     where o.buyer_consultant_id is distinct from v_me.id
  ),
  cashback_rows as (
    select l.order_no, l.created_at, l.sales,
           round(l.sales * public.cashback_rate(v_me.kit), 2) as amount,
           (l.created_at <= now() - interval '30 days') as available
      from link_orders l
     where l.sales > 0
  ),
  totals as (
    select
      (select coalesce(sum(pv_total), 0) from my_orders)
        + case when v_me.payment_status = 'confirmado'
               then public.kit_pv(v_me.kit) else 0 end as pp,
      (select coalesce(sum(pv), 0) from member_sales) as pg,
      (select coalesce(sum(total), 0) from my_orders where buyer_consultant_id = v_me.id)
        + case when v_me.payment_status = 'confirmado'
               then public.kit_price(v_me.kit) else 0 end as my_sales,
      (select coalesce(sum(sales), 0) from link_orders) as link_sales,
      (select coalesce(sum(sales), 0) from member_sales) as group_sales,
      round((select coalesce(sum(total), 0) from my_orders where buyer_consultant_id = v_me.id) * public.kit_discount(v_me.kit), 2) as resale,
      round((select coalesce(sum(public.kit_bonus(kit)), 0) from member_sales
              where level = 1 and kit_value > 0), 2) as indication,
      round((select coalesce(sum(orders_avulsas), 0) from member_sales
              where level = 1) * 0.05, 2) as unilevel1,
      round((select coalesce(sum(orders_avulsas), 0) from member_sales
              where level = 2) * 0.03, 2) as unilevel2,
      round((select coalesce(sum(orders_avulsas), 0) from member_sales
              where level = 3) * 0.02, 2) as unilevel3
  ),
  ledger as (
    select o.created_at, 'revenda' as kind, 0 as level, o.pv_total as pv,
           round(o.total * public.kit_discount(v_me.kit), 2) as amount,
           'Venda pelo seu link (' || o.order_no || ')' as description
      from my_orders o
     where o.buyer_consultant_id = v_me.id
    union all
    select coalesce(m.payment_confirmed_at, m.created_at), 'kit', m.level,
           m.kit_pv,
           round(case m.level when 1 then public.kit_bonus(m.kit)
                                  else 0 end, 2),
           'Kit de ' || m.nome || ' (' || coalesce(m.kit, '') || ') — bônus de indicação'
      from member_sales m
     where m.kit_value > 0
    union all
    select o.created_at, 'unilevel', m.level, o.pv_total,
           round(coalesce(oa.avulsas, 0) * (case m.level when 1 then 0.05
                                         when 2 then 0.03
                                         when 3 then 0.02
                                         else 0 end), 2),
           'Compra da rede — ' || m.nome
      from public.orders o
      join member_sales m on m.code = o.consultant_code
      left join order_avulsas oa on oa.id = o.id
  )
  select jsonb_build_object(
    'profile', to_jsonb(v_me),
    'active', true,
    'pp', t.pp,
    'pg', t.pg,
    'my_sales', t.my_sales,
    'link_sales', t.link_sales,
    'group_sales', t.group_sales,
    'cashback', jsonb_build_object(
      'rate', public.cashback_rate(v_me.kit),
      'total', coalesce((select sum(amount) from cashback_rows), 0),
      'available', coalesce((select sum(amount) from cashback_rows where available), 0),
      'pending', coalesce((select sum(amount) from cashback_rows where not available), 0),
      'entries', coalesce((select jsonb_agg(jsonb_build_object(
          'order_no', order_no, 'date', created_at,
          'sales', sales, 'amount', amount, 'available', available,
          'days_left', case when available then 0
                            else greatest(0, ceil(extract(epoch from (created_at + interval '30 days' - now())) / 86400)) end,
          'available_date', (created_at + interval '30 days')::date)
        order by created_at desc) from cashback_rows), '[]'::jsonb)
    ),
    'earnings', jsonb_build_object(
      'resale', t.resale,
      'indication', t.indication,
      'unilevel1', t.unilevel1,
      'unilevel2', t.unilevel2,
      'unilevel3', t.unilevel3
    ),
    'balance_total', t.resale + t.indication + t.unilevel1
                     + t.unilevel2 + t.unilevel3,
    'balance_available', case when v_me.docs_status = 'aprovado'
                              then t.resale + t.indication + t.unilevel1
                                   + t.unilevel2 + t.unilevel3
                              else 0 end,
    'balance_blocked', case when v_me.docs_status = 'aprovado' then 0
                            else t.resale + t.indication + t.unilevel1
                                 + t.unilevel2 + t.unilevel3 end,
    'network_count', (select count(*) from member_sales),
    'level_counts', coalesce((
      select jsonb_agg(jsonb_build_object('level', lc.level, 'count', lc.cnt)
                       order by lc.level)
        from (select level, count(*) as cnt
                from member_sales group by level) lc
    ), '[]'::jsonb),
    'network', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nome', m.nome, 'code', m.code, 'email', m.email, 'celular', m.celular,
               'sponsor_code', m.sponsor_code, 'level', m.level,
               'kit', m.kit, 'orders_count', m.orders_count,
               'sales', m.sales, 'pv', m.pv, 'month_pv', m.month_pv,
               'orders_total', m.orders_total, 'orders_avulsas', m.orders_avulsas,
               'kit_value', m.kit_value, 'payment_status', m.payment_status,
               'payment_confirmed_at', m.payment_confirmed_at, 'created_at', m.created_at)
             order by m.level, m.created_at)
        from member_sales m
    ), '[]'::jsonb),
    'ledger', coalesce((
      select jsonb_agg(jsonb_build_object(
               'created_at', l.created_at, 'kind', l.kind,
               'level', l.level, 'pv', l.pv, 'amount', l.amount,
               'description', l.description)
             order by l.created_at desc)
        from (select * from ledger order by created_at desc limit 100) l
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_no', o.order_no, 'total', o.total,
               'payment', o.payment, 'pv_total', o.pv_total,
               'items', o.items,
               'created_at', o.created_at)
             order by o.created_at desc)
        from my_orders o
    ), '[]'::jsonb)
  ) into v_result
  from totals t;

  return v_result;
end;
$$;

notify pgrst, 'reload schema';

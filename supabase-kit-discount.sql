-- Vivarth — desconto por kit (30/40/50%) — RODAR NO PAINEL SUPABASE (SQL Editor)
-- depois de rodar o supabase.sql principal. Idempotente.
-- Atualiza o preço do kit (público menos desconto do kit) e faz o
-- resumo do Escritório calcular a revenda com o desconto do kit do
-- consultor (antes era 50% fixo). Consultor antigo sem kit mantém 50%.

create or replace function public.kit_discount(p_kit text)
returns numeric language sql immutable as $$
  select case p_kit when 'Básico' then 0.30
                    when 'Intermediário' then 0.40
                    when 'Premium' then 0.50 else 0.50 end;
$$;

create or replace function public.kit_price(p_kit text)
returns numeric language sql immutable as $$
  select case p_kit when 'Básico' then 209.98
                    when 'Intermediário' then 359.96
                    when 'Premium' then 599.94 else 0 end;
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
    select c.id, c.code, c.nome, c.sponsor_code, c.kit,
           c.payment_status, c.payment_confirmed_at, c.created_at, 1 as level
      from public.consultants c
     where c.sponsor_id = v_me.id and c.code is not null
    union all
    select c.id, c.code, c.nome, c.sponsor_code, c.kit,
           c.payment_status, c.payment_confirmed_at, c.created_at, n.level + 1
      from public.consultants c
      join network n on c.sponsor_id = n.id
     where c.code is not null
  ),
  member_sales as (
    select n.id, n.code, n.nome, n.sponsor_code, n.kit, n.level, n.created_at,
           count(o.id) as orders_count,
           coalesce(sum(o.total), 0)
             + case when n.payment_status = 'confirmado'
                    then public.kit_price(n.kit) else 0 end as sales,
           coalesce(sum(o.pv_total), 0)
             + case when n.payment_status = 'confirmado'
                    then public.kit_pv(n.kit) else 0 end as pv,
           case when n.payment_status = 'confirmado'
                then public.kit_price(n.kit) else 0 end as kit_value,
           case when n.payment_status = 'confirmado'
                then public.kit_pv(n.kit) else 0 end as kit_pv,
           n.payment_confirmed_at
      from network n
      left join public.orders o on o.consultant_code = n.code
     group by n.id, n.code, n.nome, n.sponsor_code, n.kit, n.level,
              n.created_at, n.payment_status, n.payment_confirmed_at
  ),
  my_orders as (
    select * from public.orders where consultant_code = v_me.code
  ),
  totals as (
    select
      (select coalesce(sum(pv_total), 0) from my_orders)
        + case when v_me.payment_status = 'confirmado'
               then public.kit_pv(v_me.kit) else 0 end as pp,
      (select coalesce(sum(pv), 0) from member_sales) as pg,
      (select coalesce(sum(total), 0) from my_orders)
        + case when v_me.payment_status = 'confirmado'
               then public.kit_price(v_me.kit) else 0 end as my_sales,
      (select coalesce(sum(sales), 0) from member_sales) as group_sales,
      round((select coalesce(sum(total), 0) from my_orders) * public.kit_discount(v_me.kit), 2) as resale,
      round((select coalesce(sum(kit_value), 0) from member_sales
              where level = 1) * 0.10, 2) as indication,
      round((select coalesce(sum(sales), 0) from member_sales
              where level = 1) * 0.05, 2) as unilevel1,
      round((select coalesce(sum(sales), 0) from member_sales
              where level = 2) * 0.03, 2) as unilevel2,
      round((select coalesce(sum(sales), 0) from member_sales
              where level = 3) * 0.02, 2) as unilevel3
  ),
  ledger as (
    select o.created_at, 'revenda' as kind, 0 as level, o.pv_total as pv,
           round(o.total * public.kit_discount(v_me.kit), 2) as amount,
           'Venda pelo seu link (' || o.order_no || ')' as description
      from my_orders o
    union all
    select coalesce(m.payment_confirmed_at, m.created_at), 'kit', m.level,
           m.kit_pv,
           round(m.kit_value * (case m.level when 1 then 0.15
                                             when 2 then 0.03
                                             when 3 then 0.02
                                             else 0 end), 2),
           'Kit de ' || m.nome || ' (' || coalesce(m.kit, '') || ')'
      from member_sales m
     where m.kit_value > 0
    union all
    select o.created_at, 'unilevel', m.level, o.pv_total,
           round(o.total * (case m.level when 1 then 0.05
                                         when 2 then 0.03
                                         when 3 then 0.02
                                         else 0 end), 2),
           'Compra da rede — ' || m.nome
      from public.orders o
      join member_sales m on m.code = o.consultant_code
  )
  select jsonb_build_object(
    'profile', to_jsonb(v_me),
    'active', true,
    'pp', t.pp,
    'pg', t.pg,
    'my_sales', t.my_sales,
    'group_sales', t.group_sales,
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
               'nome', m.nome, 'code', m.code,
               'sponsor_code', m.sponsor_code, 'level', m.level,
               'kit', m.kit, 'orders_count', m.orders_count,
               'sales', m.sales, 'pv', m.pv)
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

-- Vivarth — Cupons de desconto + Métricas do Painel do Dono.
-- 11/12/2026. RODAR NO SQL EDITOR DO SUPABASE, DEPOIS de
-- supabase/seguranca.sql e supabase/produtos.sql. Idempotente.
--
-- CUPONS (anti-fraude):
-- - O desconto NÃO é calculado pelo navegador: o site pergunta ao
--   servidor (validate_coupon) e usa o valor que o servidor devolve.
-- - Cupom desativado, fora da validade, abaixo do mínimo ou com o
--   limite de usos atingido é recusado pelo servidor.
-- - O uso é registrado no servidor (register_coupon_use) ligado ao
--   número do pedido, uma vez só por pedido (unique), e o contador
--   de usos sobe atomicamente respeitando o limite.
-- - Limite honesto: o total final do pedido ainda é montado pelo
--   create_order atual (que recebe p_coupon). Quando o SQL central
--   for exportado, o ideal é o create_order ler esta tabela e
--   recalcular o desconto lá dentro. Até lá, validação + registro
--   no servidor já impedem cupom inventado/expirado/esgotado.
-- - VIVARTH10 (10% primeira compra) entra no seed para continuar
--   valendo; a regra "só primeira compra" continua no site e o uso
--   fica registrado aqui.
--
-- MÉTRICAS (admin_metrics, só o dono): vendas por dia (30 dias,
-- pedidos pagos), produtos mais vendidos, pedidos por status,
-- cadastros por dia, consultores que mais vendem, ticket médio e
-- usos de cupom. Só dado real do banco.

create table if not exists public.coupons (
  code text primary key,
  kind text not null check (kind in ('percent','fixed')),
  value numeric(12,2) not null check (value > 0),
  min_subtotal numeric(12,2) not null default 0,
  max_uses int,
  uses_count int not null default 0,
  starts_at timestamptz,
  ends_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.coupon_uses (
  id bigint generated always as identity primary key,
  code text not null references public.coupons(code),
  order_no text not null unique,
  discount numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);
alter table public.coupons enable row level security;
alter table public.coupon_uses enable row level security;
revoke all on public.coupons from anon, authenticated;
revoke all on public.coupon_uses from anon, authenticated;
grant select, insert, update, delete on public.coupons to service_role;
grant select, insert, update, delete on public.coupon_uses to service_role;

alter table public.orders
  add column if not exists coupon_code text,
  add column if not exists discount_amount numeric(12,2);

-- Validação no servidor: devolve o desconto calculado aqui.
create or replace function public.validate_coupon(p_code text, p_subtotal numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $func$
declare c public.coupons; v_disc numeric;
begin
  select * into c from public.coupons
   where upper(code) = upper(trim(coalesce(p_code,'')));
  if not found then
    return jsonb_build_object('valid',false,'message','Cupom inválido. Confira o código e tente de novo.');
  end if;
  if not c.active then
    return jsonb_build_object('valid',false,'message','Este cupom não está mais ativo.');
  end if;
  if c.starts_at is not null and now() < c.starts_at then
    return jsonb_build_object('valid',false,'message','Este cupom ainda não começou a valer.');
  end if;
  if c.ends_at is not null and now() > c.ends_at then
    return jsonb_build_object('valid',false,'message','Este cupom já venceu.');
  end if;
  if c.max_uses is not null and c.uses_count >= c.max_uses then
    return jsonb_build_object('valid',false,'message','Este cupom já atingiu o limite de usos.');
  end if;
  if coalesce(p_subtotal,0) < c.min_subtotal then
    return jsonb_build_object('valid',false,'message',
      'Este cupom vale em compras a partir de R$ ' ||
      replace(to_char(c.min_subtotal,'FM999999990.00'),'.',',') || '.');
  end if;
  if c.kind = 'percent' then
    v_disc := round(coalesce(p_subtotal,0) * least(c.value,100) / 100.0, 2);
  else
    v_disc := least(c.value, coalesce(p_subtotal,0));
  end if;
  return jsonb_build_object('valid',true,'code',c.code,'kind',c.kind,
    'value',c.value,'discount',v_disc,
    'message','Cupom ' || c.code || ' aplicado.');
end;
$func$;
revoke all on function public.validate_coupon(text, numeric) from public;
grant execute on function public.validate_coupon(text, numeric) to anon, authenticated;

-- Registro do uso: uma vez por pedido, contador atômico com limite.
create or replace function public.register_coupon_use(p_code text, p_order_no text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare c public.coupons; v_total numeric; v_disc numeric := 0;
begin
  select * into c from public.coupons
   where upper(code) = upper(trim(coalesce(p_code,''))) for update;
  if not found or not c.active then
    return jsonb_build_object('registered',false,'message','cupom não ativo');
  end if;
  select total into v_total from public.orders where order_no = p_order_no;
  if v_total is null then
    return jsonb_build_object('registered',false,'message','pedido não encontrado');
  end if;
  if exists (select 1 from public.coupon_uses where order_no = p_order_no) then
    return jsonb_build_object('registered',false,'message','uso já registrado');
  end if;
  if c.max_uses is not null and c.uses_count >= c.max_uses then
    return jsonb_build_object('registered',false,'message','limite de usos atingido');
  end if;
  -- Desconto estimado a partir do total do pedido (teto do cupom).
  if c.kind = 'percent' then
    v_disc := round(v_total * least(c.value,100) / (100.0 - least(c.value,99)), 2);
  else
    v_disc := c.value;
  end if;
  insert into public.coupon_uses (code, order_no, discount)
  values (c.code, p_order_no, v_disc);
  update public.coupons set uses_count = uses_count + 1, updated_at = now()
   where code = c.code;
  update public.orders set coupon_code = c.code, discount_amount = v_disc
   where order_no = p_order_no;
  return jsonb_build_object('registered',true,'code',c.code,'discount',v_disc);
end;
$func$;
revoke all on function public.register_coupon_use(text, text) from public;
grant execute on function public.register_coupon_use(text, text) to anon, authenticated;

-- ===== Cupons no painel (só o dono) =====
create or replace function public.admin_list_coupons()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $func$
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(c) order by c.created_at desc) from public.coupons c
  ), '[]'::jsonb);
end;
$func$;

create or replace function public.admin_upsert_coupon(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare v_code text; v_row public.coupons;
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  v_code := upper(regexp_replace(trim(coalesce(p->>'code','')), '[^A-Za-z0-9_-]+', '', 'g'));
  if v_code = '' or length(v_code) > 30 then raise exception 'código inválido'; end if;
  if coalesce(p->>'kind','percent') not in ('percent','fixed') then raise exception 'tipo inválido'; end if;
  if coalesce(nullif(p->>'value','')::numeric,0) <= 0 then raise exception 'valor inválido'; end if;
  if (p->>'kind') = 'percent' and (p->>'value')::numeric > 100 then raise exception 'percentual acima de 100'; end if;
  insert into public.coupons (code,kind,value,min_subtotal,max_uses,starts_at,ends_at,active,updated_at)
  values (v_code, coalesce(p->>'kind','percent'), (p->>'value')::numeric,
          coalesce(nullif(p->>'min_subtotal','')::numeric,0),
          nullif(p->>'max_uses','')::int,
          nullif(p->>'starts_at','')::timestamptz,
          nullif(p->>'ends_at','')::timestamptz,
          coalesce((p->>'active')::boolean,true), now())
  on conflict (code) do update set
    kind=excluded.kind, value=excluded.value,
    min_subtotal=excluded.min_subtotal, max_uses=excluded.max_uses,
    starts_at=excluded.starts_at, ends_at=excluded.ends_at,
    active=excluded.active, updated_at=now()
  returning * into v_row;
  return to_jsonb(v_row);
end;
$func$;

create or replace function public.admin_set_coupon_active(p_code text, p_active boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $func$
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  update public.coupons set active=coalesce(p_active,true), updated_at=now()
   where upper(code)=upper(trim(p_code));
  return found;
end;
$func$;

revoke all on function public.admin_list_coupons() from public, anon;
revoke all on function public.admin_upsert_coupon(jsonb) from public, anon;
revoke all on function public.admin_set_coupon_active(text, boolean) from public, anon;
grant execute on function public.admin_list_coupons() to authenticated;
grant execute on function public.admin_upsert_coupon(jsonb) to authenticated;
grant execute on function public.admin_set_coupon_active(text, boolean) to authenticated;

insert into public.coupons (code, kind, value, active)
values ('VIVARTH10','percent',10,true)
on conflict (code) do nothing;

-- ===== Métricas (só o dono, dado real) =====
create or replace function public.admin_metrics()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $func$
declare
  v jsonb := '{}'::jsonb;
  v_customers jsonb := '[]'::jsonb;
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;

  v := v || jsonb_build_object(
    'sales_by_day', coalesce((
      select jsonb_agg(x order by x.day) from (
        select (created_at at time zone 'America/Sao_Paulo')::date as day,
               round(sum(total),2) as total, count(*) as orders
          from public.orders
         where status='pago'
           and created_at >= now() - interval '30 days'
         group by 1
      ) x), '[]'::jsonb),
    'top_products', coalesce((
      select jsonb_agg(x order by x.qty desc) from (
        select coalesce(i->>'id','?') as id,
               sum(coalesce((i->>'qty')::numeric,1)) as qty,
               round(sum(coalesce((i->>'qty')::numeric,1) *
                         coalesce((i->>'price')::numeric,0)),2) as total
          from public.orders o
          cross join lateral jsonb_array_elements(
            case when jsonb_typeof(o.items)='array' then o.items else '[]'::jsonb end) i
         where o.status='pago'
         group by 1 order by qty desc limit 10
      ) x), '[]'::jsonb),
    'orders_by_status', coalesce((
      select jsonb_agg(x) from (
        select coalesce(status,'(sem status)') as status, count(*) as orders,
               round(coalesce(sum(total),0),2) as total
          from public.orders group by 1 order by orders desc
      ) x), '[]'::jsonb),
    'ticket_medio', (
      select case when count(*)=0 then null
                  else round(avg(total),2) end
        from public.orders where status='pago'),
    'top_consultants', coalesce((
      select jsonb_agg(x order by x.total desc) from (
        select consultant_code as code, count(*) as orders,
               round(sum(total),2) as total
          from public.orders
         where status='pago'
           and consultant_code is not null and consultant_code <> ''
         group by 1 order by total desc limit 10
      ) x), '[]'::jsonb),
    'consultants_by_day', coalesce((
      select jsonb_agg(x order by x.day) from (
        select (created_at at time zone 'America/Sao_Paulo')::date as day,
               count(*) as signups
          from public.consultants
         where created_at >= now() - interval '30 days'
         group by 1
      ) x), '[]'::jsonb),
    'coupon_uses', coalesce((
      select jsonb_agg(x order by x.uses desc) from (
        select code, count(*) as uses, round(sum(discount),2) as discount_total
          from public.coupon_uses group by 1
      ) x), '[]'::jsonb)
  );

  if to_regclass('public.customers') is not null then
    execute $q$
      select coalesce(jsonb_agg(x order by x.day), '[]'::jsonb) from (
        select (created_at at time zone 'America/Sao_Paulo')::date as day,
               count(*) as signups
          from public.customers
         where created_at >= now() - interval '30 days'
         group by 1
      ) x
    $q$ into v_customers;
  end if;
  v := v || jsonb_build_object('customers_by_day', v_customers);
  return v;
end;
$func$;
revoke all on function public.admin_metrics() from public, anon;
grant execute on function public.admin_metrics() to authenticated;

notify pgrst, 'reload schema';

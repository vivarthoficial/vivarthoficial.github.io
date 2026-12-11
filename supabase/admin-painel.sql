-- Vivarth — Painel do Dono (admin): vendas, pedidos, cadastros e saques.
-- RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth). Idempotente.
--
-- COMO O DONO ENTRA (segurança):
-- - O painel (#/admin no site) usa o login do Supabase Auth (e-mail +
--   senha) que já existe para a Área do Dono. NENHUMA senha fica no
--   site, neste arquivo ou no chat.
-- - Só entra quem for administrador no servidor: a função
--   is_vivarth_admin() confere, nesta ordem, o my_is_admin() que já
--   existe no banco, a tabela public.vivarth_admins (abaixo) e a
--   service_role. Sem isso, TODAS as RPCs do painel negam acesso
--   (fail-closed: enquanto nenhum admin estiver cadastrado, ninguém
--   vê dado nenhum do painel).
-- - Para o Maicon definir a senha dele: no painel do Supabase,
--   Authentication > Users > Add user (ou editar o usuário dele),
--   com o e-mail dele e a senha que ELE escolher. Depois, liberar o
--   e-mail como dono rodando (trocando o e-mail):
--     insert into public.vivarth_admins (user_id, email)
--     select id, email from auth.users
--      where lower(email) = lower('EMAIL-DO-DONO')
--     on conflict (user_id) do nothing;
--
-- O que este arquivo cria:
-- 1. public.vivarth_admins — quem é dono (RLS ligado, sem política
--    para anon/authenticated: só service_role e as RPCs leem).
-- 2. Colunas de envio em orders: fulfillment_status
--    ('aguardando envio' | 'embalado' | 'enviado'), tracking_code,
--    packed_at, shipped_at. O orders.status NÃO muda ao enviar:
--    continua 'pago', porque as apurações de bônus contam
--    status='pago'. O cliente vê o envio no Rastrear Pedido.
-- 3. RPC admin_panel_data(): resumo (vendas hoje/7 dias/mês de
--    pedidos pagos, aguardando pagamento, pagos aguardando envio,
--    enviados), pedidos recentes (com endereço/contato/itens para
--    embalar), consultores e clientes recentes e saques pendentes.
-- 4. RPC admin_set_order_shipping(p_order_no, p_status,
--    p_tracking_code): marca embalado/enviado (só pedido pago).
-- As duas RPCs exigem is_vivarth_admin() e negam para qualquer outro
-- login ou para a chave pública (anon nem tem grant de execução).
--
-- Pressupostos documentados (o SQL central só existe no banco):
-- - orders tem order_no, customer_name, address, customer_email,
--   customer_phone, payment, total, items (jsonb), status,
--   created_at (colunas que o site já lê/grava). Pedido pago =
--   status='pago'; aguardando = status='aguardando pagamento'.
-- - consultants tem nome, email, celular, kit, payment_status, code,
--   status (o site já lê). created_at é usado se existir.
-- - customers e withdrawal_requests podem não existir se os SQLs
--   anteriores não foram rodados: o painel mostra vazio, sem erro.

-- ============ 1. Quem é o dono ============
create table if not exists public.vivarth_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);
alter table public.vivarth_admins enable row level security;
revoke all on public.vivarth_admins from anon, authenticated;
grant select, insert, update, delete on public.vivarth_admins to service_role;

-- Mantém a semântica do rastreabilidade.sql (my_is_admin ou
-- service_role) e acrescenta a tabela vivarth_admins.
create or replace function public.is_vivarth_admin()
returns boolean
language plpgsql
security definer
set search_path = public
stable
as $func$
declare v boolean := false;
begin
  begin
    select coalesce(public.my_is_admin(), false) into v;
  exception when others then
    v := false;
  end;
  if coalesce(v, false) then return true; end if;
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role' then
    return true;
  end if;
  return exists (
    select 1 from public.vivarth_admins a where a.user_id = auth.uid()
  );
end;
$func$;
revoke all on function public.is_vivarth_admin() from public;

-- ============ 2. Envio do pedido ============
alter table public.orders
  add column if not exists fulfillment_status text,
  add column if not exists tracking_code text,
  add column if not exists packed_at timestamptz,
  add column if not exists shipped_at timestamptz;

-- ============ 3. Dados do painel (só o dono) ============
create or replace function public.admin_panel_data()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $func$
declare
  v_summary jsonb;
  v_orders jsonb := '[]'::jsonb;
  v_consultants jsonb := '[]'::jsonb;
  v_customers jsonb := '[]'::jsonb;
  v_withdrawals jsonb := '[]'::jsonb;
  v_cons_total int := 0;
  v_cons_paid int := 0;
  v_cust_total int := 0;
begin
  if not public.is_vivarth_admin() then
    raise exception 'só o dono';
  end if;

  -- Resumo de vendas: só pedido pago entra como venda. "Hoje" e o
  -- mês são no fuso de São Paulo.
  select jsonb_build_object(
    'sales_today', coalesce(sum(total) filter (
      where status = 'pago'
        and (created_at at time zone 'America/Sao_Paulo')::date
            = (now() at time zone 'America/Sao_Paulo')::date), 0),
    'orders_today', count(*) filter (
      where status = 'pago'
        and (created_at at time zone 'America/Sao_Paulo')::date
            = (now() at time zone 'America/Sao_Paulo')::date),
    'sales_7d', coalesce(sum(total) filter (
      where status = 'pago'
        and created_at >= now() - interval '7 days'), 0),
    'orders_7d', count(*) filter (
      where status = 'pago'
        and created_at >= now() - interval '7 days'),
    'sales_month', coalesce(sum(total) filter (
      where status = 'pago'
        and to_char(created_at at time zone 'America/Sao_Paulo', 'YYYY-MM')
            = to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM')), 0),
    'orders_month', count(*) filter (
      where status = 'pago'
        and to_char(created_at at time zone 'America/Sao_Paulo', 'YYYY-MM')
            = to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM')),
    'sales_total', coalesce(sum(total) filter (where status = 'pago'), 0),
    'orders_paid_total', count(*) filter (where status = 'pago'),
    'orders_waiting_payment', count(*) filter (
      where status = 'aguardando pagamento'),
    'orders_to_ship', count(*) filter (
      where status = 'pago'
        and coalesce(fulfillment_status, 'aguardando envio')
            in ('aguardando envio', 'embalado')),
    'orders_shipped', count(*) filter (
      where fulfillment_status = 'enviado')
  ) into v_summary
  from public.orders;

  -- Pedidos recentes (para embalar/enviar): to_jsonb tolera coluna
  -- que não existe nesta instalação.
  select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at desc),
                  '[]'::jsonb)
    into v_orders
    from (select * from public.orders
           order by created_at desc limit 100) o;

  select count(*),
         count(*) filter (where payment_status = 'confirmado')
    into v_cons_total, v_cons_paid
    from public.consultants;
  select coalesce(jsonb_agg(x order by x ->> 'created_at' desc nulls last),
                  '[]'::jsonb)
    into v_consultants
    from (select to_jsonb(c) as x from public.consultants c limit 200) s;

  if to_regclass('public.customers') is not null then
    execute 'select count(*) from public.customers' into v_cust_total;
    execute 'select coalesce(jsonb_agg(x order by x ->> ''created_at'' desc nulls last), ''[]''::jsonb)
               from (select to_jsonb(c) as x from public.customers c
                      order by created_at desc limit 50) s'
      into v_customers;
  end if;

  if to_regclass('public.withdrawal_requests') is not null then
    execute 'select coalesce(jsonb_agg(to_jsonb(w) order by created_at desc), ''[]''::jsonb)
               from public.withdrawal_requests w
              where status = ''solicitado'''
      into v_withdrawals;
  end if;

  return jsonb_build_object(
    'summary', v_summary,
    'orders', v_orders,
    'consultants', v_consultants,
    'consultants_total', v_cons_total,
    'consultants_kit_paid', v_cons_paid,
    'customers', v_customers,
    'customers_total', v_cust_total,
    'withdrawals_pending', v_withdrawals,
    'generated_at', now()
  );
end;
$func$;

-- ============ 4. Marcar embalado/enviado (só o dono) ============
create or replace function public.admin_set_order_shipping(
  p_order_no text, p_status text, p_tracking_code text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare v_row public.orders;
begin
  if not public.is_vivarth_admin() then
    raise exception 'só o dono';
  end if;
  if p_status not in ('aguardando envio', 'embalado', 'enviado') then
    raise exception 'status de envio inválido';
  end if;
  update public.orders
     set fulfillment_status = p_status,
         tracking_code = coalesce(
           nullif(trim(coalesce(p_tracking_code, '')), ''), tracking_code),
         packed_at = case when p_status = 'embalado'
                          then coalesce(packed_at, now()) else packed_at end,
         shipped_at = case when p_status = 'enviado'
                           then coalesce(shipped_at, now())
                           when p_status = 'aguardando envio' then null
                           else shipped_at end
   where order_no = upper(trim(p_order_no))
     and status = 'pago'
  returning * into v_row;
  if v_row is null then
    raise exception 'pedido não encontrado ou ainda não pago';
  end if;
  return to_jsonb(v_row);
end;
$func$;

revoke all on function public.admin_panel_data() from public;
revoke all on function public.admin_set_order_shipping(text, text, text) from public;
grant execute on function public.admin_panel_data()
  to authenticated, service_role;
grant execute on function public.admin_set_order_shipping(text, text, text)
  to authenticated, service_role;

notify pgrst, 'reload schema';

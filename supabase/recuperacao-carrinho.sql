-- Vivarth — Recuperação de carrinho/checkout abandonado.
-- RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth), com o login do
-- dono. Idempotente: pode rodar mais de uma vez, não apaga nada
-- (só a limpeza automática de registros com mais de 180 dias).
--
-- Como funciona:
--   1. No checkout/cadastro, o site avisa a pessoa (texto de
--      privacidade na tela) e, se ela digitar nome/e-mail/WhatsApp
--      e não concluir, salva aqui via RPC save_abandoned_checkout.
--   2. O Painel do Dono (aba "Recuperar vendas") lista quem
--      abandonou, com botão de chamar no WhatsApp/e-mail.
--   3. Se a pessoa concluir a compra, o site marca "convertido"
--      e ela sai da lista de recuperação.
-- Segurança: a tabela NÃO é lida direto por anon/authenticated
-- (RLS ligado, sem políticas, sem grants). Só as RPCs abaixo
-- acessam: salvar/marcar convertido (chave aleatória do aparelho)
-- e listar/alterar status (só o dono, is_vivarth_admin).

-- ============ 1. Quem é o dono (mesma base do admin-painel.sql) ============
create table if not exists public.vivarth_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);
alter table public.vivarth_admins enable row level security;
revoke all on public.vivarth_admins from anon, authenticated;
grant select, insert, update, delete on public.vivarth_admins to service_role;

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

-- ============ 2. Tabela de checkouts abandonados ============
create table if not exists public.abandoned_checkouts (
  id uuid primary key default gen_random_uuid(),
  session_key text not null unique,
  name text,
  email text,
  phone text,
  items jsonb not null default '[]'::jsonb,
  cart_total numeric(12,2) not null default 0,
  sponsor_code text,
  status text not null default 'abandonado'
    check (status in ('abandonado','contatado','convertido','descartado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.abandoned_checkouts enable row level security;
-- Sem políticas de propósito: ninguém lê/escreve direto na tabela.
revoke all on public.abandoned_checkouts from anon, authenticated;
grant select, insert, update, delete on public.abandoned_checkouts to service_role;
create index if not exists abandoned_checkouts_status_idx
  on public.abandoned_checkouts (status, updated_at desc);

-- ============ 3. Salvar/atualizar (site, com aviso na tela) ============
create or replace function public.save_abandoned_checkout(
  p_session_key text,
  p_name text,
  p_email text,
  p_phone text,
  p_items jsonb,
  p_total numeric,
  p_sponsor_code text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_email text := lower(nullif(btrim(coalesce(p_email,'')), ''));
  v_phone text := nullif(regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), '');
  v_name  text := nullif(btrim(coalesce(p_name,'')), '');
begin
  -- Chave aleatória do aparelho (UUID gerado no site).
  if p_session_key is null or length(p_session_key) < 16 or length(p_session_key) > 80 then
    return false;
  end if;
  -- Só salva com um contato válido: e-mail válido ou WhatsApp com DDD.
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    v_email := null;
  end if;
  if v_phone is not null and (length(v_phone) < 10 or length(v_phone) > 13) then
    v_phone := null;
  end if;
  if v_email is null and v_phone is null then
    return false;
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50 then
    return false;
  end if;
  -- Limpeza de retenção: contato de recuperação não fica para sempre.
  delete from public.abandoned_checkouts
   where updated_at < now() - interval '180 days';

  insert into public.abandoned_checkouts
    (session_key, name, email, phone, items, cart_total, sponsor_code, status)
  values
    (p_session_key, left(v_name,120), left(v_email,160), v_phone,
     p_items, least(greatest(coalesce(p_total,0),0),100000),
     left(nullif(btrim(coalesce(p_sponsor_code,'')),''),40), 'abandonado')
  on conflict (session_key) do update set
    name = coalesce(excluded.name, public.abandoned_checkouts.name),
    email = coalesce(excluded.email, public.abandoned_checkouts.email),
    phone = coalesce(excluded.phone, public.abandoned_checkouts.phone),
    items = excluded.items,
    cart_total = excluded.cart_total,
    sponsor_code = coalesce(excluded.sponsor_code, public.abandoned_checkouts.sponsor_code),
    -- Voltou ao checkout depois de contatado/descartado: volta para
    -- a lista. Convertido não volta (compra já concluída).
    status = case when public.abandoned_checkouts.status = 'convertido'
                  then 'convertido' else 'abandonado' end,
    updated_at = now();
  return true;
end;
$func$;
revoke all on function public.save_abandoned_checkout(text,text,text,text,jsonb,numeric,text) from public;
grant execute on function public.save_abandoned_checkout(text,text,text,text,jsonb,numeric,text)
  to anon, authenticated;

-- ============ 4. Compra concluída: sai da lista ============
create or replace function public.mark_checkout_converted(p_session_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $func$
begin
  if p_session_key is null or length(p_session_key) < 16 then
    return false;
  end if;
  update public.abandoned_checkouts
     set status = 'convertido', updated_at = now()
   where session_key = p_session_key and status <> 'convertido';
  return found;
end;
$func$;
revoke all on function public.mark_checkout_converted(text) from public;
grant execute on function public.mark_checkout_converted(text)
  to anon, authenticated;

-- ============ 5. Lista para o Painel do Dono (só o dono) ============
create or replace function public.admin_abandoned_checkouts()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $func$
declare v jsonb;
begin
  if not public.is_vivarth_admin() then
    raise exception 'só o dono';
  end if;
  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.updated_at desc), '[]'::jsonb)
    into v
    from (
      select id, name, email, phone, items, cart_total, sponsor_code,
             status, created_at, updated_at
        from public.abandoned_checkouts
       where status in ('abandonado','contatado')
       order by updated_at desc
       limit 200
    ) t;
  return v;
end;
$func$;
revoke all on function public.admin_abandoned_checkouts() from public;
grant execute on function public.admin_abandoned_checkouts() to authenticated;

-- ============ 6. Marcar contatado/descartado (só o dono) ============
create or replace function public.admin_set_abandoned_status(p_id uuid, p_status text)
returns boolean
language plpgsql
security definer
set search_path = public
as $func$
begin
  if not public.is_vivarth_admin() then
    raise exception 'só o dono';
  end if;
  if p_status not in ('abandonado','contatado','descartado') then
    return false;
  end if;
  update public.abandoned_checkouts
     set status = p_status, updated_at = now()
   where id = p_id;
  return found;
end;
$func$;
revoke all on function public.admin_set_abandoned_status(uuid,text) from public;
grant execute on function public.admin_set_abandoned_status(uuid,text) to authenticated;

-- Conferência rápida:
-- select status, count(*) from public.abandoned_checkouts group by status;

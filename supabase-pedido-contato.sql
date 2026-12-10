-- Contato do comprador no pedido (e-mail e telefone opcionais do checkout).
-- RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth), depois de
-- supabase-pioneiro-cidade.sql. Não apaga nada, só adiciona 2 colunas
-- e recria create_order com 2 parâmetros opcionais novos.
--
-- DEPOIS DE RODAR: no index.html, na chamada sb.rpc('create_order', {...})
-- dentro de checkout(), acrescentar:
--   p_customer_email: email || null, p_customer_phone: fone || null
-- (só depois do SQL rodado — antes disso o RPC rejeitaria os parâmetros.)

alter table public.orders
  add column if not exists customer_email text,
  add column if not exists customer_phone text;

drop function if exists public.create_order(text, text, text, jsonb, text, text);
drop function if exists public.create_order(text, text, text, jsonb, text, text, text, text);

create function public.create_order(
  p_customer_name text,
  p_address text,
  p_payment text,
  p_items jsonb,
  p_coupon text default null,
  p_consultant_code text default null,
  p_customer_email text default null,
  p_customer_phone text default null
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_buyer public.consultants;
  v_code text := nullif(upper(trim(coalesce(p_consultant_code, ''))), '');
  v_subtotal numeric(12,2);
  v_discount numeric(12,2) := 0;
  v_pv integer;
  v_order public.orders;
  v_item jsonb;
begin
  if p_payment not in ('Pix', 'Cartão de crédito') then
    raise exception 'Forma de pagamento inválida.' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'Sacola vazia ou inválida.' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if coalesce((v_item ->> 'qty')::integer, 0) not between 1 and 20
       or coalesce((v_item ->> 'price')::numeric, -1) < 0
       or coalesce((v_item ->> 'pv')::integer, -1) < 0
       or coalesce(v_item ->> 'id', '') = '' then
      raise exception 'Item inválido na sacola.' using errcode = '22023';
    end if;
  end loop;

  select coalesce(sum((i ->> 'qty')::integer * (i ->> 'price')::numeric), 0),
         coalesce(sum((i ->> 'qty')::integer * (i ->> 'pv')::integer), 0)
    into v_subtotal, v_pv
    from jsonb_array_elements(p_items) i;

  if upper(trim(coalesce(p_coupon, ''))) = 'VIVARTH10' then
    v_discount := round(v_subtotal * 0.10, 2);
  end if;

  -- Comprador logado com ID: a compra conta para ele (PP), como hoje.
  select * into v_buyer
    from public.consultants
   where auth_user_id = v_uid and code is not null;
  if v_buyer.id is not null then
    v_code := v_buyer.code;
  elsif v_code is not null then
    -- Link de indicação: só vale se o código existir de verdade.
    if not exists (select 1 from public.consultants where code = v_code) then
      v_code := null;
    end if;
  end if;

  insert into public.orders
    (order_no, buyer_auth_user_id, buyer_consultant_id, consultant_code,
     customer_name, address, customer_email, customer_phone,
     payment, subtotal, discount, total,
     coupon, items, pv_total)
  values
    ('VIV-' || nextval('public.vivarth_order_seq')::text,
     v_uid, v_buyer.id, v_code,
     trim(p_customer_name), trim(p_address),
     nullif(trim(coalesce(p_customer_email, '')), ''),
     nullif(trim(coalesce(p_customer_phone, '')), ''),
     p_payment, v_subtotal, v_discount, v_subtotal - v_discount,
     nullif(upper(trim(coalesce(p_coupon, ''))), ''), p_items, v_pv)
  returning * into v_order;

  return jsonb_build_object(
    'order_no', v_order.order_no,
    'total', v_order.total,
    'discount', v_order.discount,
    'pv_total', v_order.pv_total,
    'consultant_code', v_order.consultant_code
  );
end;
$$;

revoke all on function public.create_order(text, text, text, jsonb, text, text, text, text) from public;
grant execute on function public.create_order(text, text, text, jsonb, text, text, text, text) to anon, authenticated;

-- Vivarth — Cupom PRIMEIRACOMPRA (10% OFF na primeira compra).
-- 11/12/2026. RODAR NO SQL EDITOR DO SUPABASE, DEPOIS de
-- supabase/cupons-metricas.sql. Idempotente.
--
-- Regras (validadas NO SERVIDOR, o navegador não decide):
-- - PRIMEIRACOMPRA: 10% de desconto, só para cliente LOGADO que
--   ainda não tem nenhum pedido PAGO na loja (primeira compra).
-- - Uso único por cliente: o uso fica registrado com o e-mail do
--   cliente (coupon_uses.customer_email) e índice único impede
--   dois usos do mesmo cupom pelo mesmo e-mail.
-- - Se o pedido com o cupom não for pago (abandonado/expirado), o
--   uso é liberado no próximo registro: a regra é "primeira compra
--   paga", não "primeiro pedido criado".
-- - Produtos promocionados: o site não tem marcação de produto
--   promocional hoje, então o cupom vale nos produtos normais da
--   loja (preço de cliente; nunca em preço de consultor, que o
--   site já bloqueia). Quando existir marcação de promocional,
--   excluir esses itens da base do desconto.
-- - validate_coupon ganha a versão com p_email (3 argumentos). A
--   versão antiga (2 argumentos) continua existindo para os demais
--   cupons; para cupom de primeira compra ela recusa e pede login.

alter table public.coupons
  add column if not exists first_purchase_only boolean not null default false;
alter table public.coupon_uses
  add column if not exists customer_email text,
  add column if not exists user_id uuid;

create unique index if not exists coupon_uses_code_email_uidx
  on public.coupon_uses (code, lower(customer_email))
  where customer_email is not null;

insert into public.coupons (code, kind, value, active, first_purchase_only)
values ('PRIMEIRACOMPRA','percent',10,true,true)
on conflict (code) do update set first_purchase_only = true;

-- Validação com e-mail do cliente logado (primeira compra).
create or replace function public.validate_coupon(p_code text, p_subtotal numeric, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $func$
declare c public.coupons; v_disc numeric; v_email text;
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

  if c.first_purchase_only then
    -- E-mail confiável é o da conta logada, não o que o navegador manda.
    select lower(email) into v_email from auth.users where id = auth.uid();
    if v_email is null then
      return jsonb_build_object('valid',false,'message',
        'Entre na sua conta para usar o cupom ' || c.code || ' — ele vale só na primeira compra.');
    end if;
    if exists (
      select 1 from public.orders
       where status = 'pago' and lower(coalesce(customer_email,'')) = v_email
    ) then
      return jsonb_build_object('valid',false,'message',
        'O cupom ' || c.code || ' vale só na primeira compra, e sua conta já tem compra concluída.');
    end if;
    if exists (
      select 1 from public.coupon_uses u
        join public.orders o on o.order_no = u.order_no
       where u.code = c.code and o.status = 'pago'
         and lower(coalesce(u.customer_email,'')) = v_email
    ) then
      return jsonb_build_object('valid',false,'message',
        'O cupom ' || c.code || ' já foi usado na sua primeira compra.');
    end if;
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
revoke all on function public.validate_coupon(text, numeric, text) from public;
grant execute on function public.validate_coupon(text, numeric, text) to anon, authenticated;

-- A versão antiga (2 argumentos) não valida cupom de primeira compra:
-- sem login não dá para conferir, então recusa com mensagem clara.
create or replace function public.validate_coupon(p_code text, p_subtotal numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $func$
declare c public.coupons;
begin
  select * into c from public.coupons
   where upper(code) = upper(trim(coalesce(p_code,'')));
  if found and c.first_purchase_only then
    return jsonb_build_object('valid',false,'message',
      'Entre na sua conta para usar o cupom ' || c.code || ' — ele vale só na primeira compra.');
  end if;
  return public.validate_coupon(p_code, p_subtotal, null);
end;
$func$;
revoke all on function public.validate_coupon(text, numeric) from public;
grant execute on function public.validate_coupon(text, numeric) to anon, authenticated;

-- Registro do uso com e-mail do cliente e trava de primeira compra.
create or replace function public.register_coupon_use(p_code text, p_order_no text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare c public.coupons; v_total numeric; v_disc numeric := 0;
        v_email text; v_status text;
begin
  select * into c from public.coupons
   where upper(code) = upper(trim(coalesce(p_code,''))) for update;
  if not found or not c.active then
    return jsonb_build_object('registered',false,'message','cupom não ativo');
  end if;
  select total, lower(coalesce(customer_email,'')), status
    into v_total, v_email, v_status
    from public.orders where order_no = p_order_no;
  if v_total is null then
    return jsonb_build_object('registered',false,'message','pedido não encontrado');
  end if;
  if exists (select 1 from public.coupon_uses where order_no = p_order_no) then
    return jsonb_build_object('registered',false,'message','uso já registrado');
  end if;
  if c.max_uses is not null and c.uses_count >= c.max_uses then
    return jsonb_build_object('registered',false,'message','limite de usos atingido');
  end if;

  if c.first_purchase_only then
    if v_email = '' then
      return jsonb_build_object('registered',false,'message','pedido sem e-mail do cliente');
    end if;
    -- Já comprou antes (pedido pago de outro número): não registra.
    if exists (
      select 1 from public.orders
       where status = 'pago' and order_no <> p_order_no
         and lower(coalesce(customer_email,'')) = v_email
    ) then
      return jsonb_build_object('registered',false,'message','não é a primeira compra');
    end if;
    -- Uso anterior do mesmo e-mail em pedido NÃO pago: libera e
    -- registra neste pedido (o cliente não perde o cupom por um
    -- pedido abandonado). Uso em pedido pago continua bloqueado
    -- pela checagem acima e pelo índice único.
    with liberados as (
      delete from public.coupon_uses u
       using public.orders o
       where o.order_no = u.order_no
         and u.code = c.code
         and lower(coalesce(u.customer_email,'')) = v_email
         and o.status is distinct from 'pago'
      returning u.id
    )
    update public.coupons
       set uses_count = greatest(uses_count - (select count(*) from liberados), 0)
     where code = c.code;
  end if;

  if c.kind = 'percent' then
    v_disc := round(v_total * least(c.value,100) / (100.0 - least(c.value,99)), 2);
  else
    v_disc := c.value;
  end if;
  insert into public.coupon_uses (code, order_no, discount, customer_email, user_id)
  values (c.code, p_order_no, v_disc, nullif(v_email,''), auth.uid());
  update public.coupons set uses_count = uses_count + 1, updated_at = now()
   where code = c.code;
  update public.orders set coupon_code = c.code, discount_amount = v_disc
   where order_no = p_order_no;
  return jsonb_build_object('registered',true,'code',c.code,'discount',v_disc);
end;
$func$;
revoke all on function public.register_coupon_use(text, text) from public;
grant execute on function public.register_coupon_use(text, text) to anon, authenticated;

notify pgrst, 'reload schema';

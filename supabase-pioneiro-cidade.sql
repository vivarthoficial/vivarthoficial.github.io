-- Vivarth — rastreamento do bônus Pioneiro da Cidade (forma de ganho nº 17)
-- RODAR NO PAINEL SUPABASE (SQL Editor). Idempotente; pode rodar sozinho.
-- CORREÇÃO 2026-12-10: a primeira tentativa de rodar este arquivo no
-- painel devolveu ERROR 42703 column "endereco_entrega" of relation
-- "orders" does not exist. Verificado no repositório: a coluna real do
-- endereço de entrega é orders.address (supabase.sql, create_order e o
-- site usam "address"); "endereco_entrega" NÃO existe em nenhum arquivo
-- do projeto. Este arquivo agora resolve o endereço de forma dinâmica
-- (to_jsonb / information_schema), com fallback address ->
-- endereco_entrega -> endereco, e pode ser rodado de novo com segurança
-- mesmo que a primeira execução já tenha aplicado parte dos comandos.
-- Base: supabase-fix-cashback-rate.sql (já inclui 'items' nos pedidos e o
-- cashback por link de 1%/5%/10% — NÃO mexe nas taxas de cashback).
--
-- REGRA (já publicada no site, forma de ganho nº 17): a primeira pessoa a
-- cadastrar alguém numa cidade sem cadastro vira Pioneira daquela cidade;
-- ganha 1% de TODAS as vendas da cidade por 12 meses (do dia 1 ao dia 30
-- de cada mês) e, se o primeiro consultor da cidade entrou com o kit
-- Premium, +R$ 500,00 uma única vez e o selo "Pioneiro da Cidade".
-- É por cidade, não por bairro. Só conta pagamento confirmado.
-- Pioneiro = quem CADASTROU o primeiro consultor da cidade (o
-- patrocinador dele); se o primeiro consultor entrou sem patrocinador,
-- ele mesmo é o pioneiro.
--
-- COMO A CIDADE É DETERMINADA (nada inventado):
-- 1. Consultor: campo Cidade/UF no cadastro (opcional, não trava a venda)
--    e nos dados complementares do Escritório (update_my_city). Guardado
--    em consultants.cidade ("Florianópolis/SC") e normalizado em
--    consultants.cidade_norm ("FLORIANOPOLIS/SC") para comparar.
--    Sem cidade, o consultor não entra em nenhuma apuração de cidade e
--    a cidade vira pendência no Escritório.
-- 2. Pedido: cidade do comprador quando ele é consultor com cidade
--    registrada; senão, a cidade do endereço de entrega (coluna
--    orders.address, "..., Cidade/UF - CEP ..."), extraída por
--    city_from_address. Pedido sem cidade determinável não entra na
--    apuração de nenhuma cidade.
-- 3. Vendas da cidade no mês = pedidos avulsos da cidade no mês (sem
--    itens de kit) + kits confirmados de consultores da cidade no mês.
--    O kit nunca entra duas vezes: se um pedido contiver item de kit,
--    só a parte avulsa dele conta, e o valor do kit conta uma vez pela
--    confirmação do pagamento do consultor.
-- 4. O 1% é acumulado mês a mês dentro da janela de 12 meses contada a
--    partir do mês do cadastro do primeiro consultor da cidade. O bônus
--    de R$ 500,00 é único por cidade. Tudo entra no saldo seguindo a
--    regra existente: bloqueado até os documentos serem aprovados.
--
-- O QUE ESTE ARQUIVO FAZ:
-- a. Funções norm_city(text) e city_from_address(text).
-- b. Colunas consultants.cidade / cidade_norm e orders.cidade_norm,
--    com triggers que mantêm cidade_norm sempre atualizado e backfill
--    do que já existe (cidade extraída do endereço, quando der).
-- c. create_consultant_profile ganha p_cidade (opcional, no fim — o
--    site passa Cidade/UF do formulário; a assinatura antiga é removida
--    para o PostgREST não ver duas versões).
-- d. Nova RPC update_my_city(p_cidade) para o consultor informar ou
--    corrigir a cidade no Escritório.
-- e. office_summary() recriada com: cidade na rede, objeto 'territory'
--    (cidades pioneiras, vendas e bônus do mês, acumulado, meses
--    restantes, selo, e 'my_city' com quem é o pioneiro da sua cidade),
--    'territory' nos ganhos e no saldo, e lançamentos 'territorio' no
--    extrato. NADA muda em revenda, indicação, unilevel, cashback
--    (1%/5%/10%), kits, preços ou outras regras.
--
-- DEPOIS DE RODAR: conferir no Escritório de VIV103096 (pioneiro de
-- Florianópolis no teste): territory.total = R$ 532,34 (1% de
-- R$ 3.233,94 em vendas de dez/2026 = R$ 32,34 + R$ 500,00 do primeiro
-- consultor Premium). Ver supabase-pioneiro-cidade — simulação em
-- ~/workspace/goals/vivarth-multilevel-marketing-website/hidden_files/pioneiro-simulacao-2026-12-10.py

-- ---------------------------------------------------------------------
-- Normalização de cidade: maiúsculas, sem acento, sem espaços extras,
-- "Cidade / UF" vira "CIDADE/UF". A UF fica junto para não juntar
-- cidades de mesmo nome em estados diferentes.
-- ---------------------------------------------------------------------
create or replace function public.norm_city(p text)
returns text language sql immutable as $$
  select nullif(regexp_replace(
    replace(replace(replace(upper(translate(trim(coalesce(p, '')),
      'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
      'AAAAAEEEEIIIIOOOOOUUUUCNAAAAAEEEEIIIIOOOOOUUUUCN')),
      ' / ', '/'), '/ ', '/'), ' /', '/'),
    '\s+', ' ', 'g'), '');
$$;

-- Extrai "Cidade/UF" de um endereço livre ("Rua..., Cidade/UF - CEP ...").
-- Devolve null quando o endereço não traz cidade/UF — nada é inventado.
create or replace function public.city_from_address(p text)
returns text language sql immutable as $$
  select case when m is null then null
              else trim(m[1]) || '/' || upper(m[2]) end
    from (select regexp_match(coalesce(p, ''),
             ',\s*([^,]+?)\s*/\s*([A-Za-z]{2})\b') as m) s;
$$;

-- ---------------------------------------------------------------------
-- Colunas de cidade + triggers de normalização + backfill
-- ---------------------------------------------------------------------
alter table public.consultants
  add column if not exists cidade text,
  add column if not exists cidade_norm text;
create index if not exists consultants_cidade_norm_idx
  on public.consultants (cidade_norm);

alter table public.orders
  add column if not exists cidade_norm text;
create index if not exists orders_cidade_norm_idx
  on public.orders (cidade_norm);

create or replace function public.set_cidade_norm_consultants()
returns trigger language plpgsql as $$
begin
  new.cidade_norm := public.norm_city(new.cidade);
  return new;
end;
$$;
drop trigger if exists trg_consultants_cidade_norm on public.consultants;
create trigger trg_consultants_cidade_norm
  before insert or update of cidade on public.consultants
  for each row execute function public.set_cidade_norm_consultants();

-- A coluna real do endereço de entrega é orders.address (ver
-- supabase.sql e create_order). A leitura é dinâmica (to_jsonb) para
-- nunca quebrar com 42703 se o nome da coluna for outro no banco:
-- tenta 'address', depois 'endereco_entrega', depois 'endereco'.
create or replace function public.set_cidade_norm_orders()
returns trigger language plpgsql as $$
declare
  v_city text;
  v_addr text;
begin
  if new.buyer_consultant_id is not null then
    select cidade_norm into v_city
      from public.consultants where id = new.buyer_consultant_id;
  end if;
  v_addr := coalesce((to_jsonb(new) ->> 'address'),
                     (to_jsonb(new) ->> 'endereco_entrega'),
                     (to_jsonb(new) ->> 'endereco'));
  new.cidade_norm := coalesce(v_city,
    public.norm_city(public.city_from_address(v_addr)));
  return new;
end;
$$;
drop trigger if exists trg_orders_cidade_norm on public.orders;
create trigger trg_orders_cidade_norm
  before insert or update on public.orders
  for each row execute function public.set_cidade_norm_orders();

-- Backfill do que já existe: cidade extraída do endereço, quando der.
-- Os DO blocks descobrem a coluna de endereço em information_schema e
-- só rodam o UPDATE se ela existir — sem coluna, o backfill é pulado
-- (pedido sem cidade determinável não entra em nenhuma apuração).
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'consultants'
                and column_name = 'endereco') then
    update public.consultants
       set cidade = public.city_from_address(endereco)
     where cidade is null
       and endereco is not null
       and public.city_from_address(endereco) is not null;
  else
    raise notice 'consultants sem coluna endereco — backfill de cidade pulado.';
  end if;
end $$;

do $$
declare v_addr_col text;
begin
  select column_name into v_addr_col
    from information_schema.columns
   where table_schema = 'public' and table_name = 'orders'
     and column_name in ('address', 'endereco_entrega', 'endereco')
   order by case column_name when 'address' then 1
                             when 'endereco_entrega' then 2
                             else 3 end
   limit 1;
  if v_addr_col is null then
    raise notice 'orders sem coluna de endereço — backfill de cidade pulado.';
  else
    execute format(
      'update public.orders o
          set cidade_norm = coalesce(
            (select cidade_norm from public.consultants c where c.id = o.buyer_consultant_id),
            public.norm_city(public.city_from_address(o.%I)))
        where o.cidade_norm is null', v_addr_col);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Cadastro: create_consultant_profile ganha p_cidade (opcional).
-- A assinatura antiga é removida para não confundir o PostgREST.
-- ---------------------------------------------------------------------
drop function if exists public.create_consultant_profile(text, text, text, date, text, text);
create or replace function public.create_consultant_profile(
  p_nome text,
  p_endereco text,
  p_cpf text,
  p_nascimento date,
  p_celular text,
  p_sponsor_code text default null,
  p_cidade text default null
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_sponsor_code text := nullif(upper(trim(coalesce(p_sponsor_code, ''))), '');
  v_sponsor_id uuid;
  v_row public.consultants;
begin
  if v_uid is null then
    raise exception 'Faça login para concluir o cadastro.' using errcode = '28000';
  end if;
  if exists (select 1 from public.consultants where auth_user_id = v_uid) then
    raise exception 'Este e-mail já tem um cadastro de consultor. Entre no Escritório Virtual ou acompanhe seu cadastro.'
      using errcode = '23505';
  end if;
  if not public.valid_cpf(v_cpf) then
    raise exception 'CPF inválido. Confira os números e tente de novo.' using errcode = '22023';
  end if;
  if p_nascimento is null or p_nascimento > (current_date - interval '18 years')::date then
    raise exception 'É preciso ser maior de 18 anos para ser consultor.' using errcode = '22023';
  end if;
  if exists (select 1 from public.consultants where cpf = v_cpf) then
    raise exception 'Este CPF já está cadastrado.' using errcode = '23505';
  end if;
  if v_sponsor_code is not null then
    if v_sponsor_code !~ '^VIV[0-9]+$' then
      raise exception 'Código do indicador inválido. Ele tem o formato VIV1001 — ou deixe em branco.'
        using errcode = '22023';
    end if;
    select id into v_sponsor_id
      from public.consultants
     where code = v_sponsor_code;
    if v_sponsor_id is null then
      raise exception 'Código do indicador não encontrado. Confira o código ou deixe em branco.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.consultants
    (auth_user_id, cpf, nome, endereco, nascimento, celular, email,
     sponsor_code, sponsor_id, cidade)
  values
    (v_uid, v_cpf, trim(p_nome), nullif(trim(coalesce(p_endereco, '')), ''),
     p_nascimento, nullif(trim(coalesce(p_celular, '')), ''), v_email,
     v_sponsor_code, v_sponsor_id, nullif(trim(coalesce(p_cidade, '')), ''))
  returning * into v_row;

  return to_jsonb(v_row);
end;
$$;

grant execute on function public.create_consultant_profile(text, text, text, date, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- RPC: o próprio consultor informa ou corrige a cidade dele.
-- Aceita "Cidade" ou "Cidade/UF". Em branco limpa a cidade.
-- ---------------------------------------------------------------------
create or replace function public.update_my_city(p_cidade text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_row public.consultants;
  v_cidade text := nullif(trim(coalesce(p_cidade, '')), '');
begin
  if v_cidade is not null then
    if char_length(v_cidade) < 2 or char_length(v_cidade) > 80
       or v_cidade !~ '^[A-Za-zÀ-ÿ'' .\-]+(/[A-Za-z]{2})?$' then
      raise exception 'Informe a cidade e a UF, ex.: Florianópolis/SC.' using errcode = '22023';
    end if;
  end if;
  update public.consultants
     set cidade = v_cidade
   where auth_user_id = auth.uid()
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Cadastro não encontrado.' using errcode = '28000';
  end if;
  return to_jsonb(v_row);
end;
$$;

grant execute on function public.update_my_city(text) to authenticated;

-- ---------------------------------------------------------------------
-- Cashback por link: 1% (Básico), 5% (Intermediário), 10% (Premium).
-- (Decisão do dono, 2026-12-10 — copiado de supabase-fix-cashback-rate.sql;
-- este arquivo é autocontido e pode rodar sozinho, antes ou depois dele.)
-- ---------------------------------------------------------------------
create or replace function public.cashback_rate(kit text)
returns numeric language sql immutable as $$
  select case kit when 'Básico' then 0.01
                  when 'Intermediário' then 0.05
                  when 'Premium' then 0.10
                  else 0 end;
$$;

-- ---------------------------------------------------------------------
-- RPC: resumo do Escritório Virtual (só o próprio consultor).
-- Base: supabase-fix-cashback-rate.sql (cashback 1%/5%/10% + 'items').
-- Acréscimo deste arquivo: Pioneiro da Cidade (ver topo).
-- ---------------------------------------------------------------------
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
           c.cidade, c.payment_status, c.payment_confirmed_at, c.created_at, 1 as level
      from public.consultants c
     where c.sponsor_id = v_me.id and c.code is not null
    union all
    select c.id, c.code, c.nome, c.email, c.celular, c.sponsor_code, c.kit,
           c.cidade, c.payment_status, c.payment_confirmed_at, c.created_at, n.level + 1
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
    select n.id, n.code, n.nome, n.email, n.celular, n.sponsor_code, n.kit, n.cidade, n.level, n.created_at,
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
     group by n.id, n.code, n.nome, n.email, n.celular, n.sponsor_code, n.kit, n.cidade, n.level,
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
  -- ---- Pioneiro da Cidade -------------------------------------------
  -- Primeiro consultor CONFIRMADO de cada cidade (por data de cadastro;
  -- só conta pagamento confirmado). O pioneiro é o patrocinador dele
  -- ou ele mesmo, quando entrou sem patrocinador.
  city_first_consultant as (
    select distinct on (c.cidade_norm)
           c.cidade_norm, c.cidade as display_city, c.id as first_id,
           c.code as first_code, c.nome as first_nome,
           c.sponsor_code as first_sponsor_code,
           c.kit as first_kit, c.payment_status as first_payment_status,
           c.created_at as first_created_at,
           c.payment_confirmed_at as first_payment_confirmed_at
      from public.consultants c
     where c.cidade_norm is not null and c.payment_status = 'confirmado'
     order by c.cidade_norm, c.created_at, c.code
  ),
  city_pioneer as (
    select f.*,
           case when f.first_sponsor_code is not null
                     and f.first_sponsor_code <> f.first_code
                then f.first_sponsor_code else f.first_code end as pioneer_code,
           coalesce(sp.nome,
             case when f.first_sponsor_code is not null
                       and f.first_sponsor_code <> f.first_code
                  then f.first_sponsor_code else f.first_nome end) as pioneer_nome
      from city_first_consultant f
      left join public.consultants sp on sp.code = f.first_sponsor_code
  ),
  -- Pedidos com item de kit: só a parte avulsa conta nas vendas da
  -- cidade (o valor do kit conta uma vez, pela confirmação do kit).
  order_kit_flag as (
    select o.id, bool_or((i ->> 'id') in ('kitb', 'kiti', 'kitp')) as has_kit
      from public.orders o, jsonb_array_elements(o.items) i
     group by o.id
  ),
  city_order_sales as (
    select o.cidade_norm, date_trunc('month', o.created_at)::date as month,
           sum(case when coalesce(kf.has_kit, false)
                    then coalesce(oa.avulsas, 0) else o.total end) as sales
      from public.orders o
      left join order_avulsas oa on oa.id = o.id
      left join order_kit_flag kf on kf.id = o.id
     where o.cidade_norm is not null
     group by o.cidade_norm, date_trunc('month', o.created_at)
  ),
  city_kit_sales as (
    select c.cidade_norm, date_trunc('month', c.payment_confirmed_at)::date as month,
           sum(public.kit_price(c.kit)) as sales
      from public.consultants c
     where c.cidade_norm is not null and c.payment_status = 'confirmado'
       and c.payment_confirmed_at is not null and c.kit is not null
     group by c.cidade_norm, date_trunc('month', c.payment_confirmed_at)
  ),
  city_month_sales as (
    select cidade_norm, month, sum(sales) as sales
      from (select cidade_norm, month, sales from city_order_sales
            union all
            select cidade_norm, month, sales from city_kit_sales) u
     group by cidade_norm, month
  ),
  -- 1% por mês de cada cidade pioneira, dentro da janela de 12 meses
  -- contada a partir do mês do cadastro do primeiro consultor.
  pioneer_months as (
    select p.pioneer_code, p.cidade_norm, p.display_city,
           date_trunc('month', p.first_created_at)::date as start_month,
           m.month, m.sales, round(m.sales * 0.01, 2) as bonus
      from city_pioneer p
      join city_month_sales m on m.cidade_norm = p.cidade_norm
     where m.month >= date_trunc('month', p.first_created_at)::date
       and m.month < date_trunc('month', p.first_created_at)::date + interval '12 months'
  ),
  my_pioneer_cities as (
    select p.*,
           (extract(year from age(date_trunc('month', now()), date_trunc('month', p.first_created_at))) * 12
            + extract(month from age(date_trunc('month', now()), date_trunc('month', p.first_created_at))))::int as months_elapsed
      from city_pioneer p
     where p.pioneer_code = v_me.code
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
              where level = 3) * 0.02, 2) as unilevel3,
      round((select coalesce(sum(bonus), 0) from pioneer_months
              where pioneer_code = v_me.code), 2) as territory_monthly,
      (select count(*) from city_pioneer
        where pioneer_code = v_me.code
          and first_kit = 'Premium' and first_payment_status = 'confirmado') * 500 as territory_premium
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
    union all
    select m.month::timestamptz, 'territorio', '—', 0, m.bonus,
           'Bônus de território — 1% das vendas de ' || m.display_city || ' em ' || to_char(m.month, 'MM/YYYY')
      from pioneer_months m
     where m.pioneer_code = v_me.code and m.bonus > 0
    union all
    select coalesce(p.first_payment_confirmed_at, p.first_created_at), 'territorio', '—', 0, 500,
           'Bônus de território — primeiro consultor de ' || p.display_city || ' com kit Premium (único)'
      from city_pioneer p
     where p.pioneer_code = v_me.code
       and p.first_kit = 'Premium' and p.first_payment_status = 'confirmado'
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
      'unilevel3', t.unilevel3,
      'territory', t.territory_monthly + t.territory_premium
    ),
    'balance_total', t.resale + t.indication + t.unilevel1
                     + t.unilevel2 + t.unilevel3
                     + t.territory_monthly + t.territory_premium,
    'balance_available', case when v_me.docs_status = 'aprovado'
                              then t.resale + t.indication + t.unilevel1
                                   + t.unilevel2 + t.unilevel3
                                   + t.territory_monthly + t.territory_premium
                              else 0 end,
    'balance_blocked', case when v_me.docs_status = 'aprovado' then 0
                            else t.resale + t.indication + t.unilevel1
                                 + t.unilevel2 + t.unilevel3
                                 + t.territory_monthly + t.territory_premium end,
    'territory', jsonb_build_object(
      'cities', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'city', mc.display_city, 'city_norm', mc.cidade_norm,
                 'sales_month', coalesce((select cms.sales from city_month_sales cms
                                           where cms.cidade_norm = mc.cidade_norm
                                             and cms.month = date_trunc('month', now())::date), 0),
                 'bonus_month', coalesce((select pm.bonus from pioneer_months pm
                                           where pm.pioneer_code = v_me.code
                                             and pm.cidade_norm = mc.cidade_norm
                                             and pm.month = date_trunc('month', now())::date), 0),
                 'total', coalesce((select sum(pm2.bonus) from pioneer_months pm2
                                     where pm2.pioneer_code = v_me.code
                                       and pm2.cidade_norm = mc.cidade_norm), 0),
                 'months_left', greatest(0, 12 - mc.months_elapsed),
                 'active', mc.months_elapsed < 12,
                 'premium', (mc.first_kit = 'Premium' and mc.first_payment_status = 'confirmado'),
                 'first_code', mc.first_code, 'first_name', mc.first_nome,
                 'first_created_at', mc.first_created_at)
               order by mc.display_city)
          from my_pioneer_cities mc
      ), '[]'::jsonb),
      'monthly_total', t.territory_monthly,
      'premium_total', t.territory_premium,
      'total', t.territory_monthly + t.territory_premium,
      'seal', t.territory_premium > 0,
      'my_city', (select jsonb_build_object(
                   'city', c.cidade, 'city_norm', c.cidade_norm,
                   'pioneer_code', p.pioneer_code, 'pioneer_name', p.pioneer_nome)
                    from public.consultants c
                    left join city_pioneer p on p.cidade_norm = c.cidade_norm
                   where c.id = v_me.id and c.cidade_norm is not null)
    ),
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
               'kit', m.kit, 'cidade', m.cidade, 'orders_count', m.orders_count,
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

grant execute on function public.office_summary() to authenticated;

notify pgrst, 'reload schema';

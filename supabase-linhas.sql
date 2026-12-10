-- Vivarth — sistema de 4 linhas numeradas (forma de qualificação mensal)
-- RODAR NO PAINEL SUPABASE (SQL Editor). Idempotente; pode rodar sozinho.
-- Base: supabase-pioneiro-cidade.sql (cidade + cashback por link de
-- 1%/5%/10% + território Pioneiro da Cidade) — este arquivo é autocontido
-- e pode rodar antes ou depois dele; nada muda em revenda, indicação,
-- unilevel, cashback, território, kits ou preços.
--
-- REGRA (decisão do dono, 2026-12-10 — ver sistema-4-linhas.md):
-- cada consultor tem exatamente 4 linhas numeradas (1, 2, 3, 4). A linha
-- é o tronco: cada indicado direto entra numa das 4 linhas do
-- patrocinador, e tudo que desce daquele direto pertence à mesma linha.
-- Uma linha pode ter quantas pessoas quiser — não é uma vaga única.
-- Sem patrocinador, a linha é 1.
--
-- LINHA ATIVA NO MÊS: o direto que encabeça a linha tem o kit pago E
-- pelo menos uma pessoa da linha fez a ativação do mês (200 PP no mês,
-- incluindo o PV do kit se confirmado no mês). Sem dado do mês, a
-- pessoa não conta como ativa — nada é inventado.
--
-- META DO MÊS (mostrada no Escritório): PP do mês (200) + PG do mês
-- (soma dos PP do mês da rede; 4 linhas ativas = no mínimo 800 PG no
-- mês) + linhas ativas (as que o nível exige: Estrela 2, Safira 3,
-- Diamante em diante 4). Ativo no mês = 200 PP (recebe os bônus do
-- mês). Qualificado no mês = ativo + linhas do nível ativas (só ele
-- conta como líder qualificado e só ele libera prêmios no mês).
-- O título nunca se perde — a meta do mês vale para bônus e prêmios.
--
-- TÍTULO (linhas): Estrela 2 · Safira 3 · Diamante 4 · Lenda 4 (2 com
-- Diamante Vivarth) · Imperial 4 (2 com Lenda) · Diamante Imperial 4
-- (2 com Imperial Vivarth) · Lenda Suprema 4 (2 com Diamante Imperial).
-- Linha qualificada (título) = alguém na linha já atingiu aquele nível
-- por pontos (PP próprio + PG da descendência). Para o prêmio, a Opção D
-- exige ainda que esse líder esteja ativo neste mês.
-- PML (30% por linha) continua só no volume do prêmio, do Lenda para
-- cima (Opção D) — título e meta do mês não têm PML.
--
-- O QUE ESTE ARQUIVO FAZ:
-- a. Coluna consultants.linha (1–4, com trava no banco) + backfill
--    (existentes ficam na Linha 1 — a colocação histórica não foi
--    registrada; o patrocinador corrige com move_direct_line).
-- b. create_consultant_profile ganha p_linha (opcional, no fim):
--    valida 1–4; sem valor, usa a LINHA MAIS CURTA do patrocinador
--    (menos pessoas no total; empate, menor número); sem patrocinador, 1.
-- c. Nova RPC sponsor_lines(p_code): as 4 linhas do patrocinador com o
--    nome do primeiro direto de cada uma e o TOTAL DE PESSOAS da linha —
--    alimenta o seletor de linha no cadastro (pública, como sponsor_by_code).
-- d. Nova RPC move_direct_line(p_direct_code, p_linha): só o próprio
--    patrocinador move os próprios diretos para outra linha (1–4).
-- e. office_summary() recriada com: 'linha' em cada pessoa da rede,
--    objeto 'linhas' (por linha: diretos, pessoas, PV, PG do mês, ativa
--    no mês, maior nível na linha), 'pg_month' e 'active_lines_month'.
--    NADA muda em território, cashback (1%/5%/10%) ou outras regras.
--
-- DEPOIS DE RODAR: conferir no Escritório de A (VIV721718, Premium,
-- rede de teste A→B→C): 'linhas' com a rede distribuída nas linhas e
-- 'active_lines_month' contando só linhas distintas (no máximo 4).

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

-- ---------------------------------------------------------------------
-- Coluna linha (1–4) + trava no banco + backfill
-- ---------------------------------------------------------------------
alter table public.consultants
  add column if not exists linha smallint;
-- Trava no banco: só Linha 1, 2, 3 ou 4.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'consultants_linha_check') then
    alter table public.consultants
      add constraint consultants_linha_check check (linha is null or (linha >= 1 and linha <= 4));
  end if;
end $$;
create index if not exists consultants_linha_idx on public.consultants (sponsor_id, linha);
-- Backfill: a colocação histórica não foi registrada (a linha vivia só
-- no mapa local do site), então quem já existe fica na Linha 1. O
-- patrocinador pode corrigir com move_direct_line (abaixo).
update public.consultants set linha = 1 where linha is null;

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
drop function if exists public.create_consultant_profile(text, text, text, date, text, text, text);
create or replace function public.create_consultant_profile(
  p_nome text,
  p_endereco text,
  p_cpf text,
  p_nascimento date,
  p_celular text,
  p_sponsor_code text default null,
  p_cidade text default null,
  p_linha int default null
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
  v_linha int;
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

  -- Linha (1–4): a escolhida no cadastro vale; sem ela, a LINHA MAIS
  -- CURTA do patrocinador (menos pessoas no total, contando diretos e
  -- descendentes; empate, menor número); sem patrocinador, Linha 1.
  if p_linha is not null then
    if p_linha < 1 or p_linha > 4 then
      raise exception 'Linha inválida. Escolha a Linha 1, 2, 3 ou 4.' using errcode = '22023';
    end if;
    v_linha := p_linha;
  elsif v_sponsor_id is not null then
    with recursive network as (
      select c.id, coalesce(c.linha, 1) as linha
        from public.consultants c
       where c.sponsor_id = v_sponsor_id and c.code is not null
      union all
      select c.id, n.linha
        from public.consultants c
        join network n on c.sponsor_id = n.id
       where c.code is not null
    )
    select g.n into v_linha
      from generate_series(1, 4) g(n)
      left join network nw on nw.linha = g.n
     group by g.n
     order by count(nw.id), g.n
     limit 1;
    v_linha := coalesce(v_linha, 1);
  else
    v_linha := 1;
  end if;

  insert into public.consultants
    (auth_user_id, cpf, nome, endereco, nascimento, celular, email,
     sponsor_code, sponsor_id, cidade, linha)
  values
    (v_uid, v_cpf, trim(p_nome), nullif(trim(coalesce(p_endereco, '')), ''),
     p_nascimento, nullif(trim(coalesce(p_celular, '')), ''), v_email,
     v_sponsor_code, v_sponsor_id, nullif(trim(coalesce(p_cidade, '')), ''),
     v_linha)
  returning * into v_row;

  return to_jsonb(v_row);
end;
$$;

grant execute on function public.create_consultant_profile(text, text, text, date, text, text, text, int) to authenticated;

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
-- RPC: as 4 linhas de um patrocinador, com o nome do primeiro direto
-- de cada linha e o TOTAL DE PESSOAS da linha (direto + descendentes) —
-- alimenta o seletor de linha no cadastro e a regra da linha mais curta.
-- Pública, como sponsor_by_code: a página de cadastro é aberta.
-- ---------------------------------------------------------------------
create or replace function public.sponsor_lines(p_code text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  with recursive members as (
    -- Diretos do patrocinador: a linha é a própria.
    select c.id, c.code, c.nome, c.created_at, coalesce(c.linha, 1) as linha
      from public.consultants c
     where c.sponsor_code = upper(trim(p_code))
       and c.code is not null
    union all
    -- Abaixo: herda a linha do pai.
    select c.id, c.code, c.nome, c.created_at, m.linha
      from public.consultants c
      join members m on c.sponsor_id = m.id
     where c.code is not null
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'linha', g.n,
           'count', coalesce(d.cnt, 0),
           'first_name', d.first_nome,
           'first_code', d.first_code)
         order by g.n), '[]'::jsonb)
    from generate_series(1, 4) g(n)
    left join lateral (
      select count(*) as cnt,
             (array_agg(m.nome order by m.created_at))[1] as first_nome,
             (array_agg(m.code order by m.created_at))[1] as first_code
        from members m
       where m.linha = g.n
    ) d on true;
$$;

grant execute on function public.sponsor_lines(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- RPC: o patrocinador move um direto dele para outra linha (1–4).
-- Só o próprio patrocinador move os próprios diretos. A linha não muda
-- sozinha e não muda o patrocinador de ninguém — só o tronco.
-- ---------------------------------------------------------------------
create or replace function public.move_direct_line(p_direct_code text, p_linha int)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_me public.consultants;
  v_row public.consultants;
begin
  if p_linha is null or p_linha < 1 or p_linha > 4 then
    raise exception 'Linha inválida. Escolha a Linha 1, 2, 3 ou 4.' using errcode = '22023';
  end if;
  select * into v_me from public.consultants where auth_user_id = auth.uid();
  if v_me.id is null then
    raise exception 'Cadastro não encontrado. Faça login com o e-mail do cadastro.'
      using errcode = '28000';
  end if;
  update public.consultants
     set linha = p_linha
   where code = upper(trim(p_direct_code))
     and sponsor_id = v_me.id
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Direto não encontrado ou não é seu indicado direto.' using errcode = '28000';
  end if;
  return to_jsonb(v_row);
end;
$$;

grant execute on function public.move_direct_line(text, int) to authenticated;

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
-- Acréscimos deste arquivo: Pioneiro da Cidade + 4 linhas (ver topo).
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
    -- Linha de cada membro = a linha do direto-raiz dele (nível 1):
    -- no nível 1 é a própria linha; abaixo, herda a do pai.
    select c.id, c.code, c.nome, c.email, c.celular, c.sponsor_code, c.sponsor_id,
           coalesce(c.linha, 1) as linha, c.kit,
           c.cidade, c.payment_status, c.payment_confirmed_at, c.created_at, 1 as level
      from public.consultants c
     where c.sponsor_id = v_me.id and c.code is not null
    union all
    select c.id, c.code, c.nome, c.email, c.celular, c.sponsor_code, c.sponsor_id,
           coalesce(n.linha, 1) as linha, c.kit,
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
    select n.id, n.code, n.nome, n.email, n.celular, n.sponsor_code, n.linha, n.kit, n.cidade, n.level, n.created_at,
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
     group by n.id, n.code, n.nome, n.email, n.celular, n.sponsor_code, n.linha, n.kit, n.cidade, n.level,
              n.created_at, n.payment_status, n.payment_confirmed_at
  ),
  -- ---- 4 linhas numeradas -------------------------------------------
  -- Descendência de cada membro, para o PG da subárvore dele (base do
  -- nível por pontos: PP próprio + PG da descendência).
  desc_map as (
    select id as ancestor_id, id as descendant_id from network
    union all
    select d.ancestor_id, n.id
      from desc_map d
      join network n on n.sponsor_id = d.descendant_id
  ),
  member_pg as (
    select d.ancestor_id as id, coalesce(sum(ms.pv), 0) as pg
      from desc_map d
      join member_sales ms on ms.id = d.descendant_id
     where d.descendant_id <> d.ancestor_id
     group by d.ancestor_id
  ),
  -- Nível por pontos de cada membro da rede (PP próprio + PG da
  -- descendência), nos mesmos cortes da escada do site. Sem exigir as
  -- linhas dele: aqui a pergunta é só "alguém nesta linha já chegou a
  -- este nível?".
  member_level as (
    select ms.id, ms.code, ms.linha,
           (select max(lv.idx)
              from (values (0, 0, 0), (1, 300, 0), (2, 1099, 0),
                           (3, 200, 5000), (4, 200, 15000), (5, 200, 50000),
                           (6, 600, 100000), (7, 600, 200000),
                           (8, 600, 500000), (9, 600, 1000000)) as lv(idx, pp, pg)
             where ms.pv >= lv.pp and coalesce(mp.pg, 0) >= lv.pg) as level_idx
      from member_sales ms
      left join member_pg mp on mp.id = ms.id
  ),
  -- Estatísticas das 4 linhas: diretos, pessoas, PV acumulado, PG do
  -- mês, ativa no mês (direto com kit pago + alguém na linha com 200 PP
  -- no mês) e maior nível na linha (acumulado e ativo no mês).
  line_rows as (
    select g.n as linha,
           (select count(*) from member_sales m
             where m.linha = g.n and m.level = 1) as directs_count,
           (select count(*) from member_sales m where m.linha = g.n) as people,
           coalesce((select sum(m.pv) from member_sales m where m.linha = g.n), 0) as pv,
           coalesce((select sum(m.month_pv) from member_sales m where m.linha = g.n), 0) as pg_month,
           exists (select 1 from member_sales m
                    where m.linha = g.n and m.level = 1
                      and m.payment_status = 'confirmado')
             and exists (select 1 from member_sales m
                          where m.linha = g.n and m.month_pv >= 200) as active,
           exists (select 1 from member_sales m
                    where m.linha = g.n and m.level = 1
                      and m.payment_status = 'confirmado') as built,
           coalesce((select max(ml.level_idx) from member_level ml
                      where ml.linha = g.n), 0) as max_level_idx,
           coalesce((select max(ml.level_idx) from member_level ml
                      join member_sales m on m.id = ml.id
                     where ml.linha = g.n and m.month_pv >= 200), 0) as max_level_active_idx,
           (select jsonb_agg(jsonb_build_object(
                      'code', m.code, 'nome', m.nome, 'kit', m.kit,
                      'payment_status', m.payment_status)
                    order by m.created_at)
              from member_sales m where m.linha = g.n and m.level = 1) as directs
      from generate_series(1, 4) g(n)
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
    select m.month::timestamptz, 'territorio', 0, 0, m.bonus,
           'Bônus de território — 1% das vendas de ' || m.display_city || ' em ' || to_char(m.month, 'MM/YYYY')
      from pioneer_months m
     where m.pioneer_code = v_me.code and m.bonus > 0
    union all
    select coalesce(p.first_payment_confirmed_at, p.first_created_at), 'territorio', 0, 0, 500,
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
    'linhas', jsonb_build_object(
      'built_lines', (select count(*) from line_rows where built),
      'active_lines', (select count(*) from line_rows where active),
      'pg_month', (select coalesce(sum(pg_month), 0) from line_rows),
      'lines', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'linha', lr.linha, 'directs', coalesce(lr.directs, '[]'::jsonb),
                 'people', lr.people, 'pv', lr.pv, 'pg_month', lr.pg_month,
                 'active', lr.active, 'built', lr.built,
                 'max_level_idx', lr.max_level_idx,
                 'max_level_active_idx', lr.max_level_active_idx)
               order by lr.linha)
          from line_rows lr
      ), '[]'::jsonb)
    ),
    'pg_month', (select coalesce(sum(pg_month), 0) from line_rows),
    'active_lines_month', (select count(*) from line_rows where active),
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
               'sponsor_code', m.sponsor_code, 'level', m.level, 'linha', m.linha,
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

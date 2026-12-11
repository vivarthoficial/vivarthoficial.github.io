-- Vivarth — Configurações do site ("Meu site") + cadastro completo
-- de produto (SKU, peso, dimensões, estoque) — 11/12/2026.
-- RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth), DEPOIS de
-- supabase/seguranca.sql e supabase/produtos.sql. Idempotente:
-- pode rodar de novo sem apagar nada.
--
-- O que este arquivo faz:
-- 1. Tabela site_settings: textos/banner/WhatsApp/frete grátis que o
--    dono edita na aba "Meu site" do Painel do Dono (#/admin), sem
--    republicar o site. Leitura pública pela RPC
--    public_site_settings(); escrita só do dono, pela RPC
--    admin_set_site_settings() (confere is_vivarth_admin()).
--    Sem este SQL, o site usa os valores atuais do código (fallback).
-- 2. Produtos completos estilo Mercado Livre/Shopee: colunas sku
--    (referência), weight_g (peso em gramas), height_cm/width_cm/
--    length_cm (dimensões da embalagem) — prontas para a cotação do
--    Melhor Envio depois — e stock (estoque). A RPC
--    admin_upsert_product() é atualizada para gravar esses campos.
-- 3. Baixa automática de estoque: quando um pedido muda para
--    status='pago' (Pix ou cartão confirmados), um gatilho desconta
--    as quantidades dos itens do estoque, uma única vez por pedido
--    (tabela stock_moves). Produto com estoque 0 aparece como
--    "Esgotado" na loja. Estoque vazio (null) = sem controle, vende
--    normalmente. O gatilho nunca trava a confirmação do pagamento:
--    qualquer erro interno é ignorado (o pagamento confirma igual).

-- ===== 1. Configurações do site =====
create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.site_settings enable row level security;
revoke all on public.site_settings from anon, authenticated;
grant select, insert, update, delete on public.site_settings to service_role;

-- Leitura pública: devolve um objeto {chave: valor, ...}.
create or replace function public.public_site_settings()
returns jsonb
language sql
security definer
set search_path = public
stable
as $func$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
    from public.site_settings;
$func$;
revoke all on function public.public_site_settings() from public;
grant execute on function public.public_site_settings() to anon, authenticated;

-- Escrita só do dono: recebe o objeto inteiro e grava as chaves
-- conhecidas (lista branca — nada além disso entra na tabela).
create or replace function public.admin_set_site_settings(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_key text;
  v_allowed text[] := array[
    'banner_image','banner_title','banner_subtitle',
    'home_heading','home_intro','whatsapp_number',
    'free_shipping_min','topbar_text'
  ];
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'configurações inválidas';
  end if;
  foreach v_key in array v_allowed loop
    if p ? v_key then
      if length(coalesce(p->>v_key,'')) > 400000 then
        raise exception 'valor muito grande em %', v_key;
      end if;
      insert into public.site_settings (key, value, updated_at)
      values (v_key, p->v_key, now())
      on conflict (key) do update
        set value = excluded.value, updated_at = now();
    end if;
  end loop;
  return public.public_site_settings();
end;
$func$;
revoke all on function public.admin_set_site_settings(jsonb) from public, anon;
grant execute on function public.admin_set_site_settings(jsonb) to authenticated;

-- ===== 2. Produto completo: SKU, peso, dimensões =====
alter table public.products add column if not exists sku text;
alter table public.products add column if not exists weight_g int;
alter table public.products add column if not exists height_cm numeric(8,2);
alter table public.products add column if not exists width_cm numeric(8,2);
alter table public.products add column if not exists length_cm numeric(8,2);

-- admin_upsert_product atualizado com os campos novos (mesma
-- assinatura; substitui a versão de supabase/produtos.sql).
create or replace function public.admin_upsert_product(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare v_id text; v_row public.products;
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  v_id := lower(regexp_replace(trim(coalesce(p->>'id','')), '[^a-zA-Z0-9-]+', '-', 'g'));
  if v_id = '' or length(v_id) > 60 then raise exception 'id inválido'; end if;
  if coalesce(trim(p->>'name'),'') = '' then raise exception 'nome obrigatório'; end if;
  if (p->>'price') is not null and (p->>'price')::numeric < 0 then raise exception 'preço inválido'; end if;
  if (p->>'stock') is not null and ((p->>'stock')::int < 0 or (p->>'stock')::int > 1000000) then
    raise exception 'estoque inválido';
  end if;
  if (p->>'weight_g') is not null and ((p->>'weight_g')::int < 0 or (p->>'weight_g')::int > 1000000) then
    raise exception 'peso inválido';
  end if;
  if length(coalesce(p->>'image','')) > 400000 then raise exception 'foto muito grande: reduza a imagem'; end if;
  insert into public.products
    (id,name,description,price,consult_price,pv,category,image,stock,active,sort_order,extra,
     sku,weight_g,height_cm,width_cm,length_cm)
  values
    (v_id,
     trim(p->>'name'),
     coalesce(p->>'description',''),
     (p->>'price')::numeric,
     (p->>'consult_price')::numeric,
     (p->>'pv')::numeric,
     coalesce(nullif(trim(p->>'category'),''),'Perfumes'),
     nullif(p->>'image',''),
     (p->>'stock')::int,
     coalesce((p->>'active')::boolean,true),
     coalesce((p->>'sort_order')::int,0),
     coalesce(p->'extra','{}'::jsonb),
     nullif(trim(coalesce(p->>'sku','')),''),
     (p->>'weight_g')::int,
     (p->>'height_cm')::numeric,
     (p->>'width_cm')::numeric,
     (p->>'length_cm')::numeric)
  on conflict (id) do update set
    name = excluded.name,
    description = excluded.description,
    price = excluded.price,
    consult_price = excluded.consult_price,
    pv = excluded.pv,
    category = excluded.category,
    image = excluded.image,
    stock = excluded.stock,
    active = excluded.active,
    sort_order = excluded.sort_order,
    extra = excluded.extra,
    sku = excluded.sku,
    weight_g = excluded.weight_g,
    height_cm = excluded.height_cm,
    width_cm = excluded.width_cm,
    length_cm = excluded.length_cm,
    deleted_at = null,
    updated_at = now()
  returning * into v_row;
  return to_jsonb(v_row);
end;
$func$;
revoke all on function public.admin_upsert_product(jsonb) from public, anon;
grant execute on function public.admin_upsert_product(jsonb) to authenticated;

-- ===== 3. Baixa automática de estoque no pedido pago =====
create table if not exists public.stock_moves (
  id bigint generated always as identity primary key,
  order_no text not null,
  product_id text not null,
  qty int not null,
  created_at timestamptz not null default now(),
  unique (order_no, product_id)
);
alter table public.stock_moves enable row level security;
revoke all on public.stock_moves from anon, authenticated;
grant select, insert, update, delete on public.stock_moves to service_role;

create or replace function public.decrement_stock_on_paid()
returns trigger
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_item jsonb;
  v_pid text;
  v_qty int;
begin
  begin
    if new.status = 'pago' and coalesce(old.status,'') <> 'pago'
       and new.items is not null and jsonb_typeof(new.items) = 'array' then
      for v_item in select * from jsonb_array_elements(new.items) loop
        v_pid := v_item->>'id';
        v_qty := coalesce((v_item->>'qty')::int, 0);
        if v_pid is not null and v_qty > 0 then
          insert into public.stock_moves (order_no, product_id, qty)
          values (new.order_no, v_pid, v_qty)
          on conflict (order_no, product_id) do nothing;
          if found then
            update public.products
               set stock = greatest(0, stock - v_qty),
                   updated_at = now()
             where id = v_pid and stock is not null;
          end if;
        end if;
      end loop;
    end if;
  exception when others then
    -- Nunca travar a confirmação do pagamento por causa do estoque.
    null;
  end;
  return new;
end;
$func$;

drop trigger if exists trg_decrement_stock_on_paid on public.orders;
create trigger trg_decrement_stock_on_paid
  after update of status on public.orders
  for each row
  execute function public.decrement_stock_on_paid();

notify pgrst, 'reload schema';

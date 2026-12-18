-- LiveLoja — base: usuários/papéis, lojas, produtos, lives, pedidos, métricas
-- Rodar PRIMEIRO, uma vez, no SQL Editor do projeto Supabase da LiveLoja,
-- antes dos outros SQLs desta pasta (ver ordem no README da liveloja).
-- Segurança: RLS ligado em tudo. Leitura pública só do que é vitrine
-- (loja/produto/live ativa). Escrita só do dono da conta (auth.uid()).
-- Pedido e métrica financeira só o backend grava (service_role / função
-- segura depois do pagamento confirmado pelo gateway) — nunca a página
-- pública com a chave anon. Nenhuma chave secreta vai para o site.
-- Valores em centavos (inteiro) para não ter erro de float.

create extension if not exists pgcrypto;

-- Perfil e papel de cada conta (comprador, loja, afiliado, dono)
create table if not exists public.profiles (
  user_id uuid primary key,               -- auth.users
  created_at timestamptz not null default now(),
  nome text not null,
  email text not null unique,
  telefone text,
  nascimento date,                         -- conferir 18+ para vender/afiliar
  papel text not null default 'comprador'
    check (papel in ('comprador','loja','afiliado','dono')),
  status text not null default 'ativo'
    check (status in ('ativo','em-analise','suspenso','apagado')),
  cidade text, uf text                     -- localização OPCIONAL (alcance)
);

create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  owner_id uuid not null references public.profiles(user_id),
  nome text not null,
  categoria text not null,
  subcategoria text,
  bio text,
  logo_url text,
  tipo_pessoa text not null default 'pf' check (tipo_pessoa in ('pf','pj')),
  status text not null default 'em-analise'
    check (status in ('em-analise','aprovada','suspensa')),
  aceita_afiliados boolean not null default false,
  -- comissão do afiliado é definida pela loja; a da plataforma está
  -- A DEFINIR e só vale depois de anunciada (não inventar percentual)
  pct_afiliado numeric(5,2) check (pct_afiliado between 0 and 50)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  store_id uuid not null references public.stores(id) on delete cascade,
  nome text not null,
  descricao text,
  preco_centavos integer not null check (preco_centavos > 0),
  estoque integer check (estoque is null or estoque >= 0),
  peso_gramas integer check (peso_gramas is null or peso_gramas > 0),
  foto_url text,
  ativo boolean not null default true,
  liberado_afiliados boolean not null default false
);

create table if not exists public.lives (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  store_id uuid references public.stores(id),
  affiliate_id uuid,                       -- live de afiliado (sem estoque)
  titulo text not null,
  alcance text not null default 'brasil'
    check (alcance in ('cidade','estado','brasil')),
  cidade text, uf text,
  status text not null default 'agendada'
    check (status in ('agendada','ao-vivo','encerrada','cancelada')),
  comeca_em timestamptz,
  encerrada_em timestamptz,
  pico_espectadores integer not null default 0,
  coracoes integer not null default 0,
  comentarios integer not null default 0
);

-- Pedido de verdade: só nasce depois do pagamento confirmado pelo
-- gateway (webhook no backend). Sem gateway, nenhum pedido é criado.
create table if not exists public.orders (
  id text primary key,                     -- nº do pedido, ex.: LL-1001
  created_at timestamptz not null default now(),
  buyer_id uuid not null references public.profiles(user_id),
  store_id uuid not null references public.stores(id),
  affiliate_id uuid,
  live_id uuid references public.lives(id),
  produto_id uuid references public.products(id),
  produto_nome text not null,
  total_centavos integer not null check (total_centavos > 0),
  frete_centavos integer not null default 0 check (frete_centavos >= 0),
  cupom text,
  status text not null default 'aguardando-pagamento'
    check (status in ('aguardando-pagamento','pago-retido','enviado',
                      'entregue','liberado','cancelado','estornado')),
  pago_em timestamptz,
  enviado_em timestamptz,
  entregue_em timestamptz,
  liberado_em timestamptz                  -- regra: 7 dias após a entrega
);

-- Métricas do painel (eventos agregados, sem dado pessoal desnecessário)
create table if not exists public.live_metrics (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  live_id uuid references public.lives(id) on delete cascade,
  store_id uuid references public.stores(id),
  tipo text not null check (tipo in ('espectador','coracao','comentario',
                                     'clique-produto','venda','presente')),
  valor_centavos integer,
  cidade text, uf text
);

alter table public.profiles enable row level security;
alter table public.stores enable row level security;
alter table public.products enable row level security;
alter table public.lives enable row level security;
alter table public.orders enable row level security;
alter table public.live_metrics enable row level security;

-- Perfil: cada um lê/edita só o seu
drop policy if exists "perfil proprio" on public.profiles;
create policy "perfil proprio" on public.profiles
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Loja/produto/live: vitrine pública lê; dono escreve
drop policy if exists "lojas leitura publica" on public.stores;
create policy "lojas leitura publica" on public.stores
  for select using (status = 'aprovada' or auth.uid() = owner_id);
drop policy if exists "lojas dono escreve" on public.stores;
create policy "lojas dono escreve" on public.stores
  for insert with check (auth.uid() = owner_id);
drop policy if exists "lojas dono edita" on public.stores;
create policy "lojas dono edita" on public.stores
  for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "produtos leitura publica" on public.products;
create policy "produtos leitura publica" on public.products
  for select using (ativo);
drop policy if exists "produtos dono escreve" on public.products;
create policy "produtos dono escreve" on public.products
  for all using (exists (select 1 from public.stores s
                          where s.id = store_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from public.stores s
                          where s.id = store_id and s.owner_id = auth.uid()));

drop policy if exists "lives leitura publica" on public.lives;
create policy "lives leitura publica" on public.lives
  for select using (status in ('agendada','ao-vivo'));
drop policy if exists "lives dono escreve" on public.lives;
create policy "lives dono escreve" on public.lives
  for all using (exists (select 1 from public.stores s
                          where s.id = store_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from public.stores s
                          where s.id = store_id and s.owner_id = auth.uid()));

-- Pedido: comprador e loja leem os seus; escrita só backend (sem policy
-- de insert/update para anon/authenticated = só service_role grava)
drop policy if exists "pedidos envolvidos leem" on public.orders;
create policy "pedidos envolvidos leem" on public.orders
  for select using (auth.uid() = buyer_id or exists (
    select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));

-- Métricas: loja lê as suas; escrita só backend
drop policy if exists "metricas loja le" on public.live_metrics;
create policy "metricas loja le" on public.live_metrics
  for select using (exists (select 1 from public.stores s
                             where s.id = store_id and s.owner_id = auth.uid()));

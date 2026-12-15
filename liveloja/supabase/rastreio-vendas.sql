-- LiveLoja — rastreio de vendas, afiliados e comissões
-- Rodar uma vez no SQL Editor do projeto Supabase GRATUITO da LiveLoja,
-- junto de verificacao-vendedores.sql (usa public.is_liveloja_admin()).
-- Segurança: RLS ligado e SEM políticas públicas de leitura/escrita.
-- Quem grava pedido/comissão é o backend (service_role / função segura
-- depois do pagamento confirmado pelo gateway) — nunca a página pública
-- com a chave anon. Só o dono lê pela API. Nada de documento/foto aqui.

create table if not exists public.affiliate_profiles (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid not null unique,            -- auth.users do afiliado
  nome text not null,
  foto_url text,                            -- bucket privado/assinado
  bio text,
  instagram text, tiktok text, youtube text, whatsapp text,
  codigo_indicacao text not null unique,
  status text not null default 'pendente'
    check (status in ('pendente','aprovado','suspenso'))
);

create table if not exists public.store_affiliate_settings (
  store_id text primary key,
  aceita_afiliados boolean not null default false,
  -- comissão BAIXA do afiliado; a maior parte fica com a loja
  pct_afiliado numeric(5,2) not null default 10
    check (pct_afiliado between 0 and 15),
  pct_plataforma numeric(5,2) not null default 5
    check (pct_plataforma between 0 and 20),
  updated_at timestamptz not null default now()
);

create table if not exists public.affiliate_products (
  affiliate_id uuid not null references public.affiliate_profiles(id) on delete cascade,
  store_id text not null,
  product_id text not null,
  tem_produto boolean not null default false,  -- amostra na mão ou apresentação pela loja
  created_at timestamptz not null default now(),
  primary key (affiliate_id, store_id, product_id)
);

create table if not exists public.followers (
  follower_user_id uuid not null,
  alvo_tipo text not null check (alvo_tipo in ('loja','afiliado')),
  alvo_id text not null,
  created_at timestamptz not null default now(),
  primary key (follower_user_id, alvo_tipo, alvo_id)
);

-- Um registro por venda: quem vendeu, qual afiliado, indicação e a
-- divisão do dinheiro. Valores em centavos para não ter erro de float.
create table if not exists public.sales_ledger (
  id text primary key,                      -- nº do pedido, ex.: LL-1001
  created_at timestamptz not null default now(),
  produto_id text not null,
  produto_nome text not null,
  loja_id text not null,
  loja_nome text not null,
  afiliado_id uuid references public.affiliate_profiles(id),
  afiliado_nome text,
  indicacao_codigo text,
  pagamento text,
  total_centavos bigint not null check (total_centavos >= 0),
  loja_centavos bigint not null check (loja_centavos >= 0),
  afiliado_centavos bigint not null default 0 check (afiliado_centavos >= 0),
  plataforma_centavos bigint not null default 0 check (plataforma_centavos >= 0),
  indicacao_centavos bigint not null default 0 check (indicacao_centavos >= 0),
  pct_afiliado numeric(5,2) not null default 0,
  pct_plataforma numeric(5,2) not null default 5,
  pct_indicacao numeric(5,2) not null default 0,
  status text not null default 'aguardando_envio'
    check (status in ('aguardando_envio','enviado','entregue','liberado','estornado','cancelado')),
  liberado_em timestamptz,
  constraint divisao_fecha check (
    loja_centavos + afiliado_centavos + plataforma_centavos + indicacao_centavos = total_centavos
  )
);

create index if not exists sales_ledger_loja_idx on public.sales_ledger (loja_id, created_at desc);
create index if not exists sales_ledger_afiliado_idx on public.sales_ledger (afiliado_id, created_at desc);

alter table public.affiliate_profiles enable row level security;
alter table public.store_affiliate_settings enable row level security;
alter table public.affiliate_products enable row level security;
alter table public.followers enable row level security;
alter table public.sales_ledger enable row level security;

-- Só o dono lê o registro pela API; escrita é do backend (service_role
-- ignora RLS). Afiliado/loja leem o próprio extrato por função segura
-- do backend, nunca direto com a chave pública.
drop policy if exists "dono le registro de vendas" on public.sales_ledger;
create policy "dono le registro de vendas"
  on public.sales_ledger for select
  to authenticated
  using (public.is_liveloja_admin());

drop policy if exists "dono le perfis de afiliados" on public.affiliate_profiles;
create policy "dono le perfis de afiliados"
  on public.affiliate_profiles for select
  to authenticated
  using (public.is_liveloja_admin());

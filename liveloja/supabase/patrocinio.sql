-- LiveLoja: patrocinado (loja paga para ficar na frente)
-- Planos e valores são definidos pelo dono; nenhum preço é
-- inventado aqui (preco_centavos pode ficar nulo = a definir).
-- A cobrança só entra junto com o pagamento oficial: campanha
-- só fica "ativa" depois do pagamento confirmado pelo backend.

create table if not exists public.patrocinio_planos (
  id text primary key,
  nome text not null,
  escopo text not null check (escopo in ('loja','live','tudo')),
  descricao text not null default '',
  preco_centavos integer check (preco_centavos is null or preco_centavos >= 0),
  ativo boolean not null default true,
  atualizado_em timestamptz not null default now()
);

insert into public.patrocinio_planos (id, nome, escopo, descricao, preco_centavos)
values
  ('essencial','Essencial','loja','Loja na frente na busca, nas categorias e em Lojas para comprar.',null),
  ('destaque','Destaque','live','Live na frente no feed, na busca e na categoria dela.',null),
  ('topo','Topo total','tudo','Loja e live na frente em tudo.',null)
on conflict (id) do nothing;

create table if not exists public.patrocinios (
  id uuid primary key default gen_random_uuid(),
  loja_id text not null,
  plano_id text not null references public.patrocinio_planos(id),
  escopo text not null check (escopo in ('loja','live','tudo')),
  preco_centavos integer check (preco_centavos is null or preco_centavos >= 0),
  dias integer not null check (dias > 0),
  inicio timestamptz not null default now(),
  fim timestamptz not null,
  pausado_em timestamptz,
  status text not null default 'aguardando_pagamento'
    check (status in ('aguardando_pagamento','ativo','pausado','encerrado')),
  pagamento_id text,
  impressoes bigint not null default 0,
  cliques bigint not null default 0,
  criado_em timestamptz not null default now()
);

create index if not exists patrocinios_ativos_idx
  on public.patrocinios (status, fim);

alter table public.patrocinio_planos enable row level security;
alter table public.patrocinios enable row level security;

-- Leitura pública só do necessário para ordenar e mostrar o selo
-- "Patrocinado": planos ativos e campanhas ativas dentro do prazo.
drop policy if exists patrocinio_planos_leitura on public.patrocinio_planos;
create policy patrocinio_planos_leitura on public.patrocinio_planos
  for select using (ativo);

drop policy if exists patrocinios_leitura_ativos on public.patrocinios;
create policy patrocinios_leitura_ativos on public.patrocinios
  for select using (status = 'ativo' and fim > now());

-- Escrita (criar, ativar após pagamento, pausar, contar
-- impressões/cliques) só pelo backend com service_role, nunca
-- direto do aplicativo.
revoke insert, update, delete on public.patrocinio_planos from anon, authenticated;
revoke insert, update, delete on public.patrocinios from anon, authenticated;

-- Vivarth — banco de dados gratuito (Supabase, plano Free)
-- Rode este arquivo no SQL Editor do Supabase.
-- Tabelas: consultants, promoters, job_applications, orders.
-- Sem RLS restritiva aqui: ative Row Level Security e políticas
-- antes de usar em produção. Nunca exponha a service_role key no site.

create table if not exists consultants (
  id bigint generated always as identity primary key,
  cpf text,
  nome text not null,
  nascimento date,
  celular text,
  email text,
  indicador text,
  created_at timestamptz default now()
);

create table if not exists promoters (
  id bigint generated always as identity primary key,
  nome text not null,
  celular text,
  endereco text,
  facebook text,
  instagram text,
  tiktok text,
  kwai text,
  status text default 'novo',
  created_at timestamptz default now()
);

create table if not exists job_applications (
  id bigint generated always as identity primary key,
  nome text not null,
  nascimento date,
  celular text,
  email text,
  curriculo_nome text,
  created_at timestamptz default now()
);

create table if not exists orders (
  id bigint generated always as identity primary key,
  customer_name text,
  address text,
  payment text,
  total numeric(10,2),
  items jsonb,
  status text default 'simulado',
  created_at timestamptz default now()
);

-- Pontos e comissões (para o backend real, a calcular no servidor):
-- PV é travado no preço público. Ex.: Body Splash 30 PV, Vivarth Gold 60 PV.
-- Revenda 50%, indicação 10% do kit, unilevel 5% / 3% / 2% em 3 níveis.
-- Fechamento dia 30; pagamento da empresa entre os dias 5 e 15.
create table if not exists points_ledger (
  id bigint generated always as identity primary key,
  consultant_id bigint references consultants(id),
  order_id bigint references orders(id),
  pv integer not null default 0,
  kind text, -- 'PP' pessoal ou 'PG' grupo
  created_at timestamptz default now()
);

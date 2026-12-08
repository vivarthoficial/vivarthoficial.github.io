-- Vivarth — banco de dados gratuito (Supabase, plano Free)
-- Rode este arquivo no SQL Editor do Supabase.
-- Tabelas: consultants, promoters, job_applications, orders, points_ledger.
-- Sem RLS restritiva aqui: ative Row Level Security e políticas
-- antes de usar em produção. Nunca exponha a service_role key no site.
-- Em produção, use Supabase Auth para login; não guarde senha em texto
-- nem hash fraco. A coluna password_hash abaixo é só para a demonstração
-- estática; troque por Auth antes de liberar o site.

create table if not exists consultants (
  id bigint generated always as identity primary key,
  code text unique, -- código Vivarth, ex.: VIV1001
  cpf text,
  nome text not null,
  nascimento date,
  celular text,
  email text,
  password_hash text,
  sponsor_code text, -- código do consultor que indicou (padrinho)
  docs_status text default 'pendente',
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
  consultant_code text, -- código Vivarth de quem comprou (para PP e rede)
  status text default 'simulado',
  created_at timestamptz default now()
);

-- Pontos e comissões (para o backend real, a calcular no servidor):
-- PV é travado no preço público. Ex.: Body Splash 30 PV, Vivarth Gold 60 PV.
-- Revenda 50%, indicação 10% do primeiro pedido do indicado,
-- unilevel 5% / 3% / 2% em 3 níveis.
-- Fechamento dia 30; pagamento da empresa entre os dias 5 e 15.
create table if not exists points_ledger (
  id bigint generated always as identity primary key,
  consultant_id bigint references consultants(id),
  order_id bigint references orders(id),
  pv integer not null default 0,
  kind text, -- 'PP' pessoal ou 'PG' grupo
  created_at timestamptz default now()
);

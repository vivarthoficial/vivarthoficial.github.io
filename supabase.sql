-- Vivarth — banco de dados gratuito (Supabase, plano Free)
-- Rode este arquivo no SQL Editor do Supabase.
-- Tabelas: consultants, promoters, job_applications, orders, points_ledger.
-- Fluxo do consultor: cadastro (pendente) -> escolha do kit -> pagamento
-- (simulado por enquanto) -> aprovação dos documentos pelo dono -> ID emitido
-- e Escritório Virtual liberado. Nada é aprovado automaticamente.
-- Os comandos ALTER TABLE no final acrescentam as colunas novas em bancos
-- já criados com a versão anterior deste arquivo, sem apagar os dados.
-- Sem RLS restritiva aqui: ative Row Level Security e políticas
-- antes de usar em produção. Nunca exponha a service_role key no site.
-- Em produção, use Supabase Auth para login; não guarde senha em texto
-- nem hash fraco. A coluna password_hash abaixo é só para a demonstração
-- estática; troque por Auth antes de liberar o site.
-- Fotos de documentos: na versão final, vão para o Supabase Storage
-- (bucket a criar) e o banco guarda só a URL em doc_photo_url / face_photo_url.

create table if not exists consultants (
  id bigint generated always as identity primary key,
  code text unique, -- código Vivarth, ex.: VIV1001. Só é criado quando os documentos são aprovados E o pagamento do kit é confirmado.
  cpf text,
  nome text not null,
  endereco text,
  nascimento date,
  celular text,
  email text,
  password_hash text,
  sponsor_code text, -- código do consultor que indicou (padrinho)
  kit text, -- Básico, Intermediário ou Premium (valores a atualizar)
  status text default 'pendente', -- pendente | aprovado | rejeitado. Nada é aprovado automaticamente.
  docs_status text default 'em análise', -- em análise | aprovado | rejeitado
  payment_status text default 'aguardando kit', -- aguardando kit | aguardando pagamento | confirmado (simulado por enquanto)
  payment_method text, -- Pix ou Cartão de crédito (simulado por enquanto)
  doc_photo_url text, -- link da foto do documento no Supabase Storage
  face_photo_url text, -- link da foto do rosto no Supabase Storage
  rejection_reason text,
  approved_at timestamptz,
  payment_confirmed_at timestamptz,
  id_issued_at timestamptz,
  created_at timestamptz default now()
);

-- Colunas novas para bancos já criados com a versão anterior deste arquivo:
alter table consultants add column if not exists endereco text;
alter table consultants add column if not exists kit text;
alter table consultants add column if not exists status text default 'pendente';
alter table consultants add column if not exists docs_status text default 'em análise';
alter table consultants add column if not exists payment_status text default 'aguardando kit';
alter table consultants add column if not exists payment_method text;
alter table consultants add column if not exists doc_photo_url text;
alter table consultants add column if not exists face_photo_url text;
alter table consultants add column if not exists rejection_reason text;
alter table consultants add column if not exists approved_at timestamptz;
alter table consultants add column if not exists payment_confirmed_at timestamptz;
alter table consultants add column if not exists id_issued_at timestamptz;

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

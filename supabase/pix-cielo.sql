// Vivarth — Pix Cielo: rastrear a cobrança Pix (Cielo2) por pedido e
// por kit. Arquivo separado de card-charges.sql (não mexer naquele).
// RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth). Idempotente.
// NÃO confirma nada sozinho: só adiciona colunas/tabelas para a
// Edge Function card-charge usar (ações pix-create/pix-status/webhook).
// O Pix só funciona depois que a função estiver implantada E os
// secrets CIELO_MERCHANT_ID e CIELO_MERCHANT_KEY (produção) estiverem
// salvos, com o Pix habilitado no cadastro Cielo — até lá, o site usa
// o sandbox de teste da Cielo (provedor Simulado).
// ATENÇÃO: tabelas criadas sem RLS, como pix_charges/pix_events e
// card_charges/card_events — revisar as políticas antes de produção.

alter table public.orders
  add column if not exists pix_payment_id text unique,
  add column if not exists pix_status text,
  add column if not exists pix_txid text,
  add column if not exists pix_paid_at timestamptz,
  add column if not exists pix_expires_at timestamptz;

-- Cobrança Pix do kit (o pagamento do kit não passa pela tabela
-- orders): uma linha por PaymentId, com o consultor e o kit.
-- O status guarda o código da Cielo (2 confirmado, 10 estornado,
-- 12 pendente, 13 cancelado). expires_at guarda a expiração do QR
-- (30 min a partir da criação) para o pix-status devolver.
create table if not exists public.cielo_pix_charges (
  payment_id text primary key,
  consultant_id uuid not null references public.consultants(id),
  kit text not null,
  amount numeric(12,2) not null,
  status text not null default '12',
  txid text,
  expires_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

-- Log de eventos do webhook (Post de Notificação) do Pix: um registro
-- por notificação recebida. A confirmação é idempotente pela trava em
-- pix_paid_at IS NULL / paid_at IS NULL.
create table if not exists public.cielo_pix_events (
  id bigserial primary key,
  payment_id text not null,
  order_no text,
  change_type integer,
  amount numeric(12,2),
  raw jsonb not null,
  received_at timestamptz not null default now()
);

notify pgrst, 'reload schema';

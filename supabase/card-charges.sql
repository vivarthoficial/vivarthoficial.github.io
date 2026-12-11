// Vivarth — Cartão Cielo: rastrear venda e pagamento por pedido e por kit.
// RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth). Idempotente.
// NÃO confirma nada sozinho: só adiciona colunas/tabelas para a
// Edge Function card-charge usar. O cartão só funciona depois que a
// função estiver implantada E os secrets CIELO_MERCHANT_ID e
// CIELO_MERCHANT_KEY (produção) estiverem salvos — até lá, o site usa
// o sandbox de teste da Cielo.
// ATENÇÃO: tabelas criadas sem RLS, como pix_charges/pix_events —
// revisar as políticas antes de produção.

alter table public.orders
  add column if not exists card_payment_id text unique,
  add column if not exists card_status text,
  add column if not exists card_brand text,
  add column if not exists card_last4 text,
  add column if not exists card_installments integer,
  add column if not exists card_paid_at timestamptz;

-- Cobrança do kit com cartão (o pagamento do kit não passa pela
-- tabela orders): uma linha por PaymentId, com o consultor e o kit.
-- O status guarda o código da Cielo (1 autorizado, 2 confirmado,
-- 3 negado, 10 estornado, 12 pendente, 13 cancelado).
create table if not exists public.card_charges (
  payment_id text primary key,
  consultant_id uuid not null references public.consultants(id),
  kit text not null,
  amount numeric(12,2) not null,
  status text not null default '12',
  brand text,
  last4 text,
  installments integer,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

-- Log de eventos do webhook (Post de Notificação): um registro por
-- notificação recebida. A confirmação é idempotente pela trava em
-- card_paid_at IS NULL / paid_at IS NULL.
create table if not exists public.card_events (
  id bigserial primary key,
  payment_id text not null,
  order_no text,
  change_type integer,
  amount numeric(12,2),
  raw jsonb not null,
  received_at timestamptz not null default now()
);

notify pgrst, 'reload schema';

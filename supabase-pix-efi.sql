// Vivarth — Pix real (Efí): rastrear cobrança e pagamento por pedido e por kit.
// RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth). Idempotente.
// NÃO confirma nada sozinho: só adiciona colunas/tabelas para a
// Edge Function pix-charge usar. Pagamento continua simulado até
// a função estar implantada E a flag REAL_PIX_ENABLED ligada no site.

alter table public.orders
  add column if not exists pix_txid text unique,
  add column if not exists pix_status text,
  add column if not exists pix_copia_cola text,
  add column if not exists pix_qr_image text,
  add column if not exists pix_expires_at timestamptz,
  add column if not exists pix_paid_at timestamptz;

-- Cobrança do kit (o pagamento do kit não passa pela tabela orders):
-- uma linha por txid, com o consultor e o valor do kit.
create table if not exists public.pix_charges (
  txid text primary key,
  consultant_id uuid not null references public.consultants(id),
  kit text not null,
  amount numeric(12,2) not null,
  status text not null default 'ATIVA',
  copia_e_cola text,
  qr_image text,
  expires_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

-- Log de eventos do webhook: end_to_end_id único é a trava contra
-- confirmar o mesmo pagamento duas vezes.
create table if not exists public.pix_events (
  id bigserial primary key,
  end_to_end_id text not null unique,
  txid text not null,
  order_no text,
  amount numeric(12,2),
  raw jsonb not null,
  received_at timestamptz not null default now()
);

notify pgrst, 'reload schema';

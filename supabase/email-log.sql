-- Vivarth — log de e-mails automáticos (função send-mail).
-- RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth). Idempotente.
-- Trava anti-duplicata: um e-mail por (template, pedido) e por
-- (template, consultor). A função usa service_role, por isso o RLS
-- não bloqueia a escrita; revise o RLS antes de produção, como já
-- anotado para pix_charges/pix_events.
create table if not exists public.email_log (
  id bigserial primary key,
  template text not null,
  recipient text not null,
  order_no text,
  consultant_id uuid,
  status text not null default 'pendente',
  provider text,
  provider_message_id text,
  error text,
  created_at timestamptz not null default now(),
  unique(template, order_no),
  unique(template, consultant_id)
);

notify pgrst, 'reload schema';

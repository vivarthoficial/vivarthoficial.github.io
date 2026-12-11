-- Vivarth — códigos de redefinição de senha (função auth-reset).
-- RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth) ANTES do deploy
-- da função auth-reset. Idempotente.
-- Segurança: a tabela guarda SÓ o hash SHA-256 do código (nunca o
-- código em texto). RLS ligada SEM políticas para anon/authenticated:
-- só service_role (a Edge Function) lê e escreve. Se um dia o site
-- precisar ler esta tabela, crie políticas explícitas — nunca abra
-- para anon sem revisar.
create table if not exists public.password_reset_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.password_reset_codes enable row level security;

-- Índice para achar o código mais recente de um usuário.
create index if not exists password_reset_codes_user_created_idx
  on public.password_reset_codes (user_id, created_at desc);

notify pgrst, 'reload schema';

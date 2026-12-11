// Vivarth — Favoritos salvos na conta (estilo Shopee/Mercado Livre).
// RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth).
//
// O coração de favorito só salva depois do login: sem login, o site
// abre o modal de conta e guarda o produto para salvar quando a
// pessoa entrar. Os favoritos ficam ligados ao usuário do Auth
// (user_id); o cache local (localStorage 'vivarth_favs') só acelera
// a tela — a conta é a fonte oficial. Cada usuário só vê e mexe nos
// próprios favoritos (RLS). Sem RLS, qualquer um com a chave anon
// poderia ler os favoritos de todo mundo.
create table if not exists public.favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);
create index if not exists favorites_user_id_idx
  on public.favorites (user_id);

alter table public.favorites enable row level security;
drop policy if exists favorites_select_own on public.favorites;
create policy favorites_select_own on public.favorites
  for select to authenticated using (user_id = auth.uid());
drop policy if exists favorites_insert_own on public.favorites;
create policy favorites_insert_own on public.favorites
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists favorites_delete_own on public.favorites;
create policy favorites_delete_own on public.favorites
  for delete to authenticated using (user_id = auth.uid());

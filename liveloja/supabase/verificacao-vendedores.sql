-- LiveLoja — verificação de vendedores (documento + foto do rosto)
-- Rodar uma vez no SQL Editor do projeto Supabase GRATUITO da LiveLoja.
-- Segurança: bucket PRIVADO, tabela com RLS. Quem se cadastra só ENVIA
-- (insert), nunca lê documento de ninguém. Só o dono (e-mail liberado em
-- liveloja_admins) lê, aprova e recusa. LGPD: finalidade é verificar a
-- identidade do vendedor; acesso restrito ao dono.

create table if not exists public.seller_verifications (
  id text primary key,
  created_at timestamptz not null default now(),
  status text not null default 'pendente' check (status in ('pendente','aprovado','recusado')),
  tipo text not null check (tipo in ('pessoa-fisica','empresa')),
  nome text not null,
  cpf text not null,
  nascimento date not null,
  cnpj text,
  razao text,
  loja text,
  categoria text,
  subcategoria text,
  endereco text,
  foto_frente text not null,
  foto_verso text not null,
  foto_rosto text not null,
  decidido_em timestamptz
);

create table if not exists public.liveloja_admins (
  email text primary key
);
-- >>> TROQUE pelo e-mail do dono e rode esta linha também:
-- insert into public.liveloja_admins (email) values ('SEU-EMAIL-AQUI')
--   on conflict (email) do nothing;

create or replace function public.is_liveloja_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.liveloja_admins
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email',''))
  );
$$;

alter table public.seller_verifications enable row level security;
alter table public.liveloja_admins enable row level security;
-- liveloja_admins: sem políticas = ninguém lê/escreve pela API pública.

drop policy if exists "enviar verificacao" on public.seller_verifications;
create policy "enviar verificacao"
  on public.seller_verifications for insert
  to anon, authenticated
  with check (status = 'pendente');

drop policy if exists "dono le verificacoes" on public.seller_verifications;
create policy "dono le verificacoes"
  on public.seller_verifications for select
  to authenticated
  using (public.is_liveloja_admin());

drop policy if exists "dono decide verificacoes" on public.seller_verifications;
create policy "dono decide verificacoes"
  on public.seller_verifications for update
  to authenticated
  using (public.is_liveloja_admin())
  with check (public.is_liveloja_admin());

-- Bucket privado para as fotos (documento frente/verso e rosto)
insert into storage.buckets (id, name, public)
values ('documentos-vendedores','documentos-vendedores', false)
on conflict (id) do update set public = false;

drop policy if exists "enviar documento" on storage.objects;
create policy "enviar documento"
  on storage.objects for insert
  to anon, authenticated
  with check (bucket_id = 'documentos-vendedores');

drop policy if exists "dono le documento" on storage.objects;
create policy "dono le documento"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'documentos-vendedores' and public.is_liveloja_admin());

drop policy if exists "dono apaga documento" on storage.objects;
create policy "dono apaga documento"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'documentos-vendedores' and public.is_liveloja_admin());

-- Conferência rápida (deve voltar as 3 políticas da tabela e o bucket privado)
select policyname, cmd from pg_policies
 where schemaname = 'public' and tablename = 'seller_verifications';
select id, public from storage.buckets where id = 'documentos-vendedores';

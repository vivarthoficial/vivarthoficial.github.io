// Vivarth — Conta do comprador (cadastro obrigatório antes da compra).
// RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth) antes de publicar
// o site com o cadastro obrigatório.
//
// O comprador cria login e senha com o Supabase Auth (e-mail/senha) e
// os dados ficam nesta tabela, ligados ao usuário do Auth (user_id).
// O consultor usa O MESMO login: o cadastro de consultor continua na
// tabela consultants, ligada ao mesmo auth.users — quem já é cliente
// só completa o que falta (nascimento, kit) e quem já é consultor já
// tem login e senha para comprar. Nada aqui mexe em consultants nem
// em create_order: o pedido continua sendo criado como hoje e o
// vínculo com a conta é feito depois, por link_order_to_me, sem
// travar a venda se o SQL ainda não foi rodado.
//
// Cadastro de compra simples (como Mercado Livre/Shopee): só nome,
// e-mail e senha. Endereço, CEP, telefone e CPF NÃO vão no cadastro
// — são preenchidos na hora da compra, no formulário do checkout, e
// salvos no perfil para a próxima compra já vir preenchida. Por
// isso essas colunas aceitam nulo: o perfil nasce só com nome e
// e-mail e é completado no checkout (ou pelo cadastro de consultor).
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  nome text not null,
  email text not null,
  cpf text,
  telefone text,
  endereco text,
  cep text,
  cidade text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
// A tabela já existe no banco desde 11/12/2026 com as colunas acima
// como NOT NULL: solta a obrigatoriedade para o perfil poder nascer
// só com nome e e-mail (cadastro simples de compra).
alter table public.customers alter column cpf drop not null;
alter table public.customers alter column telefone drop not null;
alter table public.customers alter column endereco drop not null;
alter table public.customers alter column cep drop not null;
create unique index if not exists customers_email_unique
  on public.customers (lower(email));
create unique index if not exists customers_cpf_unique
  on public.customers (cpf);
create index if not exists customers_user_id_idx
  on public.customers (user_id);

alter table public.customers enable row level security;
drop policy if exists customers_select_own on public.customers;
create policy customers_select_own on public.customers
  for select to authenticated using (user_id = auth.uid());
drop policy if exists customers_insert_own on public.customers;
create policy customers_insert_own on public.customers
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists customers_update_own on public.customers;
create policy customers_update_own on public.customers
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Perfil do comprador logado (mesmo padrão do my_profile dos
-- consultores). Devolve null quando a conta ainda não tem cadastro
-- de cliente (ex.: consultor antigo que nunca comprou).
create or replace function public.my_customer_profile()
returns public.customers
language sql
security definer
set search_path = public
as $$
  select * from public.customers where user_id = auth.uid() limit 1;
$$;

-- Cria ou atualiza o cadastro do comprador logado (upsert por
-- user_id). Valida o mínimo no banco; o site valida o resto antes.
-- Só nome e e-mail são obrigatórios: o resto (CPF, telefone,
-- endereço, CEP) é opcional aqui e só é validado quando informado.
-- Na atualização, um campo nulo NÃO apaga o valor que já existe
-- (coalesce) — o cadastro simples manda só nome/e-mail e o checkout
-- completa o resto depois, sem perder nada.
create or replace function public.create_customer_profile(
  p_nome text, p_endereco text, p_cep text, p_telefone text,
  p_email text, p_cpf text, p_cidade text default null
)
returns public.customers
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_row public.customers;
begin
  if v_uid is null then
    raise exception 'login necessário';
  end if;
  if p_nome is null or length(trim(p_nome)) < 3
     or p_nome not like '% %' then
    raise exception 'informe seu nome completo';
  end if;
  if p_email is null or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'informe um e-mail válido';
  end if;
  if p_cpf is not null and p_cpf !~ '^\d{11}$' then
    raise exception 'informe um CPF válido (11 números)';
  end if;
  if p_telefone is not null
     and length(regexp_replace(p_telefone, '\D', '', 'g')) < 10 then
    raise exception 'informe um telefone válido, com DDD';
  end if;
  if p_endereco is not null and length(trim(p_endereco)) < 3 then
    raise exception 'informe o endereço de entrega';
  end if;
  if p_cep is not null and p_cep !~ '^\d{8}$' then
    raise exception 'informe o CEP com 8 números';
  end if;
  insert into public.customers
    (user_id, nome, email, cpf, telefone, endereco, cep, cidade)
  values
    (v_uid, trim(p_nome), lower(trim(p_email)), p_cpf,
     p_telefone, trim(p_endereco), p_cep,
     nullif(trim(coalesce(p_cidade, '')), ''))
  on conflict (user_id) do update set
    nome = excluded.nome,
    email = excluded.email,
    cpf = coalesce(excluded.cpf, public.customers.cpf),
    telefone = coalesce(excluded.telefone, public.customers.telefone),
    endereco = coalesce(excluded.endereco, public.customers.endereco),
    cep = coalesce(excluded.cep, public.customers.cep),
    cidade = coalesce(excluded.cidade, public.customers.cidade),
    updated_at = now()
  returning * into v_row;
  return v_row;
end;
$func$;

-- Liga um pedido à conta do comprador logado. O pedido continua sendo
-- criado pelo create_order como hoje; depois do registro, o site chama
-- esta RPC para gravar o user_id. Só liga quando o e-mail do pedido é
-- o e-mail da conta logada e o pedido ainda não tem dono — nunca
-- rouba pedido de outra pessoa. Devolve true quando ligou.
alter table public.orders
  add column if not exists user_id uuid references auth.users(id);
create index if not exists orders_user_id_idx on public.orders (user_id);

create or replace function public.link_order_to_me(p_order_no text)
returns boolean
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_email text;
begin
  if v_uid is null or p_order_no is null then
    return false;
  end if;
  select lower(email) into v_email from auth.users where id = v_uid;
  update public.orders
     set user_id = v_uid
   where order_no = upper(trim(p_order_no))
     and user_id is null
     and lower(customer_email) = v_email;
  return found;
end;
$func$;

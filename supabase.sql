-- =====================================================================
-- Vivarth — Supabase de verdade (fase 1)
-- =====================================================================
-- COMO USAR (projeto NOVO):
--   1. Crie o projeto no Supabase (região South America / São Paulo).
--   2. Confira o e-mail do dono na tabela `admins` mais abaixo
--      (vivarthoficial@gmail.com) antes de rodar.
--   3. Rode este arquivo inteiro no SQL Editor. Ele é idempotente:
--      rodar de novo não apaga dados nem duplica políticas.
--   4. Authentication > Providers > Email: deixe "Confirm email"
--      DESLIGADO na fase de teste (o site também trata o caso ligado,
--      mas o fluxo fica mais simples desligado; ligue antes de divulgar
--      para valer — ver README).
--   5. Authentication > URL Configuration:
--        Site URL:      https://vivarthoficial.github.io/
--        Redirect URLs: https://vivarthoficial.github.io/**
--   6. Crie o usuário do dono em Authentication > Users > Add user
--      (mesmo e-mail da tabela `admins`, com senha e "Auto Confirm").
--   7. Em Project Settings > API, copie a Project URL e a chave
--      pública (publishable / anon) para SUPABASE_URL e
--      SUPABASE_ANON_KEY no index.html. NUNCA coloque a chave
--      service_role/secret no site.
--
-- SEGURANÇA (resumo):
--   * RLS ligado em todas as tabelas. Anônimo não lê CPF, e-mail nem
--     documentos de ninguém.
--   * Consultor só lê o próprio perfil; não consegue se aprovar,
--     emitir o próprio ID nem mudar padrinho (sponsor) — essas ações
--     só existem nas RPCs abaixo, com checagem no servidor.
--   * Dono/admin é quem estiver na tabela `admins` (pelo e-mail do
--     login Supabase Auth). Só admin aprova/rejeita cadastro.
--   * ID Vivarth (VIV1001, VIV1002, ...) sai de uma sequence no
--     servidor, só com documentos aprovados + pagamento confirmado.
--   * Fotos de documento/rosto vão para o bucket PRIVADO
--     `documentos`, na pasta do próprio usuário; o dono vê por
--     signed URL temporária. O banco guarda só o caminho.
--   * Pagamento continua SIMULADO nesta fase: a RPC de pagamento
--     registra a confirmação simulada do próprio consultor. Quando
--     entrar o gateway, quem confirma é o webhook do gateway.
--   * Total/PV do pedido são recalculados no servidor a partir dos
--     itens enviados, mas preço/PV de cada item ainda vêm do cliente
--     (catálogo no index.html). Antes de cobrar de verdade, o
--     catálogo precisa morar no servidor.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Sequências: ID Vivarth e número do pedido
-- ---------------------------------------------------------------------
create sequence if not exists public.vivarth_code_seq start with 1001;
create sequence if not exists public.vivarth_order_seq start with 1001;

-- ---------------------------------------------------------------------
-- Admins (dono). TROQUE o e-mail placeholder pelo e-mail do dono.
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  email text primary key,
  created_at timestamptz not null default now()
);

insert into public.admins (email)
values ('vivarthoficial@gmail.com')
on conflict (email) do nothing;

-- ---------------------------------------------------------------------
-- Consultores (perfil ligado ao usuário do Supabase Auth)
-- ---------------------------------------------------------------------
create table if not exists public.consultants (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references auth.users (id) on delete cascade,
  code text unique check (code is null or code ~ '^VIV[0-9]+$'),
  cpf text not null unique check (cpf ~ '^[0-9]{11}$'),
  nome text not null check (char_length(trim(nome)) between 2 and 200),
  endereco text,
  nascimento date not null,
  celular text,
  email text not null,
  sponsor_code text check (sponsor_code is null or sponsor_code ~ '^VIV[0-9]+$'),
  sponsor_id uuid references public.consultants (id) on delete set null,
  kit text check (kit is null or kit in ('Básico', 'Intermediário', 'Premium')),
  status text not null default 'pendente'
    check (status in ('pendente', 'aprovado', 'rejeitado')),
  docs_status text not null default 'em análise'
    check (docs_status in ('em análise', 'aprovado', 'rejeitado')),
  payment_status text not null default 'aguardando kit'
    check (payment_status in ('aguardando kit', 'aguardando pagamento', 'confirmado')),
  payment_method text check (payment_method is null or payment_method in ('Pix', 'Cartão de crédito')),
  doc_path text,
  face_path text,
  rejection_reason text,
  payment_bank text,
  payment_agency text,
  payment_account text,
  payment_pix text,
  approved_at timestamptz,
  payment_confirmed_at timestamptz,
  id_issued_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (doc_path is null or doc_path like auth_user_id::text || '/%'),
  check (face_path is null or face_path like auth_user_id::text || '/%')
);

create unique index if not exists consultants_email_lower_idx
  on public.consultants (lower(email));
create index if not exists consultants_sponsor_id_idx
  on public.consultants (sponsor_id);
create index if not exists consultants_status_idx
  on public.consultants (status, created_at);

-- ---------------------------------------------------------------------
-- Pedidos
-- ---------------------------------------------------------------------
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique,
  buyer_auth_user_id uuid references auth.users (id) on delete set null,
  buyer_consultant_id uuid references public.consultants (id) on delete set null,
  consultant_code text check (consultant_code is null or consultant_code ~ '^VIV[0-9]+$'),
  customer_name text not null check (char_length(trim(customer_name)) between 2 and 200),
  address text not null check (char_length(trim(address)) between 5 and 500),
  payment text not null check (payment in ('Pix', 'Cartão de crédito')),
  subtotal numeric(12,2) not null check (subtotal >= 0),
  discount numeric(12,2) not null default 0 check (discount >= 0),
  total numeric(12,2) not null check (total >= 0),
  coupon text,
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 50),
  pv_total integer not null default 0 check (pv_total >= 0),
  status text not null default 'aguardando pagamento',
  created_at timestamptz not null default now()
);

create index if not exists orders_consultant_code_idx
  on public.orders (consultant_code, created_at);
create index if not exists orders_buyer_idx
  on public.orders (buyer_auth_user_id, created_at);

-- Pontos/comissões são calculados na leitura (RPC office_summary) a
-- partir dos pedidos nesta fase. A tabela de ledger fica para quando
-- houver fechamento mensal de verdade (dia 30 / pagamento dias 5–15).
create table if not exists public.points_ledger (
  id bigint generated always as identity primary key,
  consultant_id uuid references public.consultants (id) on delete cascade,
  order_id uuid references public.orders (id) on delete cascade,
  pv integer not null default 0,
  kind text check (kind is null or kind in ('PP', 'PG')),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Divulgadores e trabalhe conosco (insert público, leitura só admin)
-- ---------------------------------------------------------------------
create table if not exists public.promoters (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(trim(nome)) between 2 and 200),
  celular text check (celular is null or char_length(celular) <= 30),
  endereco text check (endereco is null or char_length(endereco) <= 500),
  facebook text check (facebook is null or char_length(facebook) <= 300),
  instagram text check (instagram is null or char_length(instagram) <= 300),
  tiktok text check (tiktok is null or char_length(tiktok) <= 300),
  kwai text check (kwai is null or char_length(kwai) <= 300),
  status text not null default 'novo',
  created_at timestamptz not null default now()
);

create table if not exists public.job_applications (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(trim(nome)) between 2 and 200),
  nascimento date,
  celular text check (celular is null or char_length(celular) <= 30),
  email text check (email is null or char_length(email) <= 200),
  curriculo_nome text check (curriculo_nome is null or char_length(curriculo_nome) <= 300),
  created_at timestamptz not null default now()
);

-- updated_at automático em consultants
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists consultants_touch on public.consultants;
create trigger consultants_touch
  before update on public.consultants
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- Helpers de segurança
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.admins a
    where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

create or replace function public.my_is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$ select public.is_admin(); $$;

create or replace function public.valid_cpf(p_cpf text)
returns boolean
language plpgsql immutable
as $$
declare
  c text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  s integer;
  d integer;
  t integer;
  i integer;
begin
  if length(c) <> 11 or c ~ '^(\d)\1{10}$' then
    return false;
  end if;
  foreach t in array array[9, 10] loop
    s := 0;
    for i in 1..t loop
      s := s + substr(c, i, 1)::integer * (t + 2 - i);
    end loop;
    d := ((s * 10) % 11) % 10;
    if d <> substr(c, t + 1, 1)::integer then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

-- Emite o ID se (e somente se) documentos aprovados + pagamento
-- confirmado. Uso interno das RPCs; não é executável pelo cliente.
create or replace function public.maybe_issue_id(p_consultant_id uuid)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_code text;
begin
  update public.consultants
     set code = 'VIV' || nextval('public.vivarth_code_seq')::text,
         id_issued_at = now()
   where id = p_consultant_id
     and code is null
     and status = 'aprovado'
     and payment_status = 'confirmado'
  returning code into v_code;

  if v_code is null then
    select code into v_code from public.consultants where id = p_consultant_id;
  end if;
  return v_code;
end;
$$;

-- ---------------------------------------------------------------------
-- RPC: criar perfil do consultor (usuário logado no Auth)
-- ---------------------------------------------------------------------
create or replace function public.create_consultant_profile(
  p_nome text,
  p_endereco text,
  p_cpf text,
  p_nascimento date,
  p_celular text,
  p_sponsor_code text default null
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_sponsor_code text := nullif(upper(trim(coalesce(p_sponsor_code, ''))), '');
  v_sponsor_id uuid;
  v_row public.consultants;
begin
  if v_uid is null then
    raise exception 'Faça login para concluir o cadastro.' using errcode = '28000';
  end if;
  if exists (select 1 from public.consultants where auth_user_id = v_uid) then
    raise exception 'Este e-mail já tem um cadastro de consultor. Entre no Escritório Virtual ou acompanhe seu cadastro.'
      using errcode = '23505';
  end if;
  if not public.valid_cpf(v_cpf) then
    raise exception 'CPF inválido. Confira os números e tente de novo.' using errcode = '22023';
  end if;
  if p_nascimento is null or p_nascimento > (current_date - interval '18 years')::date then
    raise exception 'É preciso ser maior de 18 anos para ser consultor.' using errcode = '22023';
  end if;
  if exists (select 1 from public.consultants where cpf = v_cpf) then
    raise exception 'Este CPF já está cadastrado.' using errcode = '23505';
  end if;
  if v_sponsor_code is not null then
    if v_sponsor_code !~ '^VIV[0-9]+$' then
      raise exception 'Código do indicador inválido. Ele tem o formato VIV1001 — ou deixe em branco.'
        using errcode = '22023';
    end if;
    select id into v_sponsor_id
      from public.consultants
     where code = v_sponsor_code;
    if v_sponsor_id is null then
      raise exception 'Código do indicador não encontrado. Confira o código ou deixe em branco.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.consultants
    (auth_user_id, cpf, nome, endereco, nascimento, celular, email,
     sponsor_code, sponsor_id)
  values
    (v_uid, v_cpf, trim(p_nome), nullif(trim(coalesce(p_endereco, '')), ''),
     p_nascimento, nullif(trim(coalesce(p_celular, '')), ''), v_email,
     v_sponsor_code, v_sponsor_id)
  returning * into v_row;

  return to_jsonb(v_row);
end;
$$;

create or replace function public.my_profile()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select to_jsonb(c) from public.consultants c
   where c.auth_user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------
-- RPCs do próprio consultor: kit, pagamento simulado, documentos,
-- dados de recebimento. Nenhuma permite aprovar a si mesmo.
-- ---------------------------------------------------------------------
create or replace function public.choose_kit(p_kit text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_row public.consultants;
begin
  if p_kit not in ('Básico', 'Intermediário', 'Premium') then
    raise exception 'Kit inválido.' using errcode = '22023';
  end if;
  update public.consultants
     set kit = p_kit,
         payment_status = case when payment_status = 'confirmado'
                               then payment_status
                               else 'aguardando pagamento' end
   where auth_user_id = auth.uid()
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Cadastro não encontrado. Faça login com o e-mail do cadastro.'
      using errcode = '28000';
  end if;
  return to_jsonb(v_row);
end;
$$;

-- ATENÇÃO: pagamento SIMULADO. Quando o gateway entrar, esta RPC sai
-- de cena e quem marca 'confirmado' é o webhook do gateway.
create or replace function public.confirm_kit_payment_simulated(p_method text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_row public.consultants;
begin
  if p_method not in ('Pix', 'Cartão de crédito') then
    raise exception 'Forma de pagamento inválida.' using errcode = '22023';
  end if;
  update public.consultants
     set payment_status = 'confirmado',
         payment_method = p_method,
         payment_confirmed_at = coalesce(payment_confirmed_at, now())
   where auth_user_id = auth.uid()
     and kit is not null
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Escolha o kit antes de pagar.' using errcode = '22023';
  end if;
  perform public.maybe_issue_id(v_row.id);
  select * into v_row from public.consultants where id = v_row.id;
  return to_jsonb(v_row);
end;
$$;

create or replace function public.update_my_documents(p_doc_path text, p_face_path text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.consultants;
begin
  if v_uid is null then
    raise exception 'Faça login para enviar documentos.' using errcode = '28000';
  end if;
  if (p_doc_path is not null and p_doc_path not like v_uid::text || '/%')
     or (p_face_path is not null and p_face_path not like v_uid::text || '/%') then
    raise exception 'Caminho de documento inválido.' using errcode = '22023';
  end if;
  update public.consultants
     set doc_path = coalesce(p_doc_path, doc_path),
         face_path = coalesce(p_face_path, face_path),
         docs_status = case when docs_status = 'aprovado' then docs_status
                            else 'em análise' end,
         status = case when status = 'rejeitado' then 'pendente' else status end,
         rejection_reason = case when status = 'rejeitado' then null
                                 else rejection_reason end
   where auth_user_id = v_uid
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Cadastro não encontrado.' using errcode = '28000';
  end if;
  return to_jsonb(v_row);
end;
$$;

create or replace function public.save_payment_details(
  p_bank text, p_agency text, p_account text, p_pix text
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_row public.consultants;
begin
  update public.consultants
     set payment_bank = nullif(trim(coalesce(p_bank, '')), ''),
         payment_agency = nullif(trim(coalesce(p_agency, '')), ''),
         payment_account = nullif(trim(coalesce(p_account, '')), ''),
         payment_pix = nullif(trim(coalesce(p_pix, '')), '')
   where auth_user_id = auth.uid()
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Cadastro não encontrado.' using errcode = '28000';
  end if;
  return to_jsonb(v_row);
end;
$$;

-- ---------------------------------------------------------------------
-- RPCs do dono/admin
-- ---------------------------------------------------------------------
create or replace function public.admin_list_consultants()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Acesso restrito ao dono da Vivarth.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(c) order by
             case c.status when 'pendente' then 0 when 'aprovado' then 1 else 2 end,
             c.created_at)
      from public.consultants c
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_approve_consultant(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_row public.consultants;
begin
  if not public.is_admin() then
    raise exception 'Acesso restrito ao dono da Vivarth.' using errcode = '42501';
  end if;
  update public.consultants
     set status = 'aprovado',
         docs_status = 'aprovado',
         rejection_reason = null,
         approved_at = coalesce(approved_at, now())
   where id = p_id
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Cadastro não encontrado.' using errcode = '22023';
  end if;
  perform public.maybe_issue_id(v_row.id);
  select * into v_row from public.consultants where id = v_row.id;
  return to_jsonb(v_row);
end;
$$;

create or replace function public.admin_reject_consultant(p_id uuid, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_row public.consultants;
begin
  if not public.is_admin() then
    raise exception 'Acesso restrito ao dono da Vivarth.' using errcode = '42501';
  end if;
  update public.consultants
     set status = 'rejeitado',
         docs_status = 'rejeitado',
         rejection_reason = nullif(trim(coalesce(p_reason, '')), '')
   where id = p_id
     and code is null
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Cadastro não encontrado ou já com ID emitido.' using errcode = '22023';
  end if;
  return to_jsonb(v_row);
end;
$$;

-- ---------------------------------------------------------------------
-- Status do cadastro sem login: exige CPF + data de nascimento e
-- devolve só o status (sem nome completo, e-mail, endereço ou fotos).
-- ---------------------------------------------------------------------
create or replace function public.registration_status(p_cpf text, p_nascimento date)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
           'kit', c.kit,
           'status', c.status,
           'docs_status', c.docs_status,
           'payment_status', c.payment_status,
           'payment_method', c.payment_method,
           'code', c.code,
           'rejection_reason', c.rejection_reason,
           'has_documents', (c.doc_path is not null and c.face_path is not null)
         )
    from public.consultants c
   where c.cpf = regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g')
     and c.nascimento = p_nascimento;
$$;

-- ---------------------------------------------------------------------
-- RPC: criar pedido (público ou logado). Recalcula subtotal, desconto
-- do cupom, total e PV a partir dos itens. Preço/PV por item ainda
-- vêm do cliente nesta fase (catálogo estático) — ver aviso no topo.
-- O DROP abaixo (idempotente) elimina uma assinatura antiga/divergente
-- da função que possa ter ficado no banco e confundido o PostgREST
-- (erro PGRST202 / 404 no schema cache ao chamar a RPC como anônimo).
-- ---------------------------------------------------------------------
drop function if exists public.create_order(text, text, text, jsonb, text, text);
create function public.create_order(
  p_customer_name text,
  p_address text,
  p_payment text,
  p_items jsonb,
  p_coupon text default null,
  p_consultant_code text default null
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_buyer public.consultants;
  v_code text := nullif(upper(trim(coalesce(p_consultant_code, ''))), '');
  v_subtotal numeric(12,2);
  v_discount numeric(12,2) := 0;
  v_pv integer;
  v_order public.orders;
  v_item jsonb;
begin
  if p_payment not in ('Pix', 'Cartão de crédito') then
    raise exception 'Forma de pagamento inválida.' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'Sacola vazia ou inválida.' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if coalesce((v_item ->> 'qty')::integer, 0) not between 1 and 20
       or coalesce((v_item ->> 'price')::numeric, -1) < 0
       or coalesce((v_item ->> 'pv')::integer, -1) < 0
       or coalesce(v_item ->> 'id', '') = '' then
      raise exception 'Item inválido na sacola.' using errcode = '22023';
    end if;
  end loop;

  select coalesce(sum((i ->> 'qty')::integer * (i ->> 'price')::numeric), 0),
         coalesce(sum((i ->> 'qty')::integer * (i ->> 'pv')::integer), 0)
    into v_subtotal, v_pv
    from jsonb_array_elements(p_items) i;

  if upper(trim(coalesce(p_coupon, ''))) = 'VIVARTH10' then
    v_discount := round(v_subtotal * 0.10, 2);
  end if;

  -- Comprador logado com ID: a compra conta para ele (PP), como hoje.
  select * into v_buyer
    from public.consultants
   where auth_user_id = v_uid and code is not null;
  if v_buyer.id is not null then
    v_code := v_buyer.code;
  elsif v_code is not null then
    -- Link de indicação: só vale se o código existir de verdade.
    if not exists (select 1 from public.consultants where code = v_code) then
      v_code := null;
    end if;
  end if;

  insert into public.orders
    (order_no, buyer_auth_user_id, buyer_consultant_id, consultant_code,
     customer_name, address, payment, subtotal, discount, total,
     coupon, items, pv_total)
  values
    ('VIV-' || nextval('public.vivarth_order_seq')::text,
     v_uid, v_buyer.id, v_code,
     trim(p_customer_name), trim(p_address), p_payment,
     v_subtotal, v_discount, v_subtotal - v_discount,
     nullif(upper(trim(coalesce(p_coupon, ''))), ''), p_items, v_pv)
  returning * into v_order;

  return jsonb_build_object(
    'order_no', v_order.order_no,
    'total', v_order.total,
    'discount', v_order.discount,
    'pv_total', v_order.pv_total,
    'consultant_code', v_order.consultant_code
  );
end;
$$;

-- ---------------------------------------------------------------------
-- RPC: resumo do Escritório Virtual (só o próprio consultor).
-- Rede em 3 níveis sem CPF/e-mail/telefone dos indicados.
-- Ganhos: revenda 50%, indicação 10% do 1º pedido de cada direto,
-- unilevel 5%/3%/2% — mesmos percentuais que o site já mostra.
-- ---------------------------------------------------------------------
create or replace function public.office_summary()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_me public.consultants;
  v_result jsonb;
begin
  select * into v_me from public.consultants where auth_user_id = auth.uid();
  if v_me.id is null then
    raise exception 'Cadastro não encontrado. Faça login com o e-mail do cadastro.'
      using errcode = '28000';
  end if;
  if v_me.code is null then
    return jsonb_build_object('profile', to_jsonb(v_me), 'active', false);
  end if;

  with recursive network as (
    select c.id, c.code, c.nome, 1 as level, c.created_at
      from public.consultants c
     where c.sponsor_id = v_me.id and c.code is not null
    union all
    select c.id, c.code, c.nome, n.level + 1, c.created_at
      from public.consultants c
      join network n on c.sponsor_id = n.id
     where c.code is not null and n.level < 3
  ),
  member_sales as (
    select n.id, n.code, n.nome, n.level, n.created_at,
           count(o.id) as orders_count,
           coalesce(sum(o.total), 0) as sales,
           coalesce(sum(o.pv_total), 0) as pv
      from network n
      left join public.orders o on o.consultant_code = n.code
     group by n.id, n.code, n.nome, n.level, n.created_at
  ),
  my_orders as (
    select * from public.orders where consultant_code = v_me.code
  ),
  first_orders as (
    select distinct on (o.consultant_code) o.consultant_code, o.total
      from public.orders o
      join member_sales m on m.code = o.consultant_code and m.level = 1
     order by o.consultant_code, o.created_at
  )
  select jsonb_build_object(
    'profile', to_jsonb(v_me),
    'active', true,
    'pp', (select coalesce(sum(pv_total), 0) from my_orders),
    'pg', (select coalesce(sum(pv), 0) from member_sales),
    'my_sales', (select coalesce(sum(total), 0) from my_orders),
    'group_sales', (select coalesce(sum(sales), 0) from member_sales),
    'earnings', jsonb_build_object(
      'resale', round((select coalesce(sum(total), 0) from my_orders) * 0.50, 2),
      'indication', round((select coalesce(sum(total), 0) from first_orders) * 0.10, 2),
      'unilevel1', round((select coalesce(sum(sales), 0) from member_sales where level = 1) * 0.05, 2),
      'unilevel2', round((select coalesce(sum(sales), 0) from member_sales where level = 2) * 0.03, 2),
      'unilevel3', round((select coalesce(sum(sales), 0) from member_sales where level = 3) * 0.02, 2)
    ),
    'network', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nome', m.nome, 'code', m.code, 'level', m.level,
               'orders_count', m.orders_count, 'sales', m.sales, 'pv', m.pv)
             order by m.level, m.created_at)
        from member_sales m
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_no', o.order_no, 'total', o.total,
               'payment', o.payment, 'pv_total', o.pv_total,
               'created_at', o.created_at)
             order by o.created_at desc)
        from my_orders o
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- RLS + permissões
-- ---------------------------------------------------------------------
alter table public.admins enable row level security;
alter table public.consultants enable row level security;
alter table public.orders enable row level security;
alter table public.points_ledger enable row level security;
alter table public.promoters enable row level security;
alter table public.job_applications enable row level security;

revoke all on public.admins, public.consultants, public.orders,
  public.points_ledger, public.promoters, public.job_applications
  from anon, authenticated;

-- Consultor lê o próprio perfil; admin lê todos. Escrita direta: só
-- campos pessoais/de recebimento do próprio perfil (colunas abaixo).
grant select on public.consultants to authenticated;
grant update (nome, endereco, celular,
              payment_bank, payment_agency, payment_account, payment_pix)
  on public.consultants to authenticated;

drop policy if exists consultants_select_own_or_admin on public.consultants;
create policy consultants_select_own_or_admin on public.consultants
  for select to authenticated
  using (auth_user_id = auth.uid() or public.is_admin());

drop policy if exists consultants_update_own on public.consultants;
create policy consultants_update_own on public.consultants
  for update to authenticated
  using (auth_user_id = auth.uid())
  with check (auth_user_id = auth.uid());

-- Pedidos: comprador logado lê os seus; admin lê todos. Insert só RPC.
grant select on public.orders to authenticated;

drop policy if exists orders_select_own_or_admin on public.orders;
create policy orders_select_own_or_admin on public.orders
  for select to authenticated
  using (buyer_auth_user_id = auth.uid() or public.is_admin());

-- Divulgador / trabalhe conosco: qualquer um envia, só admin lê.
grant insert on public.promoters, public.job_applications
  to anon, authenticated;
grant select on public.promoters, public.job_applications
  to authenticated;

drop policy if exists promoters_insert_public on public.promoters;
create policy promoters_insert_public on public.promoters
  for insert to anon, authenticated with check (true);

drop policy if exists promoters_select_admin on public.promoters;
create policy promoters_select_admin on public.promoters
  for select to authenticated using (public.is_admin());

drop policy if exists job_insert_public on public.job_applications;
create policy job_insert_public on public.job_applications
  for insert to anon, authenticated with check (true);

drop policy if exists job_select_admin on public.job_applications;
create policy job_select_admin on public.job_applications
  for select to authenticated using (public.is_admin());

-- admins e points_ledger: sem acesso direto do cliente (só RPC/SQL).
-- (RLS ligado + nenhum grant = ninguém lê pela API.)

-- Execução das RPCs
-- is_admin precisa ser executável por quem está logado porque as
-- políticas de RLS a chamam; ela só responde sim/não sobre o próprio
-- e-mail do login, sem expor a lista de admins.
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
revoke all on function public.maybe_issue_id(uuid) from public, anon, authenticated;
revoke all on function public.valid_cpf(text) from public, anon, authenticated;
revoke all on function public.touch_updated_at() from public, anon, authenticated;

revoke all on function public.my_is_admin() from public, anon;
grant execute on function public.my_is_admin() to authenticated;

revoke all on function public.create_consultant_profile(text, text, text, date, text, text) from public, anon;
grant execute on function public.create_consultant_profile(text, text, text, date, text, text) to authenticated;

revoke all on function public.my_profile() from public, anon;
grant execute on function public.my_profile() to authenticated;

revoke all on function public.choose_kit(text) from public, anon;
grant execute on function public.choose_kit(text) to authenticated;

revoke all on function public.confirm_kit_payment_simulated(text) from public, anon;
grant execute on function public.confirm_kit_payment_simulated(text) to authenticated;

revoke all on function public.update_my_documents(text, text) from public, anon;
grant execute on function public.update_my_documents(text, text) to authenticated;

revoke all on function public.save_payment_details(text, text, text, text) from public, anon;
grant execute on function public.save_payment_details(text, text, text, text) to authenticated;

revoke all on function public.admin_list_consultants() from public, anon;
grant execute on function public.admin_list_consultants() to authenticated;

revoke all on function public.admin_approve_consultant(uuid) from public, anon;
grant execute on function public.admin_approve_consultant(uuid) to authenticated;

revoke all on function public.admin_reject_consultant(uuid, text) from public, anon;
grant execute on function public.admin_reject_consultant(uuid, text) to authenticated;

revoke all on function public.office_summary() from public, anon;
grant execute on function public.office_summary() to authenticated;

revoke all on function public.registration_status(text, date) from public;
grant execute on function public.registration_status(text, date) to anon, authenticated;

revoke all on function public.create_order(text, text, text, jsonb, text, text) from public;
grant usage on schema public to anon, authenticated;
grant execute on function public.create_order(text, text, text, jsonb, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Storage: bucket privado de documentos
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('documentos', 'documentos', false)
on conflict (id) do update set public = false;

drop policy if exists documentos_insert_own on storage.objects;
create policy documentos_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'documentos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists documentos_update_own on storage.objects;
create policy documentos_update_own on storage.objects
  for update to authenticated
  using (
    bucket_id = 'documentos'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'documentos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists documentos_select_own_or_admin on storage.objects;
create policy documentos_select_own_or_admin on storage.objects
  for select to authenticated
  using (
    bucket_id = 'documentos'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

drop policy if exists documentos_delete_own_or_admin on storage.objects;
create policy documentos_delete_own_or_admin on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'documentos'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

-- Recarrega o schema cache do PostgREST para as RPCs novas/alteradas
-- (em especial create_order) ficarem visíveis na API sem esperar o
-- cache expirar. Sem isto, a chamada pode voltar 404 PGRST202 mesmo
-- com a função e os grants corretos no banco.
notify pgrst, 'reload schema';

-- Fim. Depois de rodar, confira no Table Editor se as tabelas existem
-- e teste o fluxo completo (ver README, seção Supabase).

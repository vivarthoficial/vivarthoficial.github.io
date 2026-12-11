--  Vivarth — Rastreabilidade do multinível (correções da auditoria de
--  11/12/2026). RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth).
--  Idempotente: pode rodar de novo sem duplicar lançamentos.
-- 
--  O que este arquivo faz:
--  1. Cria bonus_ledger: extrato no servidor dos bônus que antes só
--     existiam no navegador (liderança 1%, arranque 72h, indicação de
--     cliente +5 p.p., treinamento aprovado). Cada lançamento tem
--     trilha (quem/nível/pedido) e source_key única (não duplica).
--     Saldo pagável só conta lançamento com status='confirmado'.
--  2. Cria withdrawal_requests: pedido de saque gravado no servidor,
--     visível para o dono (antes era só localStorage).
--  3. Cria trainings + decide_training: registro e aprovação de
--     treinamento no servidor; aprovar lança R$ 300,00 no bonus_ledger.
--  4. Cria precadastros, owner_messages e cashback_uses (antes só
--     localStorage).
--  5. Apurações (rodar pelo dono/admin ou service_role, ex.: no fim do
--     mês): apurar_bonus_arranque(), apurar_bonus_lideranca('AAAA-MM'),
--     apurar_bonus_cliente('AAAA-MM'). Todas respeitam a ativação de
--     200 PP no mês do bônus: sem ativação, o lançamento entra como
--     'bloqueado_ativacao' e NÃO conta no saldo pagável.
--  6. Liga RLS nas tabelas de pagamento que estavam sem proteção
--     (service_role continua acessando; anon/authenticated não).
-- 
--  Decisões documentadas (pendentes do dono, leitura mais fiel ao
--  repasse de 10/12/2026):
--  - Liderança 1%: base = compras avulsas PAGAS da rede no mês (kit
--    NÃO entra: kit já paga bônus de indicação fixo; unilevel e
--    cashback também são só sobre avulsas). Elegível a partir de
--    Líder (PP acumulado >= 1.099, régua do site).
--  - Indicação de cliente +5 p.p.: base = pedidos pagos pelo link
--    cujo e-mail do comprador NÃO é de um consultor cadastrado
--    (compra de consultor da rede não entra). Saldo em produtos
--    (kind='cliente', payable=false), não vai para saque.
--  - PP do mês (ativação): PV do kit confirmado no mês + PV dos
--    pedidos pagos próprios no mês (coluna pv_total quando existe;
--    senão, estimativa total/2 — conferir com a exportação do banco).
-- 
--  ATENÇÃO: este arquivo NÃO reescreve office_summary nem
--  create_consultant_profile (o SQL deles só existe no banco). Para
--  exportar as definições, rode supabase/exportar-definicoes.sql.

-- ============ 1. Tabelas ============
create table if not exists public.bonus_ledger (
  id uuid primary key default gen_random_uuid(),
  consultant_code text not null,
  kind text not null, -- lideranca | arranque | cliente | treinamento
  amount numeric(12,2) not null,
  ym text not null, -- AAAA-MM do bônus
  description text not null,
  origin text,
  source_key text not null unique,
  status text not null default 'confirmado', -- confirmado | bloqueado_ativacao
  payable boolean not null default true, -- false = saldo em produtos
  created_at timestamptz not null default now()
);
create index if not exists bonus_ledger_code_idx
  on public.bonus_ledger (consultant_code, ym);

create table if not exists public.withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  consultant_code text not null,
  amount numeric(12,2) not null check (amount > 0),
  status text not null default 'solicitado', -- solicitado | pago | recusado
  note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists withdrawal_one_pending
  on public.withdrawal_requests (consultant_code)
  where status = 'solicitado';

create table if not exists public.trainings (
  id uuid primary key default gen_random_uuid(),
  trainer_code text not null,
  trainer_name text,
  training_date date not null,
  tema text not null,
  treinador text not null,
  pessoas int not null check (pessoas between 1 and 500),
  proof_type text not null default 'instagram',
  proof text not null,
  status text not null default 'pendente', -- pendente | aprovado | reprovado
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists trainings_no_dup
  on public.trainings (trainer_code, training_date, lower(tema))
  where status <> 'reprovado';

create table if not exists public.precadastros (
  id uuid primary key default gen_random_uuid(),
  sponsor_code text not null,
  nome text not null,
  cpf text not null unique,
  email text not null,
  celular text not null,
  linha int not null default 1 check (linha between 1 and 4),
  status text not null default 'pre-cadastro',
  created_at timestamptz not null default now()
);

create table if not exists public.owner_messages (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  body text not null,
  audience text not null default 'Todos',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.cashback_uses (
  id uuid primary key default gen_random_uuid(),
  consultant_code text not null,
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

-- RLS ligado em tudo; acesso só via RPC security definer abaixo
-- (anon/authenticated não leem as tabelas direto; service_role passa).
alter table public.bonus_ledger enable row level security;
alter table public.withdrawal_requests enable row level security;
alter table public.trainings enable row level security;
alter table public.precadastros enable row level security;
alter table public.owner_messages enable row level security;
alter table public.cashback_uses enable row level security;
grant select, insert, update, delete
  on public.bonus_ledger, public.withdrawal_requests, public.trainings,
     public.precadastros, public.owner_messages, public.cashback_uses
  to service_role;

-- ============ 2. Quem é o consultor logado ============
-- Casa o e-mail do login (auth) com o cadastro do consultor.
create or replace function public.my_consultant_code()
returns text
language sql
security definer
set search_path = public
stable
as $$
  select c.code from public.consultants c
   where c.code is not null
     and lower(c.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
   limit 1;
$$;

create or replace function public.is_vivarth_admin()
returns boolean
language plpgsql
security definer
set search_path = public
stable
as $func$
declare v boolean := false;
begin
  begin
    select coalesce(public.my_is_admin(), false) into v;
  exception when others then
    v := false;
  end;
  return coalesce(v, false)
      or coalesce(auth.jwt() ->> 'role', '') = 'service_role';
end;
$func$;

-- ============ 3. PP do mês e ativação (200 PP) ============
create or replace function public.kit_pv(p_kit text)
returns int language sql immutable as $$
  select case p_kit when 'Básico' then 299
                    when 'Intermediário' then 799
                    when 'Premium' then 1099 else 0 end;
$$;

-- PV dos pedidos pagos de um consultor num mês. Usa pv_total quando a
-- coluna existe; senão estima total/2 (PV dos produtos é ~metade do
-- preço no catálogo atual — conferir na exportação do banco).
create or replace function public.orders_pv_month(p_code text, p_ym text)
returns numeric
language plpgsql
security definer
set search_path = public
stable
as $func$
declare v numeric := 0; v_has_pv boolean;
begin
  select exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'orders'
                    and column_name = 'pv_total') into v_has_pv;
  if v_has_pv then
    execute 'select coalesce(sum(pv_total),0) from public.orders
              where consultant_code = $1 and status = ''pago''
                and to_char(created_at, ''YYYY-MM'') = $2'
      into v using p_code, p_ym;
  else
    select coalesce(sum(total) / 2, 0) into v from public.orders
     where consultant_code = p_code and status = 'pago'
       and to_char(created_at, 'YYYY-MM') = p_ym;
  end if;
  return coalesce(v, 0);
exception when others then
  return 0;
end;
$func$;

create or replace function public.pp_month(p_code text, p_ym text)
returns numeric
language plpgsql
security definer
set search_path = public
stable
as $func$
declare v_kit int := 0;
begin
  select case when payment_status = 'confirmado'
               and to_char(payment_confirmed_at, 'YYYY-MM') = p_ym
              then public.kit_pv(kit) else 0 end
    into v_kit
    from public.consultants where code = p_code;
  return coalesce(v_kit, 0) + public.orders_pv_month(p_code, p_ym);
end;
$func$;

create or replace function public.is_active_month(p_code text, p_ym text)
returns boolean language sql security definer set search_path = public stable as $$
  select public.pp_month(p_code, p_ym) >= 200;
$$;

-- PP acumulado (régua do Líder: >= 1.099).
create or replace function public.pp_total(p_code text)
returns numeric
language plpgsql
security definer
set search_path = public
stable
as $func$
declare v_kit int := 0; v_orders numeric := 0; v_has_pv boolean;
begin
  select case when payment_status = 'confirmado' then public.kit_pv(kit) else 0 end
    into v_kit from public.consultants where code = p_code;
  select exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'orders'
                    and column_name = 'pv_total') into v_has_pv;
  if v_has_pv then
    execute 'select coalesce(sum(pv_total),0) from public.orders
              where consultant_code = $1 and status = ''pago'''
      into v_orders using p_code;
  else
    select coalesce(sum(total) / 2, 0) into v_orders from public.orders
     where consultant_code = p_code and status = 'pago';
  end if;
  return coalesce(v_kit, 0) + coalesce(v_orders, 0);
exception when others then
  return coalesce(v_kit, 0);
end;
$func$;

-- ============ 4. Extrato do consultor (bonus_ledger) ============
create or replace function public.my_bonus_ledger()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $func$
declare v_code text := public.my_consultant_code();
begin
  if v_code is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'created_at', created_at, 'kind', kind, 'amount', amount,
             'ym', ym, 'description', description, 'origin', origin,
             'status', status, 'payable', payable)
           order by created_at desc)
      from public.bonus_ledger where consultant_code = v_code
  ), '[]'::jsonb);
end;
$func$;

-- ============ 5. Saque no servidor ============
create or replace function public.request_withdrawal(p_amount numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_code text := public.my_consultant_code();
  v_docs text; v_row public.withdrawal_requests;
begin
  if v_code is null then raise exception 'login de consultor necessário'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'valor inválido'; end if;
  select docs_status into v_docs from public.consultants where code = v_code;
  if v_docs is distinct from 'aprovado' then
    raise exception 'documentos ainda não aprovados';
  end if;
  insert into public.withdrawal_requests (consultant_code, amount)
  values (v_code, round(p_amount, 2))
  returning * into v_row;
  return to_jsonb(v_row);
exception when unique_violation then
  raise exception 'já existe um saque solicitado aguardando o dono';
end;
$func$;

create or replace function public.my_withdrawals()
returns jsonb
language plpgsql security definer set search_path = public stable
as $func$
declare v_code text := public.my_consultant_code();
begin
  if v_code is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(to_jsonb(w) order by created_at desc)
                     from public.withdrawal_requests w
                    where consultant_code = v_code), '[]'::jsonb);
end;
$func$;

create or replace function public.owner_withdrawals()
returns jsonb
language plpgsql security definer set search_path = public stable
as $func$
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  return coalesce((select jsonb_agg(to_jsonb(w) order by created_at desc)
                     from public.withdrawal_requests w), '[]'::jsonb);
end;
$func$;

create or replace function public.decide_withdrawal(p_id uuid, p_status text, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $func$
declare v_row public.withdrawal_requests;
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  if p_status not in ('pago', 'recusado') then raise exception 'status inválido'; end if;
  update public.withdrawal_requests
     set status = p_status, note = p_note, decided_at = now()
   where id = p_id and status = 'solicitado'
  returning * into v_row;
  if v_row is null then raise exception 'saque não encontrado ou já decidido'; end if;
  return to_jsonb(v_row);
end;
$func$;

-- ============ 6. Treinamento no servidor ============
create or replace function public.register_training(
  p_date date, p_tema text, p_treinador text, p_pessoas int,
  p_proof_type text, p_proof text)
returns jsonb
language plpgsql security definer set search_path = public
as $func$
declare
  v_code text := public.my_consultant_code();
  v_nome text; v_row public.trainings;
begin
  if v_code is null then raise exception 'login de consultor necessário'; end if;
  if p_date is null or p_date > current_date then raise exception 'data inválida'; end if;
  if length(trim(coalesce(p_tema, ''))) < 3 then raise exception 'informe o tema'; end if;
  if length(trim(coalesce(p_treinador, ''))) < 3 then raise exception 'informe quem treinou'; end if;
  if p_pessoas is null or p_pessoas < 1 or p_pessoas > 500 then
    raise exception 'informe quantas pessoas participaram (1 a 500)';
  end if;
  if length(trim(coalesce(p_proof, ''))) < 3 then raise exception 'informe a prova'; end if;
  select nome into v_nome from public.consultants where code = v_code;
  insert into public.trainings
    (trainer_code, trainer_name, training_date, tema, treinador, pessoas, proof_type, proof)
  values (v_code, v_nome, p_date, trim(p_tema), trim(p_treinador), p_pessoas,
          coalesce(nullif(trim(p_proof_type), ''), 'instagram'), trim(p_proof))
  returning * into v_row;
  return to_jsonb(v_row);
exception when unique_violation then
  raise exception 'este treinamento já está registrado (mesma data e tema)';
end;
$func$;

create or replace function public.my_trainings()
returns jsonb
language plpgsql security definer set search_path = public stable
as $func$
declare v_code text := public.my_consultant_code();
begin
  if v_code is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(to_jsonb(t) order by created_at desc)
                     from public.trainings t where trainer_code = v_code), '[]'::jsonb);
end;
$func$;

create or replace function public.owner_trainings()
returns jsonb
language plpgsql security definer set search_path = public stable
as $func$
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  return coalesce((select jsonb_agg(to_jsonb(t) order by created_at desc)
                     from public.trainings t), '[]'::jsonb);
end;
$func$;

-- Aprovar treinamento lança o bônus de R$ 300,00 no bonus_ledger
-- (uma vez só, pela source_key). Reprovar não lança nada.
create or replace function public.decide_training(p_id uuid, p_status text)
returns jsonb
language plpgsql security definer set search_path = public
as $func$
declare v_row public.trainings; v_ym text;
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  if p_status not in ('aprovado', 'reprovado') then raise exception 'status inválido'; end if;
  update public.trainings
     set status = p_status, decided_at = now()
   where id = p_id and status = 'pendente'
  returning * into v_row;
  if v_row is null then raise exception 'treinamento não encontrado ou já decidido'; end if;
  if p_status = 'aprovado' then
    v_ym := to_char(now(), 'YYYY-MM');
    insert into public.bonus_ledger
      (consultant_code, kind, amount, ym, description, origin, source_key, status, payable)
    values (v_row.trainer_code, 'treinamento', 300.00, v_ym,
            'Bônus de treinamento — ' || v_row.tema,
            'Treinamento "' || v_row.tema || '" em ' || v_row.training_date
              || ', prova ' || v_row.proof_type || ' (' || v_row.proof
              || '), aprovado pelo dono.',
            'treinamento:' || v_row.id::text,
            case when public.is_active_month(v_row.trainer_code, v_ym)
                 then 'confirmado' else 'bloqueado_ativacao' end,
            true)
    on conflict (source_key) do nothing;
  end if;
  return to_jsonb(v_row);
end;
$func$;

-- ============ 7. Pré-cadastro, mensagens do dono, cashback ============
create or replace function public.register_precadastro(
  p_nome text, p_cpf text, p_email text, p_celular text, p_linha int default 1)
returns jsonb
language plpgsql security definer set search_path = public
as $func$
declare v_code text := public.my_consultant_code(); v_row public.precadastros;
begin
  if v_code is null then raise exception 'login de consultor necessário'; end if;
  insert into public.precadastros (sponsor_code, nome, cpf, email, celular, linha)
  values (v_code, trim(p_nome), regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'),
          lower(trim(p_email)), trim(p_celular),
          least(4, greatest(1, coalesce(p_linha, 1))))
  returning * into v_row;
  return to_jsonb(v_row);
exception when unique_violation then
  raise exception 'esta pessoa já tem um pré-cadastro';
end;
$func$;

create or replace function public.my_precadastros()
returns jsonb
language plpgsql security definer set search_path = public stable
as $func$
declare v_code text := public.my_consultant_code();
begin
  if v_code is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(to_jsonb(p) order by created_at desc)
                     from public.precadastros p where sponsor_code = v_code), '[]'::jsonb);
end;
$func$;

create or replace function public.send_owner_message(p_body text, p_audience text default 'Todos')
returns jsonb
language plpgsql security definer set search_path = public
as $func$
declare v_row public.owner_messages;
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  if length(trim(coalesce(p_body, ''))) < 3 then raise exception 'escreva a mensagem'; end if;
  insert into public.owner_messages (body, audience)
  values (trim(p_body), coalesce(nullif(trim(p_audience), ''), 'Todos'))
  returning * into v_row;
  return to_jsonb(v_row);
end;
$func$;

create or replace function public.delete_owner_message(p_id uuid)
returns boolean
language plpgsql security definer set search_path = public
as $func$
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  update public.owner_messages set active = false where id = p_id;
  return found;
end;
$func$;

create or replace function public.owner_messages_list()
returns jsonb
language sql security definer set search_path = public stable
as $$
  select coalesce(jsonb_agg(to_jsonb(m) order by created_at desc), '[]'::jsonb)
    from public.owner_messages m where active;
$$;

create or replace function public.use_cashback(p_amount numeric)
returns jsonb
language plpgsql security definer set search_path = public
as $func$
declare v_code text := public.my_consultant_code(); v_row public.cashback_uses;
begin
  if v_code is null then raise exception 'login de consultor necessário'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'valor inválido'; end if;
  insert into public.cashback_uses (consultant_code, amount)
  values (v_code, round(p_amount, 2)) returning * into v_row;
  return to_jsonb(v_row);
end;
$func$;

create or replace function public.my_cashback_uses()
returns jsonb
language plpgsql security definer set search_path = public stable
as $func$
declare v_code text := public.my_consultant_code();
begin
  if v_code is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(to_jsonb(u) order by created_at desc)
                     from public.cashback_uses u where consultant_code = v_code), '[]'::jsonb);
end;
$func$;

-- ============ 8. Apurações (dono/admin ou service_role) ============
-- Arranque 72h: R$ 50,00 para quem teve o primeiro direto confirmado
-- dentro de 72h após o próprio cadastro. Uma vez por consultor.
create or replace function public.apurar_bonus_arranque()
returns int
language plpgsql security definer set search_path = public
as $func$
declare v_n int := 0; r record; v_ym text;
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  for r in
    select sp.code as sponsor, sp.nome as sponsor_nome,
           d.code as direct_code, d.nome as direct_nome, d.created_at as direct_at
      from public.consultants sp
      join lateral (
        select c.code, c.nome, c.created_at
          from public.consultants c
         where c.sponsor_code = sp.code and c.code is not null
           and c.code <> sp.code
           and c.payment_status = 'confirmado'
           and c.created_at >= sp.created_at
           and c.created_at <= sp.created_at + interval '72 hours'
           and coalesce(c.cpf, '') <> coalesce(sp.cpf, '')
         order by c.created_at limit 1
      ) d on true
     where sp.code is not null
  loop
    v_ym := to_char(r.direct_at, 'YYYY-MM');
    insert into public.bonus_ledger
      (consultant_code, kind, amount, ym, description, origin, source_key, status, payable)
    values (r.sponsor, 'arranque', 50.00, v_ym,
            'Bônus de arranque (72h) — primeiro direto',
            'Primeiro direto ' || r.direct_nome || ' (' || r.direct_code || ') em '
              || to_char(r.direct_at, 'YYYY-MM-DD') || ', dentro de 72h após o cadastro.',
            'arranque:' || r.sponsor,
            case when public.is_active_month(r.sponsor, v_ym)
                 then 'confirmado' else 'bloqueado_ativacao' end,
            true)
    on conflict (source_key) do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end;
$func$;

-- Liderança 1%: base = compras avulsas PAGAS da rede inteira no mês
-- (pedidos pagos de qualquer descendente; kit não entra). Elegível:
-- PP acumulado >= 1.099 (Líder). Sem ativação no mês, bloqueia.
create or replace function public.apurar_bonus_lideranca(p_ym text)
returns int
language plpgsql security definer set search_path = public
as $func$
declare v_n int := 0; r record;
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  if p_ym is null or p_ym !~ '^\d{4}-\d{2}$' then raise exception 'informe o mês AAAA-MM'; end if;
  for r in
    with recursive rede as (
      select c.code as root, c.code as member, 0 as lvl
        from public.consultants c where c.code is not null
      union all
      select r.root, c.code, r.lvl + 1
        from rede r
        join public.consultants c on c.sponsor_code = r.member
       where c.code is not null and c.code <> r.root and r.lvl < 50
    ),
    base as (
      select r.root, coalesce(sum(o.total), 0) as vendas
        from rede r
        join public.orders o on o.consultant_code = r.member
       where r.lvl >= 1 and o.status = 'pago'
         and to_char(o.created_at, 'YYYY-MM') = p_ym
       group by r.root
    )
    select b.root, b.vendas from base b where b.vendas > 0
  loop
    if public.pp_total(r.root) < 1099 then continue; end if;
    insert into public.bonus_ledger
      (consultant_code, kind, amount, ym, description, origin, source_key, status, payable)
    values (r.root, 'lideranca', round(r.vendas * 0.01, 2), p_ym,
            'Bônus de liderança — 1% das vendas avulsas da rede',
            'Vendas avulsas pagas da rede em ' || p_ym || ': R$ '
              || to_char(r.vendas, 'FM999999990.00') || ' x 1%. Kit não entra na base.',
            'lideranca:' || r.root || ':' || p_ym,
            case when public.is_active_month(r.root, p_ym)
                 then 'confirmado' else 'bloqueado_ativacao' end,
            true)
    on conflict (source_key) do update
       set amount = excluded.amount, origin = excluded.origin,
           status = excluded.status;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$func$;

-- Indicação de cliente +5 p.p.: base = pedidos pagos pelo link
-- (consultant_code = patrocinador do link) cujo e-mail do comprador
-- não é de consultor cadastrado. Saldo em produtos (payable=false).
create or replace function public.apurar_bonus_cliente(p_ym text)
returns int
language plpgsql security definer set search_path = public
as $func$
declare v_n int := 0; r record;
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  if p_ym is null or p_ym !~ '^\d{4}-\d{2}$' then raise exception 'informe o mês AAAA-MM'; end if;
  for r in
    select o.consultant_code as code, coalesce(sum(o.total), 0) as vendas,
           count(*) as pedidos
      from public.orders o
     where o.status = 'pago'
       and to_char(o.created_at, 'YYYY-MM') = p_ym
       and o.consultant_code is not null
       and not exists (select 1 from public.consultants c
                        where lower(c.email) = lower(coalesce(o.customer_email, '')))
     group by o.consultant_code
    having coalesce(sum(o.total), 0) > 0
  loop
    insert into public.bonus_ledger
      (consultant_code, kind, amount, ym, description, origin, source_key, status, payable)
    values (r.code, 'cliente', round(r.vendas * 0.05, 2), p_ym,
            'Bônus de indicação de cliente — cashback extra 5 p.p.',
            r.pedidos || ' pedido(s) de cliente pelo link em ' || p_ym || ': R$ '
              || to_char(r.vendas, 'FM999999990.00')
              || ' x 5 pontos percentuais (saldo em produtos).',
            'cliente:' || r.code || ':' || p_ym,
            case when public.is_active_month(r.code, p_ym)
                 then 'confirmado' else 'bloqueado_ativacao' end,
            false)
    on conflict (source_key) do update
       set amount = excluded.amount, origin = excluded.origin,
           status = excluded.status;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$func$;

-- ============ 9. Permissões das RPCs ============
revoke all on function public.my_consultant_code() from public;
revoke all on function public.is_vivarth_admin() from public;
revoke all on function public.kit_pv(text) from public;
revoke all on function public.orders_pv_month(text, text) from public;
revoke all on function public.pp_month(text, text) from public;
revoke all on function public.is_active_month(text, text) from public;
revoke all on function public.pp_total(text) from public;
grant execute on function public.my_bonus_ledger() to authenticated, service_role;
grant execute on function public.request_withdrawal(numeric) to authenticated, service_role;
grant execute on function public.my_withdrawals() to authenticated, service_role;
grant execute on function public.owner_withdrawals() to authenticated, service_role;
grant execute on function public.decide_withdrawal(uuid, text, text) to authenticated, service_role;
grant execute on function public.register_training(date, text, text, int, text, text) to authenticated, service_role;
grant execute on function public.my_trainings() to authenticated, service_role;
grant execute on function public.owner_trainings() to authenticated, service_role;
grant execute on function public.decide_training(uuid, text) to authenticated, service_role;
grant execute on function public.register_precadastro(text, text, text, text, int) to authenticated, service_role;
grant execute on function public.my_precadastros() to authenticated, service_role;
grant execute on function public.send_owner_message(text, text) to authenticated, service_role;
grant execute on function public.delete_owner_message(uuid) to authenticated, service_role;
grant execute on function public.owner_messages_list() to anon, authenticated, service_role;
grant execute on function public.use_cashback(numeric) to authenticated, service_role;
grant execute on function public.my_cashback_uses() to authenticated, service_role;
grant execute on function public.apurar_bonus_arranque() to authenticated, service_role;
grant execute on function public.apurar_bonus_lideranca(text) to authenticated, service_role;
grant execute on function public.apurar_bonus_cliente(text) to authenticated, service_role;

-- ============ 10. RLS nas tabelas de pagamento ============
-- Liga RLS onde ainda não há. As Edge Functions usam service_role
-- (passa por cima do RLS); anon/authenticated deixam de ler direto.
do $do$
declare t text;
begin
  foreach t in array array['pix_charges','pix_events','email_log',
                           'card_charges','card_events',
                           'cielo_pix_charges','cielo_pix_events']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('grant select, insert, update, delete on public.%I to service_role', t);
      execute format('revoke all on public.%I from anon, authenticated', t);
    end if;
  end loop;
end;
$do$;

notify pgrst, 'reload schema';

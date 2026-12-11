-- Vivarth — Blindagem de segurança (11/12/2026).
-- RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth). Idempotente.
-- Pode rodar mais de uma vez sem quebrar nada.
--
-- O QUE ESTE ARQUIVO FAZ:
-- 1. AUDITORIA (só leitura): lista tabelas públicas SEM RLS, políticas
--    existentes e permissões da chave pública (anon). Confira o
--    resultado: tabela sensível sem RLS = qualquer pessoa com a chave
--    pública do site lê/escreve nela direto pela API.
-- 2. Liga RLS nas tabelas sensíveis conhecidas (se existirem) e tira
--    o acesso direto de anon/authenticated nelas. O site NÃO acessa
--    essas tabelas direto: tudo passa por RPC security definer ou
--    pela service_role das Edge Functions.
-- 3. favorites: políticas de "só as minhas linhas" (o coração do
--    site grava direto na tabela com o login do cliente).
-- 4. track_order(p_order_no): rastreamento por RPC devolvendo SÓ
--    número/total/status/envio — sem nome, endereço, e-mail ou CPF.
--    (Hoje o site lê a tabela orders direto; depois deste SQL ele
--    prefere a RPC. Se a tabela orders tiver política pública de
--    leitura, REMOVA essa política depois de rodar este arquivo —
--    ver o aviso no fim.)
-- 5. RPCs de dono: tira a execução de anon/public (só login
--    autenticado chama, e a função ainda confere is_vivarth_admin).
--
-- O QUE ESTE ARQUIVO NÃO FAZ (manual, no painel do Supabase):
-- - Authentication > Settings: manter "Confirm email" ligado se
--   possível, senha mínima 6+, e os limites de tentativas (rate
--   limits) nos padrões ou mais baixos.
-- - Nunca colocar service_role key no site/GitHub. No site só vai a
--   chave pública sb_publishable_... (ela é pública por desenho; a
--   proteção de verdade é RLS + RPC conferindo quem chama).

-- ============ 1. Auditoria (leitura) ============
-- Tabelas públicas sem RLS (esperado: nenhuma sensível):
select c.relname as tabela_sem_rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
 order by 1;

-- Políticas existentes (confira políticas "using (true)" em tabela
-- sensível — isso libera leitura para qualquer login):
select schemaname, tablename, policyname, roles, cmd, qual
  from pg_policies
 where schemaname = 'public'
 order by tablename, policyname;

-- ============ 2. RLS + sem acesso direto nas sensíveis ============
do $$
declare t text;
begin
  foreach t in array array[
    'vivarth_admins','bonus_ledger','withdrawal_requests','trainings',
    'precadastros','owner_messages','cashback_uses','card_charges',
    'card_events','cielo_pix_charges','cielo_pix_events','pix_charges',
    'pix_events','email_log','password_reset_codes','customers',
    'consultants','orders','points_ledger','kit_payments'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
    end if;
  end loop;
end $$;

-- Acesso direto negado para anon/authenticated nas tabelas que o
-- site só alcança via RPC/service_role. NÃO inclui favorites (o
-- cliente grava direto, com política própria abaixo) nem orders
-- (rastreamento antigo lê direto até a política ser removida — ver
-- aviso no fim; a RPC track_order é o caminho novo).
do $$
declare t text;
begin
  foreach t in array array[
    'vivarth_admins','bonus_ledger','withdrawal_requests','trainings',
    'precadastros','owner_messages','cashback_uses','card_charges',
    'card_events','cielo_pix_charges','cielo_pix_events','pix_charges',
    'pix_events','email_log','password_reset_codes','customers',
    'consultants','points_ledger','kit_payments'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('revoke all on public.%I from anon, authenticated', t);
      execute format('grant select, insert, update, delete on public.%I to service_role', t);
    end if;
  end loop;
end $$;

-- ============ 3. favorites: só as próprias linhas ============
do $$
begin
  if to_regclass('public.favorites') is not null then
    execute 'alter table public.favorites enable row level security';
    execute 'revoke all on public.favorites from anon';
    execute 'grant select, insert, delete on public.favorites to authenticated';
    execute 'drop policy if exists favorites_select_own on public.favorites';
    execute 'drop policy if exists favorites_insert_own on public.favorites';
    execute 'drop policy if exists favorites_delete_own on public.favorites';
    execute 'create policy favorites_select_own on public.favorites for select to authenticated using (user_id = auth.uid())';
    execute 'create policy favorites_insert_own on public.favorites for insert to authenticated with check (user_id = auth.uid())';
    execute 'create policy favorites_delete_own on public.favorites for delete to authenticated using (user_id = auth.uid())';
  end if;
end $$;

-- ============ 4. Rastreamento mínimo por RPC ============
create or replace function public.track_order(p_order_no text)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $func$
declare v jsonb;
begin
  if p_order_no is null or length(trim(p_order_no)) < 4 then
    return null;
  end if;
  select jsonb_build_object(
           'order_no', o.order_no,
           'total', o.total,
           'status', o.status,
           'payment', o.payment,
           'created_at', o.created_at,
           'fulfillment_status', to_jsonb(o) ->> 'fulfillment_status',
           'tracking_code', to_jsonb(o) ->> 'tracking_code')
    into v
    from public.orders o
   where upper(o.order_no) = upper(trim(p_order_no))
   limit 1;
  return v;
end;
$func$;
revoke all on function public.track_order(text) from public;
grant execute on function public.track_order(text) to anon, authenticated;

-- ============ 5. RPCs de dono: anon não executa ============
-- (A função continua conferindo is_vivarth_admin por dentro; isto é
-- a segunda tranca. Assinaturas conferidas pelo nome: revoga de
-- todas as sobrecargas existentes.)
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in (
         'admin_panel_data','admin_set_order_shipping',
         'admin_list_consultants','admin_approve_consultant',
         'admin_reject_consultant','decide_withdrawal',
         'decide_training','send_owner_message','delete_owner_message',
         'apurar_bonus_arranque','apurar_bonus_lideranca',
         'apurar_bonus_cliente','is_vivarth_admin')
  loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';

-- ============ AVISO FINAL (manual, depois de rodar) ============
-- Confira na auditoria (passo 1) se a tabela orders tem política de
-- leitura pública (roles {anon} ou qual = true). Se tiver, qualquer
-- pessoa com a chave pública consegue listar pedidos com nome,
-- endereço e contato direto pela API. Com a RPC track_order no ar e
-- o site atualizado, essa política pode ser removida:
--   drop policy if exists "NOME_DA_POLITICA" on public.orders;
--   revoke select on public.orders from anon;
-- (Não removemos aqui automaticamente para não quebrar o
-- rastreamento de uma versão antiga do site ainda em cache.)

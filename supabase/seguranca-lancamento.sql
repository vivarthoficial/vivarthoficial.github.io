-- Vivarth — Blindagem de lançamento (13/12/2026).
-- RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth) ANTES de divulgar
-- o site. Idempotente: pode rodar mais de uma vez.
--
-- POR QUE: auditoria de segurança de 13/12/2026 encontrou dois
-- caminhos que precisam fechar antes do lançamento:
--
-- 1. confirm_kit_payment_simulated: RPC antiga do pagamento
--    SIMULADO, ainda executável por qualquer login autenticado se o
--    supabase.sql original foi rodado e nunca revogado. O site atual
--    NÃO chama mais essa função, mas quem criasse uma conta e
--    chamasse a RPC direto pela API marcaria o próprio kit como
--    "confirmado" e receberia ID de consultor sem pagar. Aqui ela
--    perde a execução de anon/authenticated/public (só service_role,
--    que é a chave secreta das Edge Functions).
--
-- 2. Tabela orders legível pela chave pública (anon): o rastreio
--    antigo lia a tabela direto. O site atual rastreia só pela RPC
--    track_order (número/total/status/envio, sem dados pessoais),
--    então a leitura pública da tabela pode fechar: remove políticas
--    de SELECT para anon/public em orders e revoga o SELECT de anon.
--    A política do cliente logado (só os próprios pedidos) e a do
--    dono continuam valendo.
--
-- Também reforça RLS + sem acesso direto nas tabelas de cobrança
-- (card_charges e afins), repetindo a proteção de seguranca.sql para
-- o caso de alguma tabela ter nascido depois dela.
--
-- O QUE ESTE ARQUIVO NÃO FAZ (manual, no painel do Supabase):
-- - Authentication: confirmar e-mail ligado, senha mínima forte,
--   rate limits baixos e, quando der, CAPTCHA no cadastro/login.
-- - Nunca colocar service_role/secret no site ou no GitHub. No site
--   só a chave pública; a proteção real é RLS + RPC conferindo quem
--   chama + Edge Function validando valor no servidor.

-- ============ 1. Fecha o pagamento simulado do kit ============
do $$
begin
  if to_regprocedure('public.confirm_kit_payment_simulated(text)') is not null then
    execute 'revoke all on function public.confirm_kit_payment_simulated(text) from public, anon, authenticated';
    execute 'grant execute on function public.confirm_kit_payment_simulated(text) to service_role';
  end if;
end $$;

-- ============ 2. Orders: sem leitura pública direta ============
do $$
declare r record;
begin
  if to_regclass('public.orders') is not null then
    execute 'alter table public.orders enable row level security';
    -- Remove só políticas de leitura abertas a anon/public. Políticas
    -- de authenticated (próprios pedidos / dono) ficam intactas.
    for r in
      select policyname
        from pg_policies
       where schemaname = 'public'
         and tablename = 'orders'
         and cmd in ('SELECT', 'ALL')
         and (roles @> array['anon']::name[]
              or roles @> array['public']::name[])
    loop
      execute format('drop policy if exists %I on public.orders', r.policyname);
    end loop;
    execute 'revoke select on public.orders from anon';
  end if;
end $$;

-- ============ 3. Cobranças: RLS + sem acesso direto ============
do $$
declare t text;
begin
  foreach t in array array[
    'card_charges','card_events','cielo_pix_charges','cielo_pix_events',
    'pix_charges','pix_events','password_reset_codes','email_log'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('revoke all on public.%I from anon, authenticated', t);
      execute format('grant select, insert, update, delete on public.%I to service_role', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';

-- ============ Conferência (leitura, rodar depois) ============
-- Esperado: nenhuma tabela sensível sem RLS e nenhuma política
-- SELECT para anon/public em orders/consultants/customers.
select c.relname as tabela_sem_rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
 order by 1;

select tablename, policyname, roles, cmd, qual
  from pg_policies
 where schemaname = 'public'
   and tablename in ('orders','consultants','customers')
 order by tablename, policyname;

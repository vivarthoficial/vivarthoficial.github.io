-- Vivarth — Exportar as definições das regras centrais do banco
-- (auditoria de rastreabilidade, 11/12/2026).
--
-- POR QUE: office_summary, create_consultant_profile, create_order
-- original e points_ledger só existem no banco Supabase — o SQL
-- deles não está no repositório. Sem exportar, não dá para auditar
-- percentuais, anti-fraude nem a trava de ativação dentro deles.
--
-- COMO: rode cada consulta no SQL Editor do Supabase (projeto
-- Vivarth) e salve o resultado em
-- supabase/definicoes-banco.sql no repositório (com data no topo).
-- Não altere nada no banco com este arquivo: é só leitura.

-- 1. Definição de todas as funções públicas do projeto:
select p.proname,
       pg_get_function_identity_arguments(p.oid) as argumentos,
       pg_get_functiondef(p.oid) as definicao
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
 order by p.proname;

-- 2. Colunas das tabelas centrais (confere pv_total, customer_email,
--    consultant_code etc. usados por rastreabilidade.sql):
select table_name, column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public'
   and table_name in ('consultants', 'orders', 'points_ledger',
                      'admins', 'promoters')
 order by table_name, ordinal_position;

-- 3. Triggers (points_ledger costuma ser alimentado por trigger):
select event_object_table, trigger_name, event_manipulation,
       action_timing, action_statement
  from information_schema.triggers
 where trigger_schema = 'public'
 order by event_object_table, trigger_name;

-- 4. RLS ligado ou não, tabela por tabela:
select relname as tabela, relrowsecurity as rls_ligado
  from pg_class
 where relnamespace = 'public'::regnamespace and relkind = 'r'
 order by relname;

-- 5. Políticas RLS existentes:
select tablename, policyname, cmd, roles, qual, with_check
  from pg_policies
 where schemaname = 'public'
 order by tablename, policyname;

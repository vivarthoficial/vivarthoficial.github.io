// Vivarth — Frete no total do pedido (create_order com frete).
// RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth). Idempotente.
// Problema: o site mostra o total COM frete na confirmação do pedido,
// mas o RPC create_order original não recebia o frete — orders.total
// ficava só com os produtos e a cobrança (Pix e cartão) saía menor
// que o total mostrado ao cliente.
//
// Como o SQL do create_order original não está no repositório (só no
// banco), esta migração NÃO reescreve o corpo dele: cria uma
// SOBRECARGA com 4 parâmetros novos que chama o create_order original
// e soma o frete no total do pedido criado. O PostgREST escolhe a
// sobrecarga pelos parâmetros enviados (documentado em
// docs.postgrest.org — "Overloaded functions"). ATENÇÃO: os 4
// parâmetros de frete NÃO têm valor padrão — e não podem ter. O
// PostgreSQL NÃO prefere a função de 8 argumentos quando existe uma
// sobrecarga de 12 com padrões: uma chamada com 8 argumentos passa a
// ser ambígua ("function create_order(...) is not unique", verificado
// em PostgreSQL 16 local), o que quebraria tanto a chamada interna da
// sobrecarga ao original quanto as chamadas antigas de 8 args do
// site (o fallback). Sem padrões, 8 args só casam com o original e
// 12 args só casam com a sobrecarga. O site sempre envia os 12
// argumentos quando usa a sobrecarga, então nada muda para ele.
// O site passa o frete que já calcula (tabela por região, grátis
// acima de R$ 149,99); enquanto este SQL não for rodado, o site volta
// ao create_order original (sem frete) para não travar a venda.
// ANTES DE RODAR, confira a definição atual no banco:
//   select pg_get_functiondef(oid) from pg_proc where proname = 'create_order';
// Definição real verificada no banco em 10/12/2026 (pg_get_functiondef
// + teste no SQL Editor): uma única sobrecarga,
//   create_order(p_customer_name text, p_address text, p_payment text,
//     p_items jsonb, p_coupon text DEFAULT NULL,
//     p_consultant_code text DEFAULT NULL,
//     p_customer_email text DEFAULT NULL,
//     p_customer_phone text DEFAULT NULL) returns jsonb,
// que devolve o order_no DENTRO de um jsonb
// (jsonb_build_object('order_no', ...)), não como coluna de uma linha
// de public.orders. Por isso a sobrecarga extrai o número com
// ->>'order_no': "select o.order_no ... from create_order(...) as o"
// falha com ERROR 42703 (column o.order_no does not exist). O site lê
// o número em r.data.order_no, que funciona nos dois casos (jsonb do
// original e linha de orders da sobrecarga).

alter table public.orders
  add column if not exists freight numeric(12,2),
  add column if not exists freight_origin_cep text,
  add column if not exists freight_dest_cep text,
  add column if not exists freight_uf text;

create function public.create_order(
  p_customer_name text,
  p_address text,
  p_payment text,
  p_items jsonb,
  p_coupon text,
  p_consultant_code text,
  p_customer_email text,
  p_customer_phone text,
  p_freight numeric,
  p_freight_origin_cep text,
  p_freight_dest_cep text,
  p_freight_uf text
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_order_no text;
  v_row public.orders;
begin
  -- Cria o pedido com a regra original (8 argumentos: número do
  -- pedido, desconto do cupom, PV, patrocinador) e depois soma o
  -- frete no total. O total cobrado (Pix e cartão) passa a ser igual
  -- ao total mostrado ao cliente na confirmação do pedido.
  -- O create_order original devolve o order_no DENTRO de um jsonb
  -- (jsonb_build_object('order_no', ...)), não como coluna de uma
  -- linha: "select o.order_no ... from create_order(...) as o" falha
  -- com ERROR 42703 (column o.order_no does not exist), verificado
  -- no SQL Editor em 10/12/2026. Extrai do jsonb com ->>'order_no'.
  select (public.create_order(
      p_customer_name, p_address, p_payment, p_items,
      p_coupon, p_consultant_code, p_customer_email, p_customer_phone
    ))->>'order_no'
    into v_order_no;
  if v_order_no is null then
    raise exception 'create_order: pedido não criado';
  end if;
  update public.orders
     set total = coalesce(total, 0) + greatest(coalesce(p_freight, 0), 0),
         freight = greatest(coalesce(p_freight, 0), 0),
         freight_origin_cep = p_freight_origin_cep,
         freight_dest_cep = p_freight_dest_cep,
         freight_uf = p_freight_uf
   where order_no = v_order_no
   returning * into v_row;
  if v_row is null then
    raise exception 'create_order: pedido % não encontrado', v_order_no;
  end if;
  return v_row;
end;
$func$;

grant execute on function public.create_order(text, text, text, jsonb, text, text, text, text, numeric, text, text, text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';

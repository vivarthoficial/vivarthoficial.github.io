// Vivarth — Frete no total do pedido (create_order com frete).
// RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth). Idempotente.
// Problema: o site mostra o total COM frete na confirmação do pedido,
// mas o RPC create_order original não recebia o frete — orders.total
// ficava só com os produtos e a cobrança (Pix e cartão) saía menor
// que o total mostrado ao cliente.
//
// Como o SQL do create_order original não está no repositório (só no
// banco), esta migração NÃO reescreve o corpo dele: cria uma
// SOBRECARGA com 4 parâmetros novos (com valor padrão, então chamadas
// antigas continuam funcionando) que chama o create_order original e
// soma o frete no total do pedido criado. O PostgREST escolhe a
// sobrecarga pelos parâmetros enviados (documentado em
// docs.postgrest.org — "Overloaded functions"). O site passa o frete
// que já calcula (tabela por região, grátis acima de R$ 149,99);
// enquanto este SQL não for rodado, o site volta ao create_order
// original (sem frete) para não travar a venda.
// ANTES DE RODAR, confira a definição atual no banco:
//   select pg_get_functiondef(oid) from pg_proc where proname = 'create_order';
// Ela deve devolver uma única linha que retorna o pedido com order_no
// (é o que o site lê em r.data.order_no) — é o que a sobrecarga usa
// para achar o pedido criado.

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
  p_freight numeric default 0,
  p_freight_origin_cep text default null,
  p_freight_dest_cep text default null,
  p_freight_uf text default null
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
  select o.order_no
    into v_order_no
    from public.create_order(
      p_customer_name, p_address, p_payment, p_items,
      p_coupon, p_consultant_code, p_customer_email, p_customer_phone
    ) as o;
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

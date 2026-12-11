// Vivarth — Pedido pago aparece como pago no Rastrear Pedido.
// RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth) ANTES do redeploy
// da função card-charge.
//
// DIAGNÓSTICO (pedido VIV-1014, 11/12/2026): o cartão foi aprovado e
// a tela mostrou "Pagamento confirmado!", mas o #/rastrear continuou
// mostrando "aguardando pagamento". Duas causas:
//   1) A RPC confirm_card_payment marcava só card_status='2' e
//      card_paid_at — nunca atualizava orders.status, que ficava
//      'aguardando pagamento' para sempre. O Pix tinha o mesmo
//      problema (confirmPixOrder atualizava só pix_status/pix_paid_at;
//      corrigido no código da função, em handler.ts).
//   2) A página #/rastrear lia primeiro a cópia local (localStorage),
//      salva na criação do pedido com 'aguardando pagamento' e nunca
//      atualizada na confirmação (corrigido no site: o Supabase passa
//      a ser consultado primeiro e a cópia local é atualizada quando
//      o pagamento confirma).
// Esta RPC corrigida marca status='pago' junto com a confirmação.
// Idempotente (create or replace); a trava continua sendo
// card_paid_at IS NULL. Só a service_role executa (a função chama
// com a chave de serviço); anon e authenticated NÃO têm acesso.
create or replace function public.confirm_card_payment(p_order_no text, p_payment_id text)
returns text
language plpgsql
security definer
set search_path = public
as $func$
begin
  update public.orders
     set card_status = '2',
         card_paid_at = now(),
         status = 'pago'
   where order_no = p_order_no
     and card_payment_id = p_payment_id
     and card_paid_at is null;
  if found then
    return 'confirmed';
  end if;
  return 'already-paid';
end;
$func$;

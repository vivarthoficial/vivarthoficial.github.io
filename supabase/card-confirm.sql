// Vivarth — Confirmação de pagamento com cartão (Cielo) por RPC.
// RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth) ANTES do redeploy
// da função card-charge: a função chama estas RPCs na confirmação.
// Idempotente (create or replace).
//
// Por que RPC e não UPDATE direto na função: a confirmação do kit
// mexe em duas tabelas (card_charges + consultants) e emite o ID; numa
// RPC tudo acontece numa só transação, e a trava (paid_at IS NULL /
// card_paid_at IS NULL) impede confirmar duas vezes. A semântica
// espelha a confirmação simulada do kit
// (confirm_kit_payment_simulated): marca payment_status='confirmado',
// registra payment_confirmed_at e emite o código VIV + 6 dígitos
// (status='ativo', id_issued_at) quando o consultor ainda não tem ID.
// As colunas usadas em consultants (payment_status,
// payment_confirmed_at, code, status, id_issued_at) são as mesmas que
// o site já lê/grava — nenhuma coluna nova.
// Só a service_role executa (a função chama com a chave de serviço);
// anon e authenticated NÃO têm acesso.
// ATENÇÃO: tabelas sem RLS, como card_charges — revisar antes de produção.

-- Confirma um PEDIDO pago com cartão: marca card_status='2' e
-- card_paid_at. Devolve 'confirmed' na primeira confirmação e
-- 'already-paid' nas seguintes (ou quando pedido/pagamento não
-- conferem — a função já validou pedido e valor antes de chamar).
create or replace function public.confirm_card_payment(p_order_no text, p_payment_id text)
returns text
language plpgsql
security definer
set search_path = public
as $func$
begin
  update public.orders
     set card_status = '2',
         card_paid_at = now()
   where order_no = p_order_no
     and card_payment_id = p_payment_id
     and card_paid_at is null;
  if found then
    return 'confirmed';
  end if;
  return 'already-paid';
end;
$func$;

-- Confirma um KIT pago com cartão: marca a cobrança em card_charges
-- como paga, marca o consultor como confirmado e emite o ID quando
-- ele ainda não existe. Devolve {"result":"confirmed"|"already-paid",
-- "code":"VIV123456"|null} — o code é o ID emitido (ou o que já
-- existia). Idempotente pela trava em paid_at IS NULL.
create or replace function public.confirm_kit_card_payment(p_payment_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_consultant_id uuid;
  v_code text;
  v_tries int := 0;
  v_cand text;
begin
  -- Trava: só confirma a cobrança ainda não paga.
  update public.card_charges
     set status = '2',
         paid_at = now()
   where payment_id = p_payment_id
     and paid_at is null
  returning consultant_id into v_consultant_id;
  if not found then
    return jsonb_build_object('result', 'already-paid', 'code', null);
  end if;

  -- Marca o consultor como pago (mesmo efeito da confirmação simulada).
  update public.consultants
     set payment_status = 'confirmado',
         payment_confirmed_at = now()
   where id = v_consultant_id
     and payment_status is distinct from 'confirmado'
  returning code into v_code;

  -- Se o consultor já estava confirmado por outro caminho, o update
  -- acima não devolve nada: busca o código que ele já tem.
  if v_code is null then
    select code into v_code
      from public.consultants
     where id = v_consultant_id;
  end if;

  -- Sem ID ainda: emite um VIV + 6 dígitos, único (só grava quando o
  -- código ainda está vazio; em colisão, tenta outro, até 20 vezes).
  while v_code is null and v_tries < 20 loop
    v_tries := v_tries + 1;
    v_cand := 'VIV' || (100000 + floor(random() * 900000))::int::text;
    update public.consultants
       set code = v_cand,
           status = 'ativo',
           id_issued_at = now()
     where id = v_consultant_id
       and code is null;
    if found then
      v_code := v_cand;
    end if;
  end loop;

  return jsonb_build_object('result', 'confirmed', 'code', v_code);
end;
$func$;

revoke all on function public.confirm_card_payment(text, text) from public;
revoke all on function public.confirm_kit_card_payment(text) from public;
grant execute on function public.confirm_card_payment(text, text) to service_role;
grant execute on function public.confirm_kit_card_payment(text) to service_role;

notify pgrst, 'reload schema';

// Acesso ao banco usado pela função card-charge. A implementação real
// (Supabase service-role) fica em handler.ts (buildDeps); aqui ficam a
// interface, a lógica de confirmação idempotente e os testes (banco
// falso). Mesmo padrão da pix-charge: o pedido da loja vive em orders
// (colunas card_*) e a cobrança do kit vive em card_charges.

export interface CardOrderRow {
  order_no: string;
  total: number;
  /** Status mostrado no #/rastrear ('aguardando pagamento' | 'pago'). */
  status?: string | null;
  customer_email: string | null;
  customer_name: string | null;
  card_payment_id: string | null;
  card_status: string | null;
  card_paid_at: string | null;
  card_brand: string | null;
  card_last4: string | null;
  card_installments: number | null;
  /** Pix Cielo (colunas pix_* em orders). */
  pix_payment_id?: string | null;
  pix_status?: string | null;
  pix_txid?: string | null;
  pix_paid_at?: string | null;
  pix_expires_at?: string | null;
}

export interface CardChargeRow {
  payment_id: string;
  consultant_id: string;
  kit: string;
  amount: number;
  status: string;
  paid_at: string | null;
  brand: string | null;
  last4: string | null;
  installments: number | null;
}

/** Pedido da loja com Pix Cielo (colunas pix_* em orders). */
export interface PixOrderRow {
  order_no: string;
  total: number;
  pix_payment_id: string | null;
  pix_status: string | null;
  pix_txid: string | null;
  pix_paid_at: string | null;
  pix_expires_at: string | null;
}

/** Cobrança Pix do kit (tabela cielo_pix_charges). */
export interface PixChargeRow {
  payment_id: string;
  consultant_id: string;
  kit: string;
  amount: number;
  status: string;
  txid: string | null;
  expires_at: string | null;
  paid_at: string | null;
}

export interface CardDb {
  getOrderByNo(orderNo: string): Promise<CardOrderRow | null>;
  getOrderByPaymentId(paymentId: string): Promise<CardOrderRow | null>;
  saveCharge(
    orderNo: string,
    charge: {
      paymentId: string;
      status: number;
      brand?: string;
      last4?: string;
      installments?: number;
    },
  ): Promise<void>;
  /** Confirma o pedido; a trava é o UPDATE ... WHERE card_paid_at IS NULL. */
  confirmOrder(
    orderNo: string,
    paymentId: string,
  ): Promise<"confirmed" | "already-paid">;
  insertEvent(e: {
    paymentId: string;
    orderNo: string | null;
    changeType: number | null;
    amount: number;
    raw: unknown;
  }): Promise<void>;
  getKitChargeByPaymentId(paymentId: string): Promise<CardChargeRow | null>;
  /** Última cobrança de kit do consultor (para não cobrar duas vezes
   *  a mesma tentativa enquanto a anterior está pendente). */
  getLatestKitChargeByConsultantId(
    consultantId: string,
  ): Promise<CardChargeRow | null>;
  saveKitCharge(c: {
    paymentId: string;
    consultantId: string;
    kit: string;
    amount: number;
    status: number;
    brand?: string;
    last4?: string;
    installments?: number;
  }): Promise<void>;
  /** Confirma o kit: pagamento + emissão do ID (mesmo efeito do fluxo
   *  simulado confirm_kit_payment_simulated). Idempotente. */
  confirmKitCharge(
    paymentId: string,
  ): Promise<{ result: "confirmed" | "already-paid"; code: string | null }>;
  // --- Pix Cielo (colunas pix_* em orders, tabelas cielo_pix_*) ---
  getOrderByPixPaymentId(paymentId: string): Promise<PixOrderRow | null>;
  savePixCharge(
    orderNo: string,
    charge: {
      paymentId: string;
      status: number;
      txid?: string;
      expiresAt?: string;
    },
  ): Promise<void>;
  /** Confirma o pedido por Pix; a trava é o UPDATE ... WHERE
   *  pix_paid_at IS NULL. */
  confirmPixOrder(
    orderNo: string,
    paymentId: string,
  ): Promise<"confirmed" | "already-paid">;
  insertPixEvent(e: {
    paymentId: string;
    orderNo: string | null;
    changeType: number | null;
    amount: number;
    raw: unknown;
  }): Promise<void>;
  getPixChargeByPaymentId(paymentId: string): Promise<PixChargeRow | null>;
  /** Última cobrança Pix de kit do consultor (para não gerar outro QR
   *  enquanto o anterior está pendente). */
  getLatestPixChargeByConsultantId(
    consultantId: string,
  ): Promise<PixChargeRow | null>;
  saveKitPixCharge(c: {
    paymentId: string;
    consultantId: string;
    kit: string;
    amount: number;
    status: number;
    txid?: string;
    expiresAt?: string;
  }): Promise<void>;
  /** Confirma o kit por Pix: pagamento + emissão do ID. Idempotente. */
  confirmKitPixCharge(
    paymentId: string,
  ): Promise<{ result: "confirmed" | "already-paid"; code: string | null }>;
}

/** Confirma um pagamento de PEDIDO já validado pela Cielo (status 2 +
 *  valor igual ao pedido). Idempotente: confirmar pedido já pago não
 *  duplica nada. */
export async function confirmCardPayment(
  db: CardDb,
  ev: { paymentId: string; amount: number; raw: unknown },
): Promise<{
  result: "confirmed" | "already-paid" | "ignored";
  reason?: string;
}> {
  const order = await db.getOrderByPaymentId(ev.paymentId);
  if (!order) return { result: "ignored", reason: "payment-id-desconhecido" };
  if (Math.abs(Number(order.total) - ev.amount) > 0.01) {
    return { result: "ignored", reason: "valor-diferente" };
  }
  const res = await db.confirmOrder(order.order_no, ev.paymentId);
  await db
    .insertEvent({
      paymentId: ev.paymentId,
      orderNo: order.order_no,
      changeType: 1,
      amount: ev.amount,
      raw: ev.raw,
    })
    .catch(() => undefined);
  return { result: res };
}

/** Confirma um pagamento de KIT já validado pela Cielo. O pedido de kit
 *  não passa pela tabela orders: a cobrança vive em card_charges e a
 *  confirmação marca o consultor + emite o ID. */
export async function confirmKitCardPayment(
  db: CardDb,
  ev: { paymentId: string; amount: number; raw: unknown },
): Promise<{
  result: "confirmed" | "already-paid" | "ignored";
  reason?: string;
  code?: string | null;
}> {
  const charge = await db.getKitChargeByPaymentId(ev.paymentId);
  if (!charge) return { result: "ignored", reason: "payment-id-desconhecido" };
  if (Math.abs(Number(charge.amount) - ev.amount) > 0.01) {
    return { result: "ignored", reason: "valor-diferente" };
  }
  const res = await db.confirmKitCharge(ev.paymentId);
  await db
    .insertEvent({
      paymentId: ev.paymentId,
      orderNo: null,
      changeType: 1,
      amount: ev.amount,
      raw: ev.raw,
    })
    .catch(() => undefined);
  return { result: res.result, code: res.code };
}

/** Confirma um pagamento PIX de PEDIDO já validado pela Cielo (status 2
 *  + valor igual ao pedido). Espelha confirmCardPayment, nas colunas
 *  pix_*; idempotente pela trava em pix_paid_at IS NULL. */
export async function confirmPixPayment(
  db: CardDb,
  ev: { paymentId: string; amount: number; raw: unknown },
): Promise<{
  result: "confirmed" | "already-paid" | "ignored";
  reason?: string;
}> {
  const order = await db.getOrderByPixPaymentId(ev.paymentId);
  if (!order) return { result: "ignored", reason: "payment-id-desconhecido" };
  if (Math.abs(Number(order.total) - ev.amount) > 0.01) {
    return { result: "ignored", reason: "valor-diferente" };
  }
  const res = await db.confirmPixOrder(order.order_no, ev.paymentId);
  await db
    .insertPixEvent({
      paymentId: ev.paymentId,
      orderNo: order.order_no,
      changeType: 1,
      amount: ev.amount,
      raw: ev.raw,
    })
    .catch(() => undefined);
  return { result: res };
}

/** Confirma um pagamento PIX de KIT já validado pela Cielo. A cobrança
 *  vive em cielo_pix_charges e a confirmação marca o consultor + emite
 *  o ID, como no cartão. */
export async function confirmKitPixPayment(
  db: CardDb,
  ev: { paymentId: string; amount: number; raw: unknown },
): Promise<{
  result: "confirmed" | "already-paid" | "ignored";
  reason?: string;
  code?: string | null;
}> {
  const charge = await db.getPixChargeByPaymentId(ev.paymentId);
  if (!charge) return { result: "ignored", reason: "payment-id-desconhecido" };
  if (Math.abs(Number(charge.amount) - ev.amount) > 0.01) {
    return { result: "ignored", reason: "valor-diferente" };
  }
  const res = await db.confirmKitPixCharge(ev.paymentId);
  await db
    .insertPixEvent({
      paymentId: ev.paymentId,
      orderNo: null,
      changeType: 1,
      amount: ev.amount,
      raw: ev.raw,
    })
    .catch(() => undefined);
  return { result: res.result, code: res.code };
}

/** Chamada RPC genérica (o cliente Supabase da função, com a chave de
 *  serviço). A confirmação com cartão usa as RPCs confirm_card_payment
 *  e confirm_kit_card_payment (ver supabase/card-confirm.sql): a
 *  confirmação acontece numa só transação no banco, em vez de vários
 *  UPDATEs soltos na função. */
export type RpcCall = (
  name: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string } | null }>;

/** Confirma um PEDIDO pela RPC confirm_card_payment (trava em
 *  card_paid_at IS NULL, no banco). Idempotente: confirmar de novo
 *  devolve 'already-paid' sem duplicar nada. */
export async function confirmOrderByRpc(
  callRpc: RpcCall,
  orderNo: string,
  paymentId: string,
): Promise<"confirmed" | "already-paid"> {
  const { data, error } = await callRpc("confirm_card_payment", {
    p_order_no: orderNo,
    p_payment_id: paymentId,
  });
  if (error) throw new Error("confirmar pedido: " + error.message);
  return data === "confirmed" ? "confirmed" : "already-paid";
}

/** Confirma um KIT pela RPC confirm_kit_card_payment (marca a cobrança,
 *  confirma o consultor e emite o ID, tudo numa só transação).
 *  Idempotente. */
export async function confirmKitChargeByRpc(
  callRpc: RpcCall,
  paymentId: string,
): Promise<{ result: "confirmed" | "already-paid"; code: string | null }> {
  const { data, error } = await callRpc("confirm_kit_card_payment", {
    p_payment_id: paymentId,
  });
  if (error) throw new Error("confirmar kit: " + error.message);
  const d = (data ?? {}) as { result?: unknown; code?: unknown };
  return {
    result: d.result === "confirmed" ? "confirmed" : "already-paid",
    code: typeof d.code === "string" && d.code ? d.code : null,
  };
}

// Acesso ao banco usado pela função pix-charge. A implementação real
// (Supabase service-role) fica em index.ts; aqui ficam a interface, a
// lógica de confirmação idempotente e os testes (banco falso).

export interface OrderRow {
  order_no: string;
  total: number;
  consultant_code: string | null;
  buyer_consultant_id: string | null;
  items: Array<{ id?: string }>;
  pix_txid: string | null;
  pix_status: string | null;
  pix_paid_at: string | null;
  pix_copia_cola: string | null;
  pix_qr_image: string | null;
  pix_expires_at: string | null;
}

export interface KitChargeRow {
  txid: string;
  consultant_id: string;
  kit: string;
  amount: number;
  status: string;
  paid_at: string | null;
}

export interface PixDb {
  getOrderByNo(orderNo: string): Promise<OrderRow | null>;
  getOrderByTxid(txid: string): Promise<OrderRow | null>;
  saveCharge(
    orderNo: string,
    txid: string,
    copiaECola: string,
    qrImage: string | null,
    expiresAt: string,
  ): Promise<void>;
  /** Confirma o pedido; a trava é o UPDATE ... WHERE pix_paid_at IS NULL. */
  confirmOrder(
    orderNo: string,
    txid: string,
  ): Promise<"confirmed" | "already-paid">;
  insertEvent(e: {
    endToEndId: string;
    txid: string;
    orderNo: string | null;
    amount: number;
    raw: unknown;
  }): Promise<void>;
  getKitChargeByTxid(txid: string): Promise<KitChargeRow | null>;
  saveKitCharge(c: {
    txid: string;
    consultantId: string;
    kit: string;
    amount: number;
    copiaECola: string;
    qrImage: string | null;
    expiresAt: string;
  }): Promise<void>;
  /** Confirma o kit: pagamento + emissão do ID (mesmo efeito do fluxo
   *  simulado confirm_kit_payment_simulated). Idempotente. */
  confirmKitCharge(
    txid: string,
  ): Promise<{ result: "confirmed" | "already-paid"; code: string | null }>;
}

export const KIT_IDS = new Set(["kitb", "kiti", "kitp"]);

export function orderHasKit(o: OrderRow): boolean {
  return (
    Array.isArray(o.items) && o.items.some((i) => KIT_IDS.has(String(i?.id ?? "")))
  );
}

/** Confirma um evento de webhook de PEDIDO já validado pela reconsulta
 *  (status CONCLUIDA + valor igual ao pedido). Idempotente: repetir o
 *  mesmo endToEndId ou confirmar pedido já pago não duplica nada. */
export async function confirmPixPayment(
  db: PixDb,
  ev: { txid: string; endToEndId: string; amount: number; raw: unknown },
): Promise<{
  result: "confirmed" | "already-paid" | "ignored";
  reason?: string;
}> {
  const order = await db.getOrderByTxid(ev.txid);
  if (!order) return { result: "ignored", reason: "txid-desconhecido" };
  if (Math.abs(Number(order.total) - ev.amount) > 0.01) {
    return { result: "ignored", reason: "valor-diferente" };
  }
  const res = await db.confirmOrder(order.order_no, ev.txid);
  await db
    .insertEvent({
      endToEndId: ev.endToEndId,
      txid: ev.txid,
      orderNo: order.order_no,
      amount: ev.amount,
      raw: ev.raw,
    })
    .catch(() => undefined);
  return { result: res };
}

/** Confirma um evento de webhook de KIT já validado pela reconsulta.
 *  O pedido de kit não passa pela tabela orders: a cobrança vive em
 *  pix_charges e a confirmação marca o consultor + emite o ID. */
export async function confirmKitPayment(
  db: PixDb,
  ev: { txid: string; endToEndId: string; amount: number; raw: unknown },
): Promise<{
  result: "confirmed" | "already-paid" | "ignored";
  reason?: string;
  code?: string | null;
}> {
  const charge = await db.getKitChargeByTxid(ev.txid);
  if (!charge) return { result: "ignored", reason: "txid-desconhecido" };
  if (Math.abs(Number(charge.amount) - ev.amount) > 0.01) {
    return { result: "ignored", reason: "valor-diferente" };
  }
  const res = await db.confirmKitCharge(ev.txid);
  await db
    .insertEvent({
      endToEndId: ev.endToEndId,
      txid: ev.txid,
      orderNo: null,
      amount: ev.amount,
      raw: ev.raw,
    })
    .catch(() => undefined);
  return { result: res.result, code: res.code };
}

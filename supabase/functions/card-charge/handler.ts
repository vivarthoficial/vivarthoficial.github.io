// Rotas da função card-charge (sem efeitos colaterais na importação:
// index.ts é só o entrypoint que serve este handler).
// Mesmo padrão da pix-charge: o número do cartão e o CVV nunca chegam
// aqui — o navegador tokeniza pelo Silent Order Post da Cielo e só o
// PaymentToken (uso único) vem no create.
//
// Ações:
//   sop-token (GET)  — AccessToken do SOP + URL do script, para o site
//                      tokenizar o cartão no navegador.
//   create (POST)    — venda com PaymentToken (pedido da loja ou kit
//                      do cadastro). Autoriza e captura na mesma
//                      chamada. Pedido fica "aguardando confirmação"
//                      até a Cielo confirmar (status 2).
//   status (GET)     — reconsulta a venda na Cielo e sincroniza o
//                      banco (polling do site quando fica pendente).
//   pix-create (POST) — cobrança Pix Cielo2 (pedido da loja ou kit):
//                      devolve QR Code + copia-e-cola, expiração 30 min.
//   pix-status (GET) — reconsulta o Pix na Cielo e sincroniza o banco
//                      (polling do site enquanto o QR está pendente).
//   webhook (POST)   — Post de Notificação da Cielo ({PaymentId,
//                      ChangeType}); reconsulta antes de confirmar.
//                      Resolve cartão e Pix (pedido e kit).
//   void (POST)      — cancela/estorna uma venda (só o dono, logado).
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  KIT_PRICES,
  MAX_INSTALLMENTS,
  loadConfig,
  type CieloConfig,
} from "./config.ts";
import {
  HttpCieloClient,
  PIX_QR_EXPIRATION_SECONDS,
  saleStatusLabel,
  type CieloClient,
  type CieloPixSaleResult,
  type CieloSaleResult,
} from "./cielo.ts";
import {
  confirmCardPayment,
  confirmKitCardPayment,
  confirmKitChargeByRpc,
  confirmKitPixPayment,
  confirmOrderByRpc,
  confirmPixPayment,
  type CardChargeRow,
  type CardDb,
  type CardOrderRow,
  type PixChargeRow,
  type RpcCall,
} from "./db.ts";
import { notifyMail } from "./notify.ts";

export const SITE_ORIGIN = "https://vivarthoficial.github.io";

export interface CardDeps {
  config: CieloConfig;
  cielo: CieloClient;
  db: CardDb;
  /** Devolve o auth_user_id do portador do token, ou null. */
  getUserId: (accessToken: string) => Promise<string | null>;
  /** Dono/administrador (para cancelar uma venda). Recebe o token do
   *  usuário: a checagem usa o JWT dele (tabela admins). */
  isAdmin: (accessToken: string) => Promise<boolean>;
  getConsultantByUserId: (userId: string) => Promise<
    | { id: string; kit: string | null; payment_status: string | null; code: string | null }
    | null
  >;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": SITE_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function bearerToken(req: Request): string | null {
  const h = req.headers.get("authorization") ?? "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1] : null;
}

/** CPF válido (11 dígitos + dígitos verificadores). Igual ao site. */
export function validCpf(v: string): boolean {
  const c = String(v || "").replace(/\D/g, "");
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  for (const t of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < t; i++) sum += +c[i] * (t + 1 - i);
    const d = ((sum * 10) % 11) % 10;
    if (d !== +c[t]) return false;
  }
  return true;
}

function toCents(total: number): number {
  return Math.round(Number(total || 0) * 100);
}

/** MerchantOrderId do Pix: só alfanumérico, máx. 25 caracteres (a
 *  Cielo recusa hífen, espaço e outros caracteres especiais).
 *  Ex.: "VIV-1008" vira "VIV1008". */
export function sanitizeMerchantOrderId(orderNo: string): string {
  return String(orderNo ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 25);
}

/** Validação do titular (nome + CPF/CNPJ), igual para cartão e Pix. */
function parseCustomer(body: {
  customer?: { name?: string; identity?: string; identity_type?: string };
}): {
  name: string;
  identity: string;
  identityType: "CPF" | "CNPJ";
  error?: string;
} {
  const customer = body.customer ?? {};
  const name = String(customer.name ?? "").trim();
  const identity = String(customer.identity ?? "").replace(/\D/g, "");
  const identityType = identity.length === 14 ? "CNPJ" : "CPF";
  if (!name) return { name, identity, identityType, error: "nome do titular obrigatório" };
  if (identityType === "CPF" && !validCpf(identity)) {
    return { name, identity, identityType, error: "CPF inválido" };
  }
  if (identityType === "CNPJ" && identity.length !== 14) {
    return { name, identity, identityType, error: "CNPJ inválido" };
  }
  return { name, identity, identityType };
}

/** ISO da expiração do QR Code Pix (criação + 30 min). */
function pixExpiresAt(from: Date = new Date()): string {
  return new Date(from.getTime() + PIX_QR_EXPIRATION_SECONDS * 1000)
    .toISOString();
}

/** Resposta do Pix (contrato com o site): pix-create e pix-status
 *  devolvem sempre estes campos. Quando pago, paid=true e o QR vem
 *  vazio (qr_code_base64/qr_code_string null). */
function pixResponse(
  r: CieloPixSaleResult,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const paid = r.status === 2;
  return {
    paid,
    payment_id: r.paymentId,
    status: r.status,
    status_label: r.statusLabel,
    qr_code_base64: paid || !r.qrCodeBase64 ? null : r.qrCodeBase64,
    qr_code_string: paid || !r.qrCodeString ? null : r.qrCodeString,
    txid: r.txid || null,
    expires_at: paid ? null : (r.expiresAt ?? null),
    amount_cents: r.amountCents,
    ...extra,
  };
}

function saleResponse(
  r: CieloSaleResult,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    paid: r.status === 2,
    payment_id: r.paymentId,
    status: r.status,
    status_label: r.statusLabel,
    return_code: r.returnCode,
    return_message: r.returnMessage,
    amount_cents: r.amountCents,
    installments: r.installments,
    brand: r.brand ?? null,
    last4: r.cardLast4 ?? null,
    ...extra,
  };
}

export function makeHandler(deps: CardDeps) {
  const { config, cielo, db } = deps;

  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    const action = url.searchParams.get("action") ?? "";
    try {
      // --- token do Silent Order Post (o site tokeniza no navegador) ---
      if (action === "sop-token" && req.method === "GET") {
        const t = await cielo.sopAccessToken();
        return json(200, {
          merchant_id: t.merchantId,
          environment: t.environment,
          access_token: t.accessToken,
          script_url: t.scriptUrl,
          expires_in: t.expiresIn,
        });
      }

      // --- criar venda (pedido da loja ou kit do cadastro) ---
      if (action === "create" && req.method === "POST") {
        const body = (await req.json().catch(() => ({}))) as {
          order_no?: string;
          kind?: string;
          payment_token?: string;
          card_token?: string;
          brand?: string;
          installments?: number;
          customer?: { name?: string; identity?: string; identity_type?: string };
        };
        const installments = Number(body.installments ?? 1);
        if (!Number.isInteger(installments) || installments < 1 || installments > MAX_INSTALLMENTS) {
          return json(400, {
            error: `parcelamento inválido (1 a ${MAX_INSTALLMENTS}x)`,
          });
        }
        const token = String(body.payment_token ?? body.card_token ?? "").trim();
        if (!token) {
          return json(400, { error: "payment_token obrigatório" });
        }
        const cust = parseCustomer(body);
        if (cust.error) return json(400, { error: cust.error });
        const name = cust.name;
        const identity = cust.identity;
        const identityType = cust.identityType;

        if (body.kind === "kit") {
          const tok = bearerToken(req);
          if (!tok) return json(401, { error: "login necessário" });
          const userId = await deps.getUserId(tok);
          if (!userId) return json(401, { error: "sessão inválida" });
          const c = await deps.getConsultantByUserId(userId);
          if (!c || !c.kit) {
            return json(400, { error: "escolha o kit antes de pagar" });
          }
          if (c.payment_status === "confirmado") {
            return json(200, { kind: "kit", paid: true, code: c.code });
          }
          // Tentativa anterior ainda pendente na Cielo: reconsulta em
          // vez de criar outra venda (evita cobrar o kit duas vezes).
          const prev = await db.getLatestKitChargeByConsultantId(c.id);
          if (prev && ["1", "12"].includes(prev.status)) {
            const prevSale = await cielo.getSale(prev.payment_id);
            await db.saveKitCharge({
              paymentId: prevSale.paymentId,
              consultantId: c.id,
              kit: c.kit,
              amount: prev.amount,
              status: prevSale.status,
              brand: prevSale.brand,
              last4: prevSale.cardLast4,
              installments: prevSale.installments,
            });
            if (prevSale.status === 2) {
              const res = await confirmKitCardPayment(db, {
                paymentId: prevSale.paymentId,
                amount: prev.amount,
                raw: prevSale,
              });
              if (res.result === "confirmed") {
                await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
                  template: "bem-vindo",
                  consultant_id: c.id,
                });
              }
              return json(200, saleResponse(prevSale, {
                kind: "kit",
                code: res.code ?? c.code,
              }));
            }
            return json(200, saleResponse(prevSale, { kind: "kit" }));
          }
          const amount = KIT_PRICES[c.kit];
          if (!amount) return json(400, { error: "kit inválido" });
          const orderNo = `KIT-${c.id.slice(0, 8)}`;
          const sale = await cielo.createSale({
            orderNo,
            customerName: name,
            customerIdentity: identity,
            identityType,
            amountCents: toCents(amount),
            installments,
            paymentToken: body.payment_token ? token : undefined,
            cardToken: body.payment_token ? undefined : token,
            brand: body.brand,
          });
          await db.saveKitCharge({
            paymentId: sale.paymentId,
            consultantId: c.id,
            kit: c.kit,
            amount,
            status: sale.status,
            brand: sale.brand,
            last4: sale.cardLast4,
            installments: sale.installments,
          });
          if (sale.status === 2) {
            const res = await confirmKitCardPayment(db, {
              paymentId: sale.paymentId,
              amount,
              raw: sale,
            });
            if (res.result === "confirmed") {
              await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
                template: "bem-vindo",
                consultant_id: c.id,
              });
            }
            return json(200, saleResponse(sale, {
              kind: "kit",
              code: res.code ?? c.code,
            }));
          }
          return json(200, saleResponse(sale, { kind: "kit" }));
        }

        const orderNo = String(body.order_no ?? "").trim().toUpperCase();
        if (!orderNo) return json(400, { error: "order_no obrigatório" });
        const order: CardOrderRow | null = await db.getOrderByNo(orderNo);
        if (!order) return json(404, { error: "pedido não encontrado" });
        if (order.card_paid_at) {
          return json(200, {
            order_no: orderNo,
            paid: true,
            payment_id: order.card_payment_id,
          });
        }
        if (!(order.total > 0)) {
          return json(400, { error: "pedido sem valor" });
        }
        // Tentativa anterior ainda pendente na Cielo: reconsulta em vez
        // de criar outra venda (evita cobrar o pedido duas vezes).
        if (order.card_payment_id && ["1", "12"].includes(order.card_status ?? "")) {
          const prevSale = await cielo.getSale(order.card_payment_id);
          await db.saveCharge(orderNo, {
            paymentId: prevSale.paymentId,
            status: prevSale.status,
            brand: prevSale.brand,
            last4: prevSale.cardLast4,
            installments: prevSale.installments,
          });
          if (prevSale.status === 2) {
            const res = await confirmCardPayment(db, {
              paymentId: prevSale.paymentId,
              amount: order.total,
              raw: prevSale,
            });
            if (res.result === "confirmed") {
              await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
                template: "pagamento-aprovado",
                order_no: orderNo,
              });
            }
          }
          return json(200, saleResponse(prevSale, { order_no: orderNo }));
        }
        const sale = await cielo.createSale({
          orderNo,
          customerName: name,
          customerIdentity: identity,
          identityType,
          amountCents: toCents(order.total),
          installments,
          paymentToken: body.payment_token ? token : undefined,
          cardToken: body.payment_token ? undefined : token,
          brand: body.brand,
        });
        await db.saveCharge(orderNo, {
          paymentId: sale.paymentId,
          status: sale.status,
          brand: sale.brand,
          last4: sale.cardLast4,
          installments: sale.installments,
        });
        if (sale.status === 2) {
          const res = await confirmCardPayment(db, {
            paymentId: sale.paymentId,
            amount: order.total,
            raw: sale,
          });
          if (res.result === "confirmed") {
            await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
              template: "pagamento-aprovado",
              order_no: orderNo,
            });
          }
          return json(200, saleResponse(sale, { order_no: orderNo }));
        }
        return json(200, saleResponse(sale, { order_no: orderNo }));
      }

      // --- criar Pix (pedido da loja ou kit do cadastro) ---
      // POST {order_no | kind:"kit", customer:{name, identity}}.
      // Devolve o QR Code + código copia-e-cola; o pedido fica
      // "aguardando confirmação" até a Cielo confirmar (status 2),
      // pelo webhook ou pelo polling de pix-status. Expiração do QR:
      // 30 min. MerchantOrderId sem caracteres especiais.
      if (action === "pix-create" && req.method === "POST") {
        const body = (await req.json().catch(() => ({}))) as {
          order_no?: string;
          kind?: string;
          customer?: { name?: string; identity?: string; identity_type?: string };
        };
        const cust = parseCustomer(body);
        if (cust.error) return json(400, { error: cust.error });

        if (body.kind === "kit") {
          const tok = bearerToken(req);
          if (!tok) return json(401, { error: "login necessário" });
          const userId = await deps.getUserId(tok);
          if (!userId) return json(401, { error: "sessão inválida" });
          const c = await deps.getConsultantByUserId(userId);
          if (!c || !c.kit) {
            return json(400, { error: "escolha o kit antes de pagar" });
          }
          if (c.payment_status === "confirmado") {
            return json(200, { kind: "kit", paid: true, code: c.code });
          }
          // QR anterior ainda pendente na Cielo: reconsulta em vez de
          // gerar outro QR (evita dois QRs para o mesmo kit).
          const prev = await db.getLatestPixChargeByConsultantId(c.id);
          if (prev && ["1", "12"].includes(prev.status)) {
            const prevPix = await cielo.getPixSale(prev.payment_id);
            prevPix.expiresAt = prev.expires_at ?? undefined;
            await db.saveKitPixCharge({
              paymentId: prevPix.paymentId,
              consultantId: c.id,
              kit: c.kit,
              amount: prev.amount,
              status: prevPix.status,
              txid: prevPix.txid,
            });
            if (prevPix.status === 2) {
              const res = await confirmKitPixPayment(db, {
                paymentId: prevPix.paymentId,
                amount: prev.amount,
                raw: prevPix,
              });
              if (res.result === "confirmed") {
                await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
                  template: "bem-vindo",
                  consultant_id: c.id,
                });
              }
              return json(200, pixResponse(prevPix, {
                kind: "kit",
                code: res.code ?? c.code,
              }));
            }
            return json(200, pixResponse(prevPix, { kind: "kit" }));
          }
          const amount = KIT_PRICES[c.kit];
          if (!amount) return json(400, { error: "kit inválido" });
          const orderNo = sanitizeMerchantOrderId(`KIT-${c.id.slice(0, 8)}`);
          const pix = await cielo.createPixCharge({
            orderNo,
            customerName: cust.name,
            customerIdentity: cust.identity,
            identityType: cust.identityType,
            amountCents: toCents(amount),
          });
          pix.expiresAt = pixExpiresAt();
          await db.saveKitPixCharge({
            paymentId: pix.paymentId,
            consultantId: c.id,
            kit: c.kit,
            amount,
            status: pix.status,
            txid: pix.txid,
            expiresAt: pix.expiresAt,
          });
          if (pix.status === 2) {
            const res = await confirmKitPixPayment(db, {
              paymentId: pix.paymentId,
              amount,
              raw: pix,
            });
            if (res.result === "confirmed") {
              await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
                template: "bem-vindo",
                consultant_id: c.id,
              });
            }
            return json(200, pixResponse(pix, {
              kind: "kit",
              code: res.code ?? c.code,
            }));
          }
          return json(200, pixResponse(pix, { kind: "kit" }));
        }

        const orderNo = String(body.order_no ?? "").trim().toUpperCase();
        if (!orderNo) return json(400, { error: "order_no obrigatório" });
        const order: CardOrderRow | null = await db.getOrderByNo(orderNo);
        if (!order) return json(404, { error: "pedido não encontrado" });
        if (order.pix_paid_at) {
          return json(200, {
            order_no: orderNo,
            paid: true,
            payment_id: order.pix_payment_id,
          });
        }
        if (!(order.total > 0)) {
          return json(400, { error: "pedido sem valor" });
        }
        // QR anterior ainda pendente na Cielo: reconsulta em vez de
        // gerar outro QR (evita dois QRs para o mesmo pedido).
        if (order.pix_payment_id && ["1", "12"].includes(order.pix_status ?? "")) {
          const prevPix = await cielo.getPixSale(order.pix_payment_id);
          prevPix.expiresAt = order.pix_expires_at ?? undefined;
          await db.savePixCharge(orderNo, {
            paymentId: prevPix.paymentId,
            status: prevPix.status,
            txid: prevPix.txid,
          });
          if (prevPix.status === 2) {
            const res = await confirmPixPayment(db, {
              paymentId: prevPix.paymentId,
              amount: order.total,
              raw: prevPix,
            });
            if (res.result === "confirmed") {
              await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
                template: "pagamento-aprovado",
                order_no: orderNo,
              });
            }
          }
          return json(200, pixResponse(prevPix, { order_no: orderNo }));
        }
        const pix = await cielo.createPixCharge({
          orderNo: sanitizeMerchantOrderId(orderNo),
          customerName: cust.name,
          customerIdentity: cust.identity,
          identityType: cust.identityType,
          amountCents: toCents(order.total),
        });
        pix.expiresAt = pixExpiresAt();
        await db.savePixCharge(orderNo, {
          paymentId: pix.paymentId,
          status: pix.status,
          txid: pix.txid,
          expiresAt: pix.expiresAt,
        });
        if (pix.status === 2) {
          const res = await confirmPixPayment(db, {
            paymentId: pix.paymentId,
            amount: order.total,
            raw: pix,
          });
          if (res.result === "confirmed") {
            await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
              template: "pagamento-aprovado",
              order_no: orderNo,
            });
          }
          return json(200, pixResponse(pix, { order_no: orderNo }));
        }
        return json(200, pixResponse(pix, { order_no: orderNo }));
      }

      // --- consultar status do Pix (polling do site) ---
      // GET ?order_no=... | ?payment_id=... | ?kind=kit (logado).
      // Pago: {paid:true, payment_id, order_no}.
      if (action === "pix-status" && req.method === "GET") {
        const kind = url.searchParams.get("kind") ?? "";
        if (kind === "kit") {
          const tok = bearerToken(req);
          if (!tok) return json(401, { error: "login necessário" });
          const userId = await deps.getUserId(tok);
          if (!userId) return json(401, { error: "sessão inválida" });
          const c = await deps.getConsultantByUserId(userId);
          if (!c) return json(404, { error: "cadastro não encontrado" });
          if (c.payment_status === "confirmado") {
            return json(200, { kind: "kit", paid: true, code: c.code });
          }
          const latest = await db.getLatestPixChargeByConsultantId(c.id);
          if (!latest) return json(200, { kind: "kit", paid: false, code: null });
          if (latest.paid_at) {
            return json(200, {
              kind: "kit",
              paid: true,
              payment_id: latest.payment_id,
              code: c.code,
            });
          }
          const pix = await cielo.getPixSale(latest.payment_id);
          pix.expiresAt = latest.expires_at ?? undefined;
          await db.saveKitPixCharge({
            paymentId: pix.paymentId,
            consultantId: c.id,
            kit: latest.kit,
            amount: latest.amount,
            status: pix.status,
            txid: pix.txid,
          });
          if (pix.status === 2) {
            const res = await confirmKitPixPayment(db, {
              paymentId: pix.paymentId,
              amount: latest.amount,
              raw: pix,
            });
            if (res.result === "confirmed") {
              await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
                template: "bem-vindo",
                consultant_id: c.id,
              });
            }
            return json(200, pixResponse(pix, {
              kind: "kit",
              code: res.code ?? c.code,
            }));
          }
          return json(200, pixResponse(pix, { kind: "kit" }));
        }
        const orderNo = (url.searchParams.get("order_no") ?? "")
          .trim()
          .toUpperCase();
        const paymentId = (url.searchParams.get("payment_id") ?? "").trim();
        const order = orderNo
          ? await db.getOrderByNo(orderNo)
          : paymentId
          ? await db.getOrderByPixPaymentId(paymentId)
          : null;
        if (!order) return json(404, { error: "pedido não encontrado" });
        if (order.pix_paid_at) {
          return json(200, {
            paid: true,
            payment_id: order.pix_payment_id,
            order_no: order.order_no,
          });
        }
        if (!order.pix_payment_id) {
          return json(200, {
            paid: false,
            payment_id: null,
            status: null,
            order_no: order.order_no,
          });
        }
        // Reconsulta na Cielo e sincroniza (o webhook pode não ter
        // chegado ainda; a confirmação aqui tem o mesmo efeito).
        const pix = await cielo.getPixSale(order.pix_payment_id);
        pix.expiresAt = order.pix_expires_at ?? undefined;
        await db.savePixCharge(order.order_no, {
          paymentId: pix.paymentId,
          status: pix.status,
          txid: pix.txid,
        });
        if (pix.status === 2) {
          const res = await confirmPixPayment(db, {
            paymentId: pix.paymentId,
            amount: order.total,
            raw: pix,
          });
          if (res.result === "confirmed") {
            await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
              template: "pagamento-aprovado",
              order_no: order.order_no,
            });
          }
        }
        return json(200, pixResponse(pix, { order_no: order.order_no }));
      }

      // --- consultar status (polling do site quando fica pendente) ---
      if (action === "status" && req.method === "GET") {
        const kind = url.searchParams.get("kind") ?? "";
        if (kind === "kit") {
          const tok = bearerToken(req);
          if (!tok) return json(401, { error: "login necessário" });
          const userId = await deps.getUserId(tok);
          if (!userId) return json(401, { error: "sessão inválida" });
          const c = await deps.getConsultantByUserId(userId);
          if (!c) return json(404, { error: "cadastro não encontrado" });
          if (c.payment_status === "confirmado") {
            return json(200, { kind: "kit", paid: true, code: c.code });
          }
          return json(200, { kind: "kit", paid: false, code: null });
        }
        const orderNo = (url.searchParams.get("order_no") ?? "")
          .trim()
          .toUpperCase();
        const paymentId = (url.searchParams.get("payment_id") ?? "").trim();
        const order = orderNo
          ? await db.getOrderByNo(orderNo)
          : paymentId
          ? await db.getOrderByPaymentId(paymentId)
          : null;
        if (!order) return json(404, { error: "pedido não encontrado" });
        if (order.card_paid_at) {
          return json(200, {
            order_no: order.order_no,
            paid: true,
            payment_id: order.card_payment_id,
          });
        }
        if (!order.card_payment_id) {
          return json(200, {
            order_no: order.order_no,
            paid: false,
            status: null,
          });
        }
        // Reconsulta na Cielo e sincroniza (o webhook pode não ter
        // chegado ainda; a confirmação aqui tem o mesmo efeito).
        const sale = await cielo.getSale(order.card_payment_id);
        await db.saveCharge(order.order_no, {
          paymentId: sale.paymentId,
          status: sale.status,
          brand: sale.brand,
          last4: sale.cardLast4,
          installments: sale.installments,
        });
        if (sale.status === 2) {
          const res = await confirmCardPayment(db, {
            paymentId: sale.paymentId,
            amount: order.total,
            raw: sale,
          });
          if (res.result === "confirmed") {
            await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
              template: "pagamento-aprovado",
              order_no: order.order_no,
            });
          }
        }
        return json(200, saleResponse(sale, { order_no: order.order_no }));
      }

      // --- webhook da Cielo (Post de Notificação) ---
      // { PaymentId, ChangeType } — ChangeType 1 = mudança de status.
      // O webhook é gatilho: reconsulta autenticada antes de confirmar.
      if (action === "webhook" && req.method === "POST") {
        const raw = (await req.json().catch(() => null)) as {
          PaymentId?: string;
          ChangeType?: number;
        } | null;
        if (!raw || typeof raw !== "object" || !raw.PaymentId) {
          return json(400, { error: "PaymentId obrigatório" });
        }
        const paymentId = String(raw.PaymentId);
        const changeType = Number(raw.ChangeType ?? 0);
        if (changeType !== 1) {
          // Ex.: 3 antifraude, 5 estorno negado, 7 chargeback, 25
          // estorno parcial — só registra; chargeback é tratado à mão.
          await db.insertEvent({
            paymentId,
            orderNo: null,
            changeType,
            amount: 0,
            raw,
          }).catch(() => undefined);
          return json(200, { received: 1, result: "ignored", changeType });
        }
        const sale = await cielo.getSale(paymentId).catch(() => null);
        if (!sale) {
          return json(200, { received: 1, result: "ignored", reason: "venda-nao-encontrada" });
        }
        const amount = sale.amountCents / 100;
        const order = await db.getOrderByPaymentId(paymentId);
        if (order) {
          await db.saveCharge(order.order_no, {
            paymentId: sale.paymentId,
            status: sale.status,
            brand: sale.brand,
            last4: sale.cardLast4,
            installments: sale.installments,
          });
          if (sale.status === 2) {
            const res = await confirmCardPayment(db, {
              paymentId,
              amount,
              raw,
            });
            if (res.result === "confirmed") {
              await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
                template: "pagamento-aprovado",
                order_no: order.order_no,
              });
            }
            return json(200, { received: 1, ...res });
          }
          return json(200, { received: 1, result: "status-atualizado", status: sale.status });
        }
        const kit: CardChargeRow | null = await db.getKitChargeByPaymentId(
          paymentId,
        );
        if (kit) {
          await db.saveKitCharge({
            paymentId: sale.paymentId,
            consultantId: kit.consultant_id,
            kit: kit.kit,
            amount: kit.amount,
            status: sale.status,
            brand: sale.brand,
            last4: sale.cardLast4,
            installments: sale.installments,
          });
          if (sale.status === 2) {
            const res = await confirmKitCardPayment(db, {
              paymentId,
              amount,
              raw,
            });
            if (res.result === "confirmed") {
              await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
                template: "bem-vindo",
                consultant_id: kit.consultant_id,
              });
            }
            return json(200, { received: 1, ...res });
          }
          return json(200, { received: 1, result: "status-atualizado", status: sale.status });
        }
        // Pix da loja: reconsulta o QR na Cielo (a notificação é só o
        // gatilho) e confirma quando o status for 2.
        const pixOrder = await db.getOrderByPixPaymentId(paymentId);
        if (pixOrder) {
          const pix = await cielo.getPixSale(paymentId).catch(() => null);
          if (!pix) {
            return json(200, { received: 1, result: "ignored", reason: "venda-nao-encontrada" });
          }
          await db.savePixCharge(pixOrder.order_no, {
            paymentId: pix.paymentId,
            status: pix.status,
            txid: pix.txid,
          });
          if (pix.status === 2) {
            const res = await confirmPixPayment(db, {
              paymentId,
              amount: pix.amountCents / 100,
              raw,
            });
            if (res.result === "confirmed") {
              await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
                template: "pagamento-aprovado",
                order_no: pixOrder.order_no,
              });
            }
            return json(200, { received: 1, ...res });
          }
          return json(200, { received: 1, result: "status-atualizado", status: pix.status });
        }
        // Pix do kit.
        const pixKit: PixChargeRow | null = await db.getPixChargeByPaymentId(
          paymentId,
        );
        if (pixKit) {
          const pix = await cielo.getPixSale(paymentId).catch(() => null);
          if (!pix) {
            return json(200, { received: 1, result: "ignored", reason: "venda-nao-encontrada" });
          }
          await db.saveKitPixCharge({
            paymentId: pix.paymentId,
            consultantId: pixKit.consultant_id,
            kit: pixKit.kit,
            amount: pixKit.amount,
            status: pix.status,
            txid: pix.txid,
          });
          if (pix.status === 2) {
            const res = await confirmKitPixPayment(db, {
              paymentId,
              amount: pix.amountCents / 100,
              raw,
            });
            if (res.result === "confirmed") {
              await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
                template: "bem-vindo",
                consultant_id: pixKit.consultant_id,
              });
            }
            return json(200, { received: 1, ...res });
          }
          return json(200, { received: 1, result: "status-atualizado", status: pix.status });
        }
        return json(200, { received: 1, result: "ignored", reason: "payment-id-desconhecido" });
      }

      // --- cancelar/estornar uma venda (só o dono, logado) ---
      if (action === "void" && req.method === "POST") {
        const tok = bearerToken(req);
        if (!tok) return json(401, { error: "login necessário" });
        const userId = await deps.getUserId(tok);
        if (!userId || !(await deps.isAdmin(tok))) {
          return json(403, { error: "só o dono pode cancelar uma venda" });
        }
        const body = (await req.json().catch(() => ({}))) as {
          order_no?: string;
          payment_id?: string;
          amount?: number;
        };
        const orderNo = String(body.order_no ?? "").trim().toUpperCase();
        const paymentId = String(body.payment_id ?? "").trim();
        const order = orderNo
          ? await db.getOrderByNo(orderNo)
          : paymentId
          ? await db.getOrderByPaymentId(paymentId)
          : null;
        if (!order || !order.card_payment_id) {
          return json(404, { error: "venda não encontrada" });
        }
        const sale = await cielo.voidSale(
          order.card_payment_id,
          body.amount ? toCents(body.amount) : undefined,
        );
        await db.saveCharge(order.order_no, {
          paymentId: sale.paymentId,
          status: sale.status,
          brand: sale.brand,
          last4: sale.cardLast4,
          installments: sale.installments,
        });
        return json(200, saleResponse(sale, { order_no: order.order_no }));
      }

      return json(404, {
        error: "ação inválida (use action=sop-token|create|status|pix-create|pix-status|webhook|void)",
      });
    } catch (e) {
      console.error(e);
      const msg = String((e as Error).message ?? e);
      if (msg.includes("Cielo ")) return json(502, { error: msg });
      return json(500, { error: "erro interno" });
    }
  };
}

export function buildDeps(): CardDeps {
  const config = loadConfig();
  const cielo: CieloClient = new HttpCieloClient(config);
  const sb = createClient(config.supabaseUrl, config.serviceRoleKey, {
    auth: { persistSession: false },
  });
  // Chamadas RPC com a chave de serviço (a confirmação com cartão usa
  // as RPCs confirm_card_payment / confirm_kit_card_payment, em
  // supabase/card-confirm.sql).
  const callRpc: RpcCall = async (name, args) => {
    const r = await sb.rpc(name, args);
    return {
      data: r.data as unknown,
      error: r.error ? { message: r.error.message } : null,
    };
  };
  const cols =
    "order_no,total,status,customer_email,customer_name,card_payment_id,card_status,card_paid_at,card_brand,card_last4,card_installments,pix_payment_id,pix_status,pix_txid,pix_paid_at,pix_expires_at";
  const mapOrder = (o: Record<string, unknown>): CardOrderRow => ({
    order_no: String(o.order_no),
    total: Number(o.total),
    status: (o.status as string | null) ?? null,
    customer_email: (o.customer_email as string | null) ?? null,
    customer_name: (o.customer_name as string | null) ?? null,
    card_payment_id: (o.card_payment_id as string | null) ?? null,
    card_status: (o.card_status as string | null) ?? null,
    card_paid_at: (o.card_paid_at as string | null) ?? null,
    card_brand: (o.card_brand as string | null) ?? null,
    card_last4: (o.card_last4 as string | null) ?? null,
    card_installments: (o.card_installments as number | null) ?? null,
    pix_payment_id: (o.pix_payment_id as string | null) ?? null,
    pix_status: (o.pix_status as string | null) ?? null,
    pix_txid: (o.pix_txid as string | null) ?? null,
    pix_paid_at: (o.pix_paid_at as string | null) ?? null,
    pix_expires_at: (o.pix_expires_at as string | null) ?? null,
  });
  // Marca o consultor como pago e emite o ID (VIV + 6 dígitos), com o
  // mesmo efeito do fluxo do Pix. Usado pela confirmação do kit por
  // cartão e por Pix; devolve o código emitido (ou o que já existia).
  async function confirmKitConsultant(
    consultantId: string,
  ): Promise<string | null> {
    const now = new Date().toISOString();
    const { data: prof, error: perr } = await sb.from("consultants")
      .update({
        payment_status: "confirmado",
        payment_confirmed_at: now,
      }).eq("id", consultantId).neq("payment_status", "confirmado")
      .select("code");
    if (perr) throw new Error("confirmar kit: " + perr.message);
    let code: string | null = Array.isArray(prof) && prof.length > 0
      ? String((prof[0] as Record<string, unknown>).code ?? "") || null
      : null;
    if (!code) {
      for (let t = 0; t < 20 && !code; t++) {
        const cand = "VIV" +
          String(100000 + Math.floor(Math.random() * 900000));
        const { data: cdata, error: cerr } = await sb.from("consultants")
          .update({
            code: cand,
            status: "ativo",
            id_issued_at: now,
          }).eq("id", consultantId).is("code", null).select("code");
        // Só vale se a linha foi realmente gravada: sem .select, 0
        // linhas atualizadas não dá erro e devolveria um código que
        // não foi salvo (consultor que já tinha ID).
        if (!cerr && Array.isArray(cdata) && cdata.length > 0) code = cand;
      }
    }
    return code;
  }
  const db: CardDb = {
    async getOrderByNo(orderNo) {
      const { data, error } = await sb.from("orders").select(cols).eq(
        "order_no",
        orderNo,
      ).maybeSingle();
      if (error || !data) return null;
      return mapOrder(data as Record<string, unknown>);
    },
    async getOrderByPaymentId(paymentId) {
      const { data, error } = await sb.from("orders").select(cols).eq(
        "card_payment_id",
        paymentId,
      ).maybeSingle();
      if (error || !data) return null;
      return mapOrder(data as Record<string, unknown>);
    },
    async saveCharge(orderNo, c) {
      const { error } = await sb.from("orders").update({
        card_payment_id: c.paymentId,
        card_status: String(c.status),
        card_brand: c.brand ?? null,
        card_last4: c.last4 ?? null,
        card_installments: c.installments ?? null,
      }).eq("order_no", orderNo);
      if (error) throw new Error("salvar cobrança: " + error.message);
    },
    async confirmOrder(orderNo, paymentId) {
      // Confirmação pela RPC (trava em card_paid_at IS NULL, no banco).
      return confirmOrderByRpc(callRpc, orderNo, paymentId);
    },
    async insertEvent(e) {
      const { error } = await sb.from("card_events").insert({
        payment_id: e.paymentId,
        order_no: e.orderNo,
        change_type: e.changeType,
        amount: e.amount,
        raw: e.raw,
      });
      if (error) throw new Error("log evento: " + error.message);
    },
    async getKitChargeByPaymentId(paymentId) {
      if (!paymentId) return null;
      const { data, error } = await sb.from("card_charges").select(
        "payment_id,consultant_id,kit,amount,status,paid_at,brand,last4,installments",
      ).eq("payment_id", paymentId).maybeSingle();
      if (error || !data) return null;
      const d = data as Record<string, unknown>;
      return {
        payment_id: String(d.payment_id),
        consultant_id: String(d.consultant_id),
        kit: String(d.kit),
        amount: Number(d.amount),
        status: String(d.status),
        paid_at: (d.paid_at as string | null) ?? null,
        brand: (d.brand as string | null) ?? null,
        last4: (d.last4 as string | null) ?? null,
        installments: (d.installments as number | null) ?? null,
      };
    },
    async getLatestKitChargeByConsultantId(consultantId) {
      const { data, error } = await sb.from("card_charges").select(
        "payment_id,consultant_id,kit,amount,status,paid_at,brand,last4,installments",
      ).eq("consultant_id", consultantId).order("created_at", {
        ascending: false,
      }).limit(1).maybeSingle();
      if (error || !data) return null;
      const d = data as Record<string, unknown>;
      return {
        payment_id: String(d.payment_id),
        consultant_id: String(d.consultant_id),
        kit: String(d.kit),
        amount: Number(d.amount),
        status: String(d.status),
        paid_at: (d.paid_at as string | null) ?? null,
        brand: (d.brand as string | null) ?? null,
        last4: (d.last4 as string | null) ?? null,
        installments: (d.installments as number | null) ?? null,
      };
    },
    async saveKitCharge(c) {
      const { error } = await sb.from("card_charges").upsert({
        payment_id: c.paymentId,
        consultant_id: c.consultantId,
        kit: c.kit,
        amount: c.amount,
        status: String(c.status),
        brand: c.brand ?? null,
        last4: c.last4 ?? null,
        installments: c.installments ?? null,
      }, { onConflict: "payment_id" });
      if (error) throw new Error("salvar cobrança do kit: " + error.message);
    },
    async confirmKitCharge(paymentId) {
      // Confirmação pela RPC (marca a cobrança, confirma o consultor e
      // emite o ID, tudo numa só transação no banco).
      return confirmKitChargeByRpc(callRpc, paymentId);
    },
    // --- Pix Cielo ---
    async getOrderByPixPaymentId(paymentId) {
      if (!paymentId) return null;
      const { data, error } = await sb.from("orders").select(cols).eq(
        "pix_payment_id",
        paymentId,
      ).maybeSingle();
      if (error || !data) return null;
      const o = data as Record<string, unknown>;
      return {
        order_no: String(o.order_no),
        total: Number(o.total),
        pix_payment_id: (o.pix_payment_id as string | null) ?? null,
        pix_status: (o.pix_status as string | null) ?? null,
        pix_txid: (o.pix_txid as string | null) ?? null,
        pix_paid_at: (o.pix_paid_at as string | null) ?? null,
        pix_expires_at: (o.pix_expires_at as string | null) ?? null,
      };
    },
    async savePixCharge(orderNo, c) {
      const patch: Record<string, unknown> = {
        pix_payment_id: c.paymentId,
        pix_status: String(c.status),
      };
      if (c.txid) patch.pix_txid = c.txid;
      if (c.expiresAt) patch.pix_expires_at = c.expiresAt;
      const { error } = await sb.from("orders").update(patch).eq(
        "order_no",
        orderNo,
      );
      if (error) throw new Error("salvar cobrança Pix: " + error.message);
    },
    async confirmPixOrder(orderNo, paymentId) {
      const { data, error } = await sb.from("orders").update({
        pix_status: "2",
        pix_paid_at: new Date().toISOString(),
        // O #/rastrear mostra orders.status: sem isto o pedido ficava
        // 'aguardando pagamento' para sempre, mesmo pago (VIV-1014).
        status: "pago",
      }).eq("order_no", orderNo).eq("pix_payment_id", paymentId).is(
        "pix_paid_at",
        null,
      ).select("order_no");
      if (error) throw new Error("confirmar pedido Pix: " + error.message);
      return Array.isArray(data) && data.length > 0
        ? "confirmed"
        : "already-paid";
    },
    async insertPixEvent(e) {
      const { error } = await sb.from("cielo_pix_events").insert({
        payment_id: e.paymentId,
        order_no: e.orderNo,
        change_type: e.changeType,
        amount: e.amount,
        raw: e.raw,
      });
      if (error) throw new Error("log evento Pix: " + error.message);
    },
    async getPixChargeByPaymentId(paymentId) {
      if (!paymentId) return null;
      const { data, error } = await sb.from("cielo_pix_charges").select(
        "payment_id,consultant_id,kit,amount,status,txid,expires_at,paid_at",
      ).eq("payment_id", paymentId).maybeSingle();
      if (error || !data) return null;
      const d = data as Record<string, unknown>;
      return {
        payment_id: String(d.payment_id),
        consultant_id: String(d.consultant_id),
        kit: String(d.kit),
        amount: Number(d.amount),
        status: String(d.status),
        txid: (d.txid as string | null) ?? null,
        expires_at: (d.expires_at as string | null) ?? null,
        paid_at: (d.paid_at as string | null) ?? null,
      };
    },
    async getLatestPixChargeByConsultantId(consultantId) {
      const { data, error } = await sb.from("cielo_pix_charges").select(
        "payment_id,consultant_id,kit,amount,status,txid,expires_at,paid_at",
      ).eq("consultant_id", consultantId).order("created_at", {
        ascending: false,
      }).limit(1).maybeSingle();
      if (error || !data) return null;
      const d = data as Record<string, unknown>;
      return {
        payment_id: String(d.payment_id),
        consultant_id: String(d.consultant_id),
        kit: String(d.kit),
        amount: Number(d.amount),
        status: String(d.status),
        txid: (d.txid as string | null) ?? null,
        expires_at: (d.expires_at as string | null) ?? null,
        paid_at: (d.paid_at as string | null) ?? null,
      };
    },
    async saveKitPixCharge(c) {
      const { error } = await sb.from("cielo_pix_charges").upsert({
        payment_id: c.paymentId,
        consultant_id: c.consultantId,
        kit: c.kit,
        amount: c.amount,
        status: String(c.status),
        txid: c.txid ?? null,
        expires_at: c.expiresAt ?? null,
      }, { onConflict: "payment_id" });
      if (error) {
        throw new Error("salvar cobrança Pix do kit: " + error.message);
      }
    },
    async confirmKitPixCharge(paymentId) {
      const { data, error } = await sb.from("cielo_pix_charges").update({
        status: "2",
        paid_at: new Date().toISOString(),
      }).eq("payment_id", paymentId).is("paid_at", null).select(
        "payment_id,consultant_id",
      );
      if (error) throw new Error("confirmar kit Pix: " + error.message);
      if (!Array.isArray(data) || data.length === 0) {
        return { result: "already-paid", code: null };
      }
      const consultantId = String(
        (data[0] as Record<string, unknown>).consultant_id,
      );
      const code = await confirmKitConsultant(consultantId);
      return { result: "confirmed", code };
    },
  };
  return {
    config,
    cielo,
    db,
    async getUserId(accessToken) {
      const { data, error } = await sb.auth.getUser(accessToken);
      if (error || !data?.user) return null;
      return data.user.id;
    },
    async isAdmin(accessToken) {
      // is_admin() lê o e-mail do JWT (tabela admins): precisa de um
      // cliente com o token DO USUÁRIO, não do service_role (que não
      // tem JWT e sempre retornaria false).
      if (!config.supabaseAnonKey) return false;
      const userSb = createClient(
        config.supabaseUrl,
        config.supabaseAnonKey,
        {
          auth: { persistSession: false },
          global: {
            headers: { Authorization: `Bearer ${accessToken}` },
          },
        },
      );
      const { data, error } = await userSb.rpc("my_is_admin");
      if (error) return false;
      return !!data;
    },
    async getConsultantByUserId(userId) {
      const { data, error } = await sb.from("consultants").select(
        "id,kit,payment_status,code",
      ).eq("auth_user_id", userId).maybeSingle();
      if (error || !data) return null;
      const d = data as Record<string, unknown>;
      return {
        id: String(d.id),
        kit: (d.kit as string | null) ?? null,
        payment_status: (d.payment_status as string | null) ?? null,
        code: (d.code as string | null) ?? null,
      };
    },
  };
}

// Rotas da função pix-charge (sem efeitos colaterais na importação:
// index.ts é só o entrypoint que serve este handler).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { loadConfig, type PixConfig } from "./config.ts";
import { EfiProvider, parseEfiWebhook } from "./efi.ts";
import { BbProvider, parseBbWebhook } from "./bb.ts";
import { InterProvider } from "./inter.ts";
import {
  confirmKitPayment,
  confirmPixPayment,
  type KitChargeRow,
  type OrderRow,
  type PixDb,
} from "./db.ts";
import { newTxid } from "./provider.ts";
import type { PixProvider } from "./provider.ts";
import { notifyMail } from "./notify.ts";

export const SITE_ORIGIN = "https://vivarthoficial.github.io";

/** Preços dos kits (iguais aos publicados no site). A cobrança do kit
 *  usa o preço do kit escolhido no cadastro. */
export const KIT_PRICES: Record<string, number> = {
  "Básico": 299.99,
  "Intermediário": 799.99,
  "Premium": 1099.99,
};

export interface PixDeps {
  config: PixConfig;
  provider: PixProvider;
  db: PixDb;
  /** Devolve o auth_user_id do portador do token, ou null. */
  getUserId: (accessToken: string) => Promise<string | null>;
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

export function makeHandler(deps: PixDeps) {
  const { config, provider, db } = deps;

  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    const action = url.searchParams.get("action") ?? "";
    try {
      // --- criar cobrança (pedido da loja ou kit do cadastro) ---
      if (action === "create" && req.method === "POST") {
        const body = (await req.json().catch(() => ({}))) as {
          order_no?: string;
          kind?: string;
        };
        if (body.kind === "kit") {
          const token = bearerToken(req);
          if (!token) return json(401, { error: "login necessário" });
          const userId = await deps.getUserId(token);
          if (!userId) return json(401, { error: "sessão inválida" });
          const c = await deps.getConsultantByUserId(userId);
          if (!c || !c.kit) {
            return json(400, { error: "escolha o kit antes de pagar" });
          }
          if (c.payment_status === "confirmado") {
            return json(200, { kind: "kit", paid: true, code: c.code });
          }
          const amount = KIT_PRICES[c.kit];
          if (!amount) return json(400, { error: "kit inválido" });
          const txid = newTxid();
          const charge = await provider.createCharge({
            txid,
            amount,
            pixKey: config.pixKey,
            expiresInSeconds: 3600,
            description: `Vivarth — Kit ${c.kit}`,
            orderNo: `KIT-${c.id.slice(0, 8)}`,
          });
          await db.saveKitCharge({
            txid,
            consultantId: c.id,
            kit: c.kit,
            amount,
            copiaECola: charge.copiaECola,
            qrImage: charge.qrImageBase64,
            expiresAt: charge.expiresAt,
          });
          return json(200, {
            kind: "kit",
            txid,
            copia_e_cola: charge.copiaECola,
            qr_image: charge.qrImageBase64,
            expires_at: charge.expiresAt,
            total: amount,
          });
        }

        const orderNo = String(body.order_no ?? "").trim().toUpperCase();
        if (!orderNo) return json(400, { error: "order_no obrigatório" });
        const order: OrderRow | null = await db.getOrderByNo(orderNo);
        if (!order) return json(404, { error: "pedido não encontrado" });
        if (order.pix_status === "CONCLUIDA" || order.pix_paid_at) {
          return json(200, {
            order_no: orderNo,
            paid: true,
            total: order.total,
          });
        }
        if (!(order.total > 0)) {
          return json(400, { error: "pedido sem valor" });
        }
        // Reaproveita cobrança ativa existente (recarrega a tela de QR).
        if (order.pix_txid && order.pix_copia_cola) {
          const st = await provider.getCharge(order.pix_txid).catch(() => null);
          if (st && st.status === "ATIVA") {
            return json(200, {
              order_no: orderNo,
              txid: order.pix_txid,
              copia_e_cola: order.pix_copia_cola,
              qr_image: order.pix_qr_image,
              expires_at: order.pix_expires_at,
              total: order.total,
            });
          }
        }
        const txid = order.pix_txid ?? newTxid();
        const charge = await provider.createCharge({
          txid,
          amount: order.total,
          pixKey: config.pixKey,
          expiresInSeconds: 3600,
          description: `Vivarth — Pedido ${orderNo}`,
          orderNo,
        });
        await db.saveCharge(
          orderNo,
          txid,
          charge.copiaECola,
          charge.qrImageBase64,
          charge.expiresAt,
        );
        return json(200, {
          order_no: orderNo,
          txid,
          copia_e_cola: charge.copiaECola,
          qr_image: charge.qrImageBase64,
          expires_at: charge.expiresAt,
          total: order.total,
        });
      }

      // --- consultar se já foi pago (polling do site) ---
      if (action === "status" && req.method === "GET") {
        const kind = url.searchParams.get("kind") ?? "";
        if (kind === "kit") {
          const token = bearerToken(req);
          if (!token) return json(401, { error: "login necessário" });
          const userId = await deps.getUserId(token);
          if (!userId) return json(401, { error: "sessão inválida" });
          const c = await deps.getConsultantByUserId(userId);
          if (!c) return json(404, { error: "cadastro não encontrado" });
          return json(200, {
            kind: "kit",
            paid: c.payment_status === "confirmado",
            code: c.code,
          });
        }
        const orderNo = (url.searchParams.get("order_no") ?? "")
          .trim()
          .toUpperCase();
        const order = orderNo ? await db.getOrderByNo(orderNo) : null;
        if (!order) return json(404, { error: "pedido não encontrado" });
        return json(200, {
          order_no: orderNo,
          paid: order.pix_status === "CONCLUIDA" || !!order.pix_paid_at,
          total: order.total,
        });
      }

      // --- webhook do provedor (Efí/Inter/BB) ---
      // BB usa o mesmo formato BCB que a Efí ({ pix: [...] }); o parse
      // é escolhido pelo provedor configurado. TODO(BB): confirmar o
      // formato exato do webhook do BB na homologação.
      if (action === "webhook" && req.method === "POST") {
        const raw: unknown = await req.json().catch(() => null);
        let events;
        try {
          events = config.provider === "bb"
            ? parseBbWebhook(raw)
            : parseEfiWebhook(raw);
        } catch (e) {
          return json(400, { error: String((e as Error).message ?? e) });
        }
        const out: unknown[] = [];
        for (const ev of events) {
          // Webhook é gatilho: reconsulta autenticada antes de confirmar.
          const st = await provider.getCharge(ev.txid).catch(() => null);
          if (
            !st || st.status !== "CONCLUIDA" ||
            Math.abs(st.amount - ev.amount) > 0.01
          ) {
            out.push({
              txid: ev.txid,
              result: "ignored",
              reason: "nao-concluido-ou-valor-diferente",
            });
            continue;
          }
          const order = await db.getOrderByTxid(ev.txid);
          if (order) {
            const res = await confirmPixPayment(db, { ...ev, raw });
            out.push({ txid: ev.txid, ...res });
            // Pagamento confirmado de verdade: e-mail de confirmação
            // (com os dados da nota fiscal) para o cliente.
            if (res.result === "confirmed") {
              await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
                template: "pagamento-aprovado",
                order_no: order.order_no,
              });
            }
            continue;
          }
          const kit: KitChargeRow | null = await db.getKitChargeByTxid(
            ev.txid,
          );
          if (kit) {
            const res = await confirmKitPayment(db, { ...ev, raw });
            out.push({ txid: ev.txid, ...res });
            // Kit pago de verdade: ID emitido + e-mail de boas-vindas
            // com o ID para o novo consultor.
            if (res.result === "confirmed") {
              await notifyMail(config.supabaseUrl, config.serviceRoleKey, {
                template: "bem-vindo",
                consultant_id: kit.consultant_id,
              });
            }
            continue;
          }
          out.push({
            txid: ev.txid,
            result: "ignored",
            reason: "txid-desconhecido",
          });
        }
        return json(200, { received: events.length, results: out });
      }

      return json(404, {
        error: "ação inválida (use action=create|status|webhook)",
      });
    } catch (e) {
      console.error(e);
      return json(500, { error: "erro interno" });
    }
  };
}

export function buildDeps(): PixDeps {
  // Implementação real (Supabase, service-role).
  const config = loadConfig();
  const base = {
    baseUrl: config.baseUrl,
    tokenPath: config.tokenPath,
    tokenUrl: config.tokenUrl ?? "https://oauth.bb.com.br/oauth/token",
    appKey: config.appKey ?? "",
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    certPem: config.certPem,
    keyPem: config.keyPem,
    pixKey: config.pixKey,
  };
  const provider: PixProvider = config.provider === "bb"
    ? new BbProvider(base)
    : config.provider === "inter"
    ? new InterProvider(base)
    : new EfiProvider(base);
  const sb = createClient(config.supabaseUrl, config.serviceRoleKey, {
    auth: { persistSession: false },
  });
  const cols =
    "order_no,total,consultant_code,buyer_consultant_id,items,pix_txid,pix_status,pix_paid_at,pix_copia_cola,pix_qr_image,pix_expires_at";
  const mapOrder = (o: Record<string, unknown>): OrderRow => ({
    order_no: String(o.order_no),
    total: Number(o.total),
    consultant_code: (o.consultant_code as string | null) ?? null,
    buyer_consultant_id: (o.buyer_consultant_id as string | null) ?? null,
    items: Array.isArray(o.items) ? (o.items as Array<{ id?: string }>) : [],
    pix_txid: (o.pix_txid as string | null) ?? null,
    pix_status: (o.pix_status as string | null) ?? null,
    pix_paid_at: (o.pix_paid_at as string | null) ?? null,
    pix_copia_cola: (o.pix_copia_cola as string | null) ?? null,
    pix_qr_image: (o.pix_qr_image as string | null) ?? null,
    pix_expires_at: (o.pix_expires_at as string | null) ?? null,
  });
  const db: PixDb = {
    async getOrderByNo(orderNo) {
      const { data, error } = await sb.from("orders").select(cols).eq(
        "order_no",
        orderNo,
      ).maybeSingle();
      if (error || !data) return null;
      return mapOrder(data as Record<string, unknown>);
    },
    async getOrderByTxid(txid) {
      const { data, error } = await sb.from("orders").select(cols).eq(
        "pix_txid",
        txid,
      ).maybeSingle();
      if (error || !data) return null;
      return mapOrder(data as Record<string, unknown>);
    },
    async saveCharge(orderNo, txid, copiaECola, qrImage, expiresAt) {
      const { error } = await sb.from("orders").update({
        pix_txid: txid,
        pix_status: "ATIVA",
        pix_copia_cola: copiaECola,
        pix_qr_image: qrImage,
        pix_expires_at: expiresAt,
      }).eq("order_no", orderNo);
      if (error) throw new Error("salvar cobrança: " + error.message);
    },
    async confirmOrder(orderNo, txid) {
      const { data, error } = await sb.from("orders").update({
        pix_status: "CONCLUIDA",
        pix_paid_at: new Date().toISOString(),
      }).eq("order_no", orderNo).eq("pix_txid", txid).is("pix_paid_at", null)
        .select("order_no");
      if (error) throw new Error("confirmar pedido: " + error.message);
      return Array.isArray(data) && data.length > 0
        ? "confirmed"
        : "already-paid";
    },
    async insertEvent(e) {
      const { error } = await sb.from("pix_events").insert({
        end_to_end_id: e.endToEndId,
        txid: e.txid,
        order_no: e.orderNo,
        amount: e.amount,
        raw: e.raw,
      });
      if (error && !String(error.message).includes("duplicate")) {
        throw new Error("log evento: " + error.message);
      }
    },
    async getKitChargeByTxid(txid) {
      if (!txid) return null;
      const { data, error } = await sb.from("pix_charges").select(
        "txid,consultant_id,kit,amount,status,paid_at",
      ).eq("txid", txid).maybeSingle();
      if (error || !data) return null;
      const d = data as Record<string, unknown>;
      return {
        txid: String(d.txid),
        consultant_id: String(d.consultant_id),
        kit: String(d.kit),
        amount: Number(d.amount),
        status: String(d.status),
        paid_at: (d.paid_at as string | null) ?? null,
      };
    },
    async saveKitCharge(c) {
      const { error } = await sb.from("pix_charges").insert({
        txid: c.txid,
        consultant_id: c.consultantId,
        kit: c.kit,
        amount: c.amount,
        status: "ATIVA",
        copia_e_cola: c.copiaECola,
        qr_image: c.qrImage,
        expires_at: c.expiresAt,
      });
      if (error) throw new Error("salvar cobrança do kit: " + error.message);
    },
    async confirmKitCharge(txid) {
      // Marca a cobrança como paga (trava: só quando ainda não foi paga).
      const { data, error } = await sb.from("pix_charges").update({
        status: "CONCLUIDA",
        paid_at: new Date().toISOString(),
      }).eq("txid", txid).is("paid_at", null).select(
        "txid,consultant_id",
      );
      if (error) throw new Error("confirmar kit: " + error.message);
      if (!Array.isArray(data) || data.length === 0) {
        const prev = await this.getKitChargeByTxid(txid);
        return { result: "already-paid", code: null };
      }
      const consultantId = String(
        (data[0] as Record<string, unknown>).consultant_id,
      );
      // Mesmo efeito do fluxo simulado: pagamento confirmado + ID emitido.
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
        // Emite o ID (VIV + 6 dígitos, único; tenta até conseguir).
        for (let t = 0; t < 20 && !code; t++) {
          const cand = "VIV" +
            String(100000 + Math.floor(Math.random() * 900000));
          const { error: cerr } = await sb.from("consultants").update({
            code: cand,
            status: "ativo",
            id_issued_at: now,
          }).eq("id", consultantId).is("code", null);
          if (!cerr) code = cand;
        }
      }
      return { result: "confirmed", code };
    },
  };
  return {
    config,
    provider,
    db,
    async getUserId(accessToken) {
      const { data, error } = await sb.auth.getUser(accessToken);
      if (error || !data?.user) return null;
      return data.user.id;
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

// Vivarth — send-mail: envia os e-mails automáticos do site.
// Chamadas:
//   - internas (função pix-charge, após confirmar um pagamento): com a
//     chave service_role; o destinatário e os dados vêm do banco.
//   - do site (checkout/cadastro, fluxo simulado): com a chave anon;
//     o destinatário tem que ser o e-mail do pedido/cadastro informado.
// Segurança: os templates são fixos (nada de corpo livre), o e-mail só
// vai para o endereço do pedido/cadastro, há trava anti-duplicata
// (tabela email_log) e limite de 5 e-mails por destinatário/hora.
// O checkout nunca quebra por causa de e-mail: erro aqui não volta
// para a tela de compra (o site ignora a falha e o erro fica no log).
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  GMAIL_FROM,
  MAIL_TEMPLATES,
  SITE_URL,
  isValidEmail,
  loadMailConfig,
  renderTemplate,
  sendMail,
  type MailData,
  type MailTemplate,
  type OrderMailData,
  type CadastroConfirmadoMailData,
  type ResetSenhaMailData,
  type WelcomeMailData,
} from "./email.ts";

const SITE_ORIGIN = SITE_URL;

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

interface MailRequest {
  template?: string;
  /** Remetente da Resend (só quando EMAIL_PROVIDER=resend). */
  from?: string;
  order_no?: string;
  consultant_id?: string;
  to?: string;
  /** Dados completos (pedidos locais/simulados sem linha no banco). */
  data?: Record<string, unknown>;
}

function asOrderData(
  row: Record<string, unknown>,
  extra: Record<string, unknown>,
): OrderMailData {
  const items = Array.isArray(row.items)
    ? (row.items as Array<Record<string, unknown>>).map((i) => ({
      name: String(i.name ?? i.id ?? "Produto Vivarth"),
      qty: Number(i.qty ?? 1),
      price: Number(i.price ?? 0),
    }))
    : [];
  return {
    order_no: String(row.order_no),
    nome: String(row.customer_name ?? extra.nome ?? "Cliente"),
    email: String(row.customer_email ?? extra.to ?? ""),
    address: (row.address as string | null) ?? null,
    total: Number(row.total ?? extra.total ?? 0),
    items,
    discount: (extra.discount as number | null) ?? null,
    coupon: (extra.coupon as string | null) ?? null,
    payment: (row.payment as string | null) ??
      (extra.payment as string | null) ?? "Pix",
    motivo: (extra.motivo as string | null) ?? null,
    simulado: Boolean(extra.simulado),
  };
}

export function makeMailHandler(deps: {
  supabaseUrl: string;
  serviceRoleKey: string;
  anonKey: string;
  // Cliente injetado (só nos testes); sem ele, cria o cliente real.
  // deno-lint-ignore no-explicit-any
  client?: any;
  // Função de envio injetada (só nos testes); sem ela, usa o provedor.
  sendFn?: (
    cfg: ReturnType<typeof loadMailConfig>,
    mail: { from: string; to: string; subject: string; html: string; text: string },
  ) => Promise<{ messageId: string | null; provider: string }>;
}) {
  const sb = deps.client ?? createClient(deps.supabaseUrl, deps.serviceRoleKey, {
    auth: { persistSession: false },
  });
  const sender = deps.sendFn ?? sendMail;

  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    const url = new URL(req.url);
    if (req.method === "GET" && url.searchParams.get("action") === "health") {
      return json(200, { ok: true, provider: loadMailConfig().provider });
    }
    if (req.method !== "POST") return json(405, { error: "use POST" });

    const body = (await req.json().catch(() => ({}))) as MailRequest;
    const template = String(body.template ?? "") as MailTemplate;
    if (!MAIL_TEMPLATES.includes(template)) {
      return json(400, { error: "template inválido" });
    }
    const token = bearerToken(req);
    const internal = !!token && token === deps.serviceRoleKey;
    const external = !!token && token === deps.anonKey;
    if (!internal && !external) return json(401, { error: "não autorizado" });

    const extra = (body.data ?? {}) as Record<string, unknown>;
    const orderNo = String(body.order_no ?? extra.order_no ?? "")
      .trim().toUpperCase();
    const consultantId = String(body.consultant_id ?? extra.consultant_id ?? "")
      .trim();
    let data: MailData | null = null;
    let to = String(body.to ?? extra.email ?? "").trim().toLowerCase();

    try {
      // --- resolve os dados e o destinatário (fonte: o banco) ---
      // Templates de cadastro/senha: os dados vêm do site ou de outra
      // função (auth-reset), com service_role ou com a chave anon.
      if (template === "cadastro-confirmado" || template === "redefinir-senha") {
        const nome = String(extra.nome ?? "").trim();
        if (!nome) return json(400, { error: "informe o nome" });
        if (template === "cadastro-confirmado") {
          data = { nome, email: String(extra.email ?? "") } as CadastroConfirmadoMailData;
        } else {
          const codigo = String(extra.codigo ?? "").trim();
          const expira = Number(extra.expira_minutos ?? 15);
          if (!/^\d{6}$/.test(codigo)) {
            return json(400, { error: "código inválido" });
          }
          if (!Number.isFinite(expira) || expira <= 0) {
            return json(400, { error: "validade do código inválida" });
          }
          data = {
            nome,
            email: String(extra.email ?? ""),
            codigo,
            expira_minutos: expira,
          } as ResetSenhaMailData;
        }
        to = (data as CadastroConfirmadoMailData).email.toLowerCase();
      } else if (orderNo) {
        const { data: row, error } = await sb.from("orders").select(
          "order_no,customer_name,customer_email,address,total,items,payment,created_at",
        ).eq("order_no", orderNo).maybeSingle();
        if (error || !row) {
          return json(404, { error: "pedido não encontrado" });
        }
        data = asOrderData(row as Record<string, unknown>, extra);
        to = data.email.toLowerCase();
      } else if (consultantId) {
        const { data: row, error } = await sb.from("consultants").select(
          "id,nome,email,code,kit",
        ).eq("id", consultantId).maybeSingle();
        if (error || !row) {
          return json(404, { error: "cadastro não encontrado" });
        }
        const r = row as Record<string, unknown>;
        data = {
          nome: String(r.nome ?? "Consultor"),
          email: String(r.email ?? ""),
          code: String(r.code ?? ""),
          kit: String(r.kit ?? ""),
        } as WelcomeMailData;
        to = data.email.toLowerCase();
      } else if (extra.order_no || extra.email) {
        // Pedido local/simulado (sem linha no banco): os dados vêm do
        // site; só vale para templates de pedido e com e-mail válido.
        if (template === "bem-vindo") {
          return json(400, { error: "bem-vindo precisa do cadastro" });
        }
        const items = Array.isArray(extra.items)
          ? (extra.items as Array<Record<string, unknown>>).map((i) => ({
            name: String(i.name ?? i.id ?? "Produto Vivarth"),
            qty: Number(i.qty ?? 1),
            price: Number(i.price ?? 0),
          }))
          : [];
        data = {
          order_no: String(extra.order_no ?? "").toUpperCase(),
          nome: String(extra.nome ?? "Cliente"),
          email: String(extra.email ?? ""),
          address: (extra.address as string | null) ?? null,
          total: Number(extra.total ?? 0),
          items,
          discount: (extra.discount as number | null) ?? null,
          coupon: (extra.coupon as string | null) ?? null,
          payment: (extra.payment as string | null) ?? "Pix",
          motivo: (extra.motivo as string | null) ?? null,
          simulado: Boolean(extra.simulado),
        } as OrderMailData;
        to = data.email.toLowerCase();
      } else {
        return json(400, { error: "informe order_no, consultant_id ou os dados do pedido" });
      }

      if (template === "bem-vindo" && !(data as WelcomeMailData).code) {
        return json(400, { error: "ID ainda não emitido" });
      }
      if (!isValidEmail(to)) return json(400, { error: "e-mail inválido" });
      // Chamada externa: o destinatário tem que ser o do pedido/cadastro.
      if (!internal && body.to && String(body.to).trim().toLowerCase() !== to) {
        return json(403, { error: "destinatário diferente do pedido" });
      }

      // --- trava anti-duplicata (um e-mail por template/pedido) ---
      // "redefinir-senha" fica FORA da trava: cada código novo precisa
      // chegar, mesmo que outro código já tenha sido enviado antes.
      // O limite de 5 e-mails por destinatário/hora continua valendo.
      // "cadastro-confirmado" não tem pedido nem consultor: a trava é
      // por (template, destinatário) — uma confirmação por e-mail.
      const dedupe = { template, order_no: orderNo || null, consultant_id: consultantId || null };
      if (template !== "redefinir-senha") {
        let seenQ = sb.from("email_log").select("id")
          .eq("template", template).eq("status", "enviado");
        if (template === "cadastro-confirmado") {
          seenQ = seenQ.eq("recipient", to);
        } else {
          seenQ = dedupe.order_no
            ? seenQ.eq("order_no", dedupe.order_no)
            : seenQ.is("order_no", null);
          seenQ = dedupe.consultant_id
            ? seenQ.eq("consultant_id", dedupe.consultant_id)
            : seenQ.is("consultant_id", null);
        }
        const { data: seen } = await seenQ.maybeSingle();
        if (seen) return json(200, { sent: false, reason: "ja-enviado" });
      }

      // --- limite: 5 e-mails por destinatário/hora ---
      const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const { count } = await sb.from("email_log").select("id", {
        count: "exact",
        head: true,
      }).eq("recipient", to).gte("created_at", since);
      if ((count ?? 0) >= 5) return json(429, { error: "limite de e-mails por hora" });

      const cfg = loadMailConfig();
      const rendered = renderTemplate(template, data);
      const from = cfg.provider === "resend"
        ? (String(body.from ?? "") || `Vivarth <contato@vivarth.com.br>`)
        : `Vivarth <${GMAIL_FROM}>`;
      let messageId: string | null = null;
      try {
        const sent = await sender(cfg, { from, to, ...rendered });
        messageId = sent.messageId;
      } catch (e) {
        const msg = String((e as Error).message ?? e);
        await sb.from("email_log").insert({
          template,
          recipient: to,
          order_no: dedupe.order_no,
          consultant_id: dedupe.consultant_id,
          status: msg.startsWith("email-nao-configurado")
            ? "nao-configurado"
            : "erro",
          provider: cfg.provider,
          error: msg,
        }).then(() => undefined);
        return json(503, { error: msg });
      }

      await sb.from("email_log").insert({
        template,
        recipient: to,
        order_no: dedupe.order_no,
        consultant_id: dedupe.consultant_id,
        status: "enviado",
        provider: cfg.provider,
        provider_message_id: messageId,
      }).then(() => undefined);
      return json(200, { sent: true, provider: cfg.provider, message_id: messageId });
    } catch (e) {
      console.error(e);
      return json(500, { error: "erro interno" });
    }
  };
}

export default function handler(req: Request): Promise<Response> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  return makeMailHandler({ supabaseUrl, serviceRoleKey, anonKey })(req);
}

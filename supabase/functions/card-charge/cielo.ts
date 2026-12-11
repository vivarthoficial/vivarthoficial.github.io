// Vivarth — card-charge: cliente da API E-commerce 3.0 da Cielo e do
// Silent Order Post (SOP). O número do cartão e o CVV NUNCA passam por
// aqui: o navegador tokeniza pela Cielo (SOP) e só o PaymentToken (uso
// único, ~20 min) chega à função. O Pix também passa por aqui
// (Provider "Cielo2"): a função gera o QR Code e o código copia-e-cola;
// o cliente paga no app do banco e a Cielo avisa por webhook.
// Documentação: docs.cielo.com.br.
//
// Status da venda (Payment.Status): 1 autorizado, 2 pagamento
// confirmado, 3 negado, 10 estornado, 11 reembolsado, 12 pendente,
// 13 cancelado, 20 agendado.
import type { CieloConfig } from "./config.ts";

/** Expiração do QR Code Pix: 30 min (1800 s), igual à tela de Pix do
 *  site. A Cielo aceita no máximo 24 h (86400 s). */
export const PIX_QR_EXPIRATION_SECONDS = 1800;

export const SALE_STATUS_LABELS: Record<number, string> = {
  1: "autorizado",
  2: "pagamento confirmado",
  3: "negado",
  10: "estornado",
  11: "reembolsado",
  12: "pendente",
  13: "cancelado",
  20: "agendado",
};

export function saleStatusLabel(status: number): string {
  return SALE_STATUS_LABELS[status] ?? `status ${status}`;
}

/** Só crédito por enquanto. Débito exige autenticação 3DS (o banco do
 *  cliente abre uma tela de confirmação e volta para o site) — fluxo
 *  ainda não implementado; a função recusa DebitCard com erro claro. */
export type CardSaleType = "CreditCard";

export interface CieloSaleRequest {
  orderNo: string;
  customerName: string;
  /** CPF (11 dígitos) ou CNPJ (14 dígitos), só números. */
  customerIdentity: string;
  identityType: "CPF" | "CNPJ";
  /** Valor em centavos (ex.: R$ 100,00 = 10000). */
  amountCents: number;
  installments: number;
  /** Token de uso único do Silent Order Post (o site só envia este). */
  paymentToken?: string;
  /** Token permanente do cartão (só quando enableTokenize=true no SOP;
   *  o site não usa — a venda usa PaymentToken). */
  cardToken?: string;
  brand?: string;
  /** CVV — só com CardToken, nunca com PaymentToken; o site não envia. */
  securityCode?: string;
  type?: CardSaleType;
}

export interface CieloSaleResult {
  paymentId: string;
  status: number;
  statusLabel: string;
  returnCode: string;
  returnMessage: string;
  amountCents: number;
  installments: number;
  brand?: string;
  cardLast4?: string;
  tid?: string;
  authorizationCode?: string;
}

export interface SopTokenResult {
  /** MerchantId (público no SOP) e ambiente, para o site. */
  merchantId: string;
  environment: "sandbox" | "production";
  /** AccessToken do SOP (válido ~20 min) — o navegador usa para
   *  tokenizar o cartão. Não autoriza cobrança nenhuma sozinho. */
  accessToken: string;
  scriptUrl: string;
  expiresIn: string;
}

/** Pedido de Pix (Type "Pix", Provider "Cielo2"). */
export interface CieloPixSaleRequest {
  orderNo: string;
  customerName: string;
  /** CPF (11 dígitos) ou CNPJ (14 dígitos), só números. */
  customerIdentity: string;
  identityType: "CPF" | "CNPJ";
  /** Valor em centavos (ex.: R$ 100,00 = 10000). */
  amountCents: number;
  /** Provedor Pix. Padrão: "Cielo2" em produção. No sandbox a Cielo
   *  RECUSA Cielo2 (HTTP 400, Code 129 "Affiliation not found" — a
   *  nova integração Pix ainda não tem sandbox, segundo a
   *  documentação); lá o padrão é "Simulado", que devolve um QR de
   *  teste (QrCodeString falso, pix@example.com) e permite testar o
   *  fluxo inteiro — criar, consultar e remover o QR. */
  provider?: "Cielo2" | "Simulado";
}

export interface CieloPixSaleResult {
  paymentId: string;
  status: number;
  statusLabel: string;
  returnCode: string;
  returnMessage: string;
  amountCents: number;
  /** Base64 da imagem do QR Code (PNG). */
  qrCodeBase64: string;
  /** Código Pix copia-e-cola. */
  qrCodeString: string;
  /** txid do Pix (Payment.SentOrderId; no provedor Simulado é o
   *  MerchantOrderId devolvido). */
  txid: string;
  /** ISO da expiração do QR — preenchido pelo handler (criação +
   *  1800 s), não vem da Cielo. */
  expiresAt?: string;
}

export interface CieloClient {
  createSale(req: CieloSaleRequest): Promise<CieloSaleResult>;
  getSale(paymentId: string): Promise<CieloSaleResult>;
  /** Estorna/cancela uma venda (PUT /1/sales/{paymentId}/void).
   *  Serve também para remover um QR Code Pix ainda não pago. */
  voidSale(paymentId: string, amountCents?: number): Promise<CieloSaleResult>;
  sopAccessToken(): Promise<SopTokenResult>;
  /** Cria uma cobrança Pix e devolve o QR Code + copia-e-cola. */
  createPixCharge(req: CieloPixSaleRequest): Promise<CieloPixSaleResult>;
  /** Consulta uma venda Pix por PaymentId. */
  getPixSale(paymentId: string): Promise<CieloPixSaleResult>;
}

function authHeaders(cfg: CieloConfig): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "MerchantId": cfg.merchantId,
    "MerchantKey": cfg.merchantKey,
  };
}

function mapSale(j: Record<string, unknown>): CieloSaleResult {
  // Criação e consulta devolvem a venda em `Payment`; captura e
  // cancelamento (void) devolvem o resultado "achatado" no topo.
  const p = ((j.Payment ?? j) as Record<string, unknown>);
  const cc = (p.CreditCard ?? p.DebitCard ?? {}) as Record<string, unknown>;
  const num = (cc.CardNumber as string | undefined) ?? "";
  const last4 = num.replace(/\D/g, "").slice(-4) || undefined;
  return {
    paymentId: String(p.PaymentId ?? ""),
    status: Number(p.Status ?? 0),
    statusLabel: saleStatusLabel(Number(p.Status ?? 0)),
    returnCode: String(p.ReturnCode ?? ""),
    returnMessage: String(p.ReturnMessage ?? ""),
    amountCents: Number(p.Amount ?? 0),
    installments: Number(p.Installments ?? 1),
    brand: (cc.Brand as string | undefined) ?? undefined,
    cardLast4: last4,
    tid: (p.Tid as string | undefined) ?? undefined,
    authorizationCode: (p.AuthorizationCode as string | undefined) ??
      undefined,
  };
}

function mapPixSale(j: Record<string, unknown>): CieloPixSaleResult {
  // Criação e consulta devolvem a venda em `Payment`; o void (remoção
  // do QR) devolve o resultado "achatado" no topo, sem QR.
  const p = ((j.Payment ?? j) as Record<string, unknown>);
  const txid = String(p.SentOrderId ?? p.Tid ?? "");
  return {
    paymentId: String(p.PaymentId ?? ""),
    status: Number(p.Status ?? 0),
    statusLabel: saleStatusLabel(Number(p.Status ?? 0)),
    returnCode: String(p.ReturnCode ?? ""),
    returnMessage: String(p.ReturnMessage ?? ""),
    amountCents: Number(p.Amount ?? 0),
    qrCodeBase64: String(p.QrCodeBase64Image ?? ""),
    qrCodeString: String(p.QrCodeString ?? ""),
    txid,
  };
}

async function cieloFetch(
  url: string,
  init: RequestInit,
  what: string,
): Promise<Record<string, unknown>> {
  let r: Response;
  try {
    r = await fetch(url, init);
  } catch (e) {
    throw new Error(`Cielo ${what}: sem resposta (${String(e)})`);
  }
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) {
    // Erro de validação da Cielo: [{Code, Message}].
    const arr = Array.isArray(j) ? j as Array<Record<string, unknown>> : null;
    const msg = arr && arr[0]
      ? `${arr[0].Code}: ${arr[0].Message}`
      : (j.Message as string | undefined) ?? `HTTP ${r.status}`;
    throw new Error(`Cielo ${what}: ${msg}`);
  }
  return j;
}

export class HttpCieloClient implements CieloClient {
  constructor(private cfg: CieloConfig) {}

  private requireCredentials(): void {
    if (!this.cfg.merchantId || !this.cfg.merchantKey) {
      throw new Error(
        "Cielo sem credenciais: salve CIELO_MERCHANT_ID e CIELO_MERCHANT_KEY nos secrets do Supabase",
      );
    }
  }

  async createSale(req: CieloSaleRequest): Promise<CieloSaleResult> {
    this.requireCredentials();
    if (req.type && req.type !== "CreditCard") {
      throw new Error("só cartão de crédito por enquanto");
    }
    if (!req.paymentToken && !req.cardToken) {
      throw new Error("payment_token obrigatório");
    }
    const creditCard: Record<string, unknown> = {};
    if (req.paymentToken) creditCard.PaymentToken = req.paymentToken;
    if (req.cardToken) creditCard.CardToken = req.cardToken;
    if (req.brand) creditCard.Brand = req.brand;
    if (req.securityCode) creditCard.SecurityCode = req.securityCode;
    const body = {
      MerchantOrderId: req.orderNo,
      Customer: {
        Name: req.customerName,
        Identity: req.customerIdentity,
        IdentityType: req.identityType,
      },
      Payment: {
        Type: "CreditCard",
        Amount: req.amountCents,
        Installments: req.installments,
        // Autoriza e captura na mesma chamada (venda à vista/parcelada
        // comum de loja). Sem captura separada no fluxo do site.
        Capture: true,
        SoftDescriptor: "VIVARTH",
        CreditCard: creditCard,
      },
    };
    const j = await cieloFetch(
      `${this.cfg.apiBase}/1/sales/`,
      {
        method: "POST",
        headers: authHeaders(this.cfg),
        body: JSON.stringify(body),
      },
      "criar venda",
    );
    return mapSale(j);
  }

  async getSale(paymentId: string): Promise<CieloSaleResult> {
    this.requireCredentials();
    const j = await cieloFetch(
      `${this.cfg.queryBase}/1/sales/${encodeURIComponent(paymentId)}`,
      { method: "GET", headers: authHeaders(this.cfg) },
      "consultar venda",
    );
    return mapSale(j);
  }

  async voidSale(
    paymentId: string,
    amountCents?: number,
  ): Promise<CieloSaleResult> {
    this.requireCredentials();
    const url = amountCents
      ? `${this.cfg.apiBase}/1/sales/${encodeURIComponent(paymentId)}/void?amount=${amountCents}`
      : `${this.cfg.apiBase}/1/sales/${encodeURIComponent(paymentId)}/void`;
    const j = await cieloFetch(
      url,
      { method: "PUT", headers: authHeaders(this.cfg) },
      "cancelar venda",
    );
    return mapSale(j);
  }

  async createPixCharge(req: CieloPixSaleRequest): Promise<CieloPixSaleResult> {
    this.requireCredentials();
    // Em produção o provedor é sempre Cielo2. No sandbox a Cielo
    // recusa Cielo2 (Code 129 "Affiliation not found"), então o padrão
    // lá é Simulado — QR de teste, fluxo completo testável.
    const provider = req.provider ?? (this.cfg.sandbox ? "Simulado" : "Cielo2");
    const body = {
      MerchantOrderId: req.orderNo,
      Customer: {
        Name: req.customerName,
        Identity: req.customerIdentity,
        IdentityType: req.identityType,
      },
      Payment: {
        Type: "Pix",
        Provider: provider,
        Amount: req.amountCents,
        QrCode: { Expiration: PIX_QR_EXPIRATION_SECONDS },
      },
    };
    const j = await cieloFetch(
      `${this.cfg.apiBase}/1/sales/`,
      {
        method: "POST",
        headers: authHeaders(this.cfg),
        body: JSON.stringify(body),
      },
      "criar Pix",
    );
    return mapPixSale(j);
  }

  async getPixSale(paymentId: string): Promise<CieloPixSaleResult> {
    this.requireCredentials();
    const j = await cieloFetch(
      `${this.cfg.queryBase}/1/sales/${encodeURIComponent(paymentId)}`,
      { method: "GET", headers: authHeaders(this.cfg) },
      "consultar Pix",
    );
    return mapPixSale(j);
  }

  async sopAccessToken(): Promise<SopTokenResult> {
    if (!this.cfg.sopClientId || !this.cfg.sopClientSecret) {
      throw new Error(
        "SOP sem credenciais: salve CIELO_SOP_CLIENT_ID e CIELO_SOP_CLIENT_SECRET nos secrets do Supabase",
      );
    }
    // 1) OAuth2 (Braspag): client_credentials com Basic base64.
    const basic = btoa(`${this.cfg.sopClientId}:${this.cfg.sopClientSecret}`);
    const tok = await cieloFetch(
      `${this.cfg.sopAuthBase}/oauth2/token`,
      {
        method: "POST",
        headers: {
          "Authorization": `Basic ${basic}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "grant_type=client_credentials",
      },
      "SOP OAuth2",
    );
    const oauth = String(tok.access_token ?? "");
    if (!oauth) throw new Error("Cielo SOP OAuth2: sem access_token");
    // 2) AccessToken do SOP (válido ~20 min).
    const at = await cieloFetch(
      `${this.cfg.sopApiBase}/post/api/public/v2/accesstoken`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "MerchantId": this.cfg.merchantId,
          "Authorization": `Bearer ${oauth}`,
        },
      },
      "SOP AccessToken",
    );
    const accessToken = String(at.AccessToken ?? "");
    if (!accessToken) throw new Error("Cielo SOP: sem AccessToken");
    return {
      merchantId: this.cfg.merchantId,
      environment: this.cfg.sandbox ? "sandbox" : "production",
      accessToken,
      scriptUrl: this.cfg.sopScriptUrl,
      expiresIn: String(at.ExpiresIn ?? ""),
    };
  }
}

// Vivarth — pix-charge: provedor Pix do Banco do Brasil (conta PJ).
//
// NOVO ARQUIVO — rascunho para revisão. Não foi feito push nem deploy.
// Segue o mesmo padrão do EfiProvider (./efi.ts) e a interface PixProvider
// (./provider.ts): cobrança imediata no padrão do Banco Central,
// PUT /pix/v2/cob/{txid}, consulta GET /pix/v2/cob/{txid} e QR via
// GET /pix/v2/loc/{id}/qrcode. O resto do fluxo (create/status/webhook,
// confirmação idempotente no banco, site) não muda.
//
// Diferenças BB vs Efí — ver README.md nesta pasta.
// A CONFIRMAR na homologação (marcado com TODO(BB) no código):
//   1. Host/token de homologação e base Pix de homologação.
//   2. Se o token exige também o header gw-dev-app-key (incluímos por
//      segurança; o gateway do BB exige app key em toda chamada).
//   3. Escopos exatos aceitos no token (usamos cob.write cob.read
//      pix.write pix.read).
//   4. Formato exato do webhook do BB e o cadastro via
//      PUT /pix/v2/webhook/{chave}.
//   5. Se o BB exige a app key como query (?gw-dev-app-key=...) em vez
//      de / além do header em alguma rota (algumas fontes citam query).
//
// Credenciais chegam por secrets do Supabase (BB_CLIENT_ID,
// BB_CLIENT_SECRET, BB_APP_KEY, BB_CERT_PEM, BB_KEY_PEM, BB_PIX_KEY),
// nunca no código e nunca no chat. O certificado é o A1 da empresa,
// com a parte pública cadastrada no Portal Developers BB.
import { makeMtlsRequest, type HttpRequestFn } from "./http.ts";
import {
  toCentsBRL,
  type PixChargeRequest,
  type PixChargeResult,
  type PixChargeStatus,
  type PixProvider,
} from "./provider.ts";

export const BB_PROD_BASE_URL = "https://api-pix.bb.com.br";
export const BB_PROD_TOKEN_URL = "https://oauth.bb.com.br/oauth/token";
// TODO(BB) Confirmar na homologação: a base Pix de homologação.
// Candidatos vistos em fontes de terceiros (não oficiais): 
// https://api-pix.hm.bb.com.br — NÃO usar sem confirmar no portal.
export const BB_HOMOLOG_TOKEN_URL = "https://oauth.hm.bb.com.br/oauth/token";

/** Escopos pedidos no token para cobrança imediata + leitura de Pix. */
export const BB_SCOPES = "cob.write cob.read pix.write pix.read";

export interface BbWebhookEvent {
  txid: string;
  endToEndId: string;
  amount: number;
  horario?: string;
}

/**
 * Valida a forma do webhook do BB.
 * TODO(BB) Confirmar na homologação: o BB segue o padrão BCB
 * ({ pix: [{ txid, endToEndId, valor, horario }] }), igual ao da Efí.
 * Se o BB enviar outro formato, ajustar aqui — o webhook continua sendo
 * só um gatilho: a confirmação real é a reconsulta autenticada
 * (getCharge) feita por quem chama esta função.
 */
export function parseBbWebhook(body: unknown): BbWebhookEvent[] {
  if (!body || typeof body !== "object") {
    throw new Error("webhook: corpo inválido");
  }
  const pix = (body as { pix?: unknown }).pix;
  if (!Array.isArray(pix) || pix.length === 0) {
    throw new Error("webhook: sem eventos pix");
  }
  return pix.map((p) => {
    const e = p as Record<string, unknown>;
    const txid = typeof e.txid === "string" ? e.txid : "";
    const endToEndId = typeof e.endToEndId === "string" ? e.endToEndId : "";
    const amount = Number(e.valor);
    if (!txid || !endToEndId || !Number.isFinite(amount) || amount <= 0) {
      throw new Error("webhook: evento pix incompleto");
    }
    return {
      txid,
      endToEndId,
      amount,
      horario: typeof e.horario === "string" ? e.horario : undefined,
    };
  });
}

export interface BbCfg {
  baseUrl: string;
  /** URL completa do token, ex.: https://oauth.bb.com.br/oauth/token */
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  /** Developer Application Key — header gw-dev-app-key em toda chamada. */
  appKey: string;
  certPem: string;
  keyPem: string;
  pixKey: string;
  /** Escopos do token; padrão BB_SCOPES. */
  scopes?: string;
}

export class BbProvider implements PixProvider {
  readonly name = "bb";
  private request: HttpRequestFn;
  private token: string | null = null;
  private tokenExpiresAt = 0;

  constructor(
    private cfg: BbCfg,
    request?: HttpRequestFn,
  ) {
    if (!cfg.appKey) {
      throw new Error("bb: BB_APP_KEY (gw-dev-app-key) ausente");
    }
    this.request = request ?? makeMtlsRequest(cfg.certPem, cfg.keyPem);
  }

  private async getToken(): Promise<string> {
    if (this.token && Date.now() < this.tokenExpiresAt - 30_000) {
      return this.token;
    }
    const basic = btoa(`${this.cfg.clientId}:${this.cfg.clientSecret}`);
    const scopes = this.cfg.scopes ?? BB_SCOPES;
    // BB: corpo form-urlencoded (diferente da Efí, que usa JSON).
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      scope: scopes,
    }).toString();
    const r = await this.request({
      method: "POST",
      url: this.cfg.tokenUrl,
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded",
        // TODO(BB) Confirmar se o token exige a app key. O gateway do BB
        // exige app key em toda chamada; incluímos aqui e nas demais.
        "gw-dev-app-key": this.cfg.appKey,
      },
      body,
    });
    const j = r.json as
      | { access_token?: string; expires_in?: number; scope?: string }
      | null;
    if (r.status !== 200 || !j?.access_token) {
      throw new Error(
        `bb oauth falhou (${r.status}): ${r.text.slice(0, 200)}`,
      );
    }
    this.token = j.access_token;
    // Token do BB dura ~600 s segundo fontes de terceiros; usar o
    // expires_in devolvido, com padrão conservador de 600 s.
    this.tokenExpiresAt = Date.now() + (j.expires_in ?? 600) * 1000;
    return this.token;
  }

  private async authed(method: string, path: string, body?: unknown) {
    const token = await this.getToken();
    return await this.request({
      method,
      url: `${this.cfg.baseUrl}${path}`,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "gw-dev-app-key": this.cfg.appKey,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async createCharge(req: PixChargeRequest): Promise<PixChargeResult> {
    // PUT com txid próprio: idempotente no lado do BB (padrão BCB).
    const r = await this.authed("PUT", `/pix/v2/cob/${req.txid}`, {
      calendario: { expiracao: req.expiresInSeconds },
      valor: { original: toCentsBRL(req.amount) },
      chave: req.pixKey,
      solicitacaoPagador: req.description.slice(0, 140),
      infoAdicionais: [{ nome: "Pedido", valor: req.orderNo }],
    });
    const j = r.json as Record<string, unknown> | null;
    if ((r.status !== 200 && r.status !== 201) || !j) {
      throw new Error(
        `bb criar cobrança falhou (${r.status}): ${r.text.slice(0, 300)}`,
      );
    }
    const loc = j.loc as { id?: number | string } | undefined;
    let qrImageBase64: string | null = null;
    let copiaECola =
      typeof j.pixCopiaECola === "string" ? j.pixCopiaECola : "";
    if (loc?.id !== undefined) {
      const q = await this.authed("GET", `/pix/v2/loc/${loc.id}/qrcode`);
      const qj = q.json as { qrcode?: string; imagemQrcode?: string } | null;
      if (q.status === 200 && qj) {
        if (typeof qj.qrcode === "string" && qj.qrcode) {
          copiaECola = qj.qrcode;
        }
        if (typeof qj.imagemQrcode === "string") {
          qrImageBase64 = qj.imagemQrcode;
        }
      }
    }
    const calendario = j.calendario as
      | { criacao?: string; expiracao?: number }
      | undefined;
    const expiresAt = calendario?.criacao
      ? new Date(
          new Date(calendario.criacao).getTime() +
            (calendario.expiracao ?? req.expiresInSeconds) * 1000,
        ).toISOString()
      : new Date(Date.now() + req.expiresInSeconds * 1000).toISOString();
    return {
      txid: String(j.txid ?? req.txid),
      status: String(j.status ?? "ATIVA"),
      copiaECola,
      qrImageBase64,
      expiresAt,
      location: typeof j.location === "string" ? j.location : undefined,
    };
  }

  async getCharge(txid: string): Promise<PixChargeStatus> {
    const r = await this.authed("GET", `/pix/v2/cob/${txid}`);
    const j = r.json as { status?: string; valor?: { original?: string } } | null;
    if (r.status !== 200 || !j) {
      throw new Error(
        `bb consultar cobrança falhou (${r.status}): ${r.text.slice(0, 200)}`,
      );
    }
    return {
      txid,
      status: String(j.status ?? ""),
      amount: Number(j.valor?.original ?? NaN),
    };
  }

  /**
   * Cadastra o webhook do Pix no BB para a chave Pix da conta PJ.
   * TODO(BB) Confirmar na homologação: path exato
   * PUT /pix/v2/webhook/{chave} e o nome do campo da URL
   * (aqui: webhookUrl, padrão BCB).
   */
  async registerWebhook(webhookUrl: string): Promise<void> {
    const r = await this.authed(
      "PUT",
      `/pix/v2/webhook/${encodeURIComponent(this.cfg.pixKey)}`,
      { webhookUrl },
    );
    if (r.status !== 200 && r.status !== 201 && r.status !== 204) {
      throw new Error(
        `bb cadastrar webhook falhou (${r.status}): ${r.text.slice(0, 300)}`,
      );
    }
  }
}

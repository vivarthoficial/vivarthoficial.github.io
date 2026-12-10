import { makeMtlsRequest, type HttpRequestFn } from "./http.ts";
import {
  toCentsBRL,
  type PixChargeRequest,
  type PixChargeResult,
  type PixChargeStatus,
  type PixProvider,
} from "./provider.ts";

export interface EfiWebhookEvent {
  txid: string;
  endToEndId: string;
  amount: number;
  horario?: string;
}

/** Valida a forma do webhook da Efí. A Efí NÃO assina o corpo: o webhook
 *  é só um gatilho — a confirmação real é a reconsulta autenticada
 *  (getCharge) feita por quem chama esta função. */
export function parseEfiWebhook(body: unknown): EfiWebhookEvent[] {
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

export interface EfiCfg {
  baseUrl: string;
  tokenPath: string;
  clientId: string;
  clientSecret: string;
  certPem: string;
  keyPem: string;
  pixKey: string;
}

export class EfiProvider implements PixProvider {
  readonly name = "efi";
  private request: HttpRequestFn;
  private token: string | null = null;
  private tokenExpiresAt = 0;

  constructor(
    private cfg: EfiCfg,
    request?: HttpRequestFn,
  ) {
    this.request = request ?? makeMtlsRequest(cfg.certPem, cfg.keyPem);
  }

  private async getToken(): Promise<string> {
    if (this.token && Date.now() < this.tokenExpiresAt - 30_000) {
      return this.token;
    }
    const basic = btoa(`${this.cfg.clientId}:${this.cfg.clientSecret}`);
    const r = await this.request({
      method: "POST",
      url: `${this.cfg.baseUrl}${this.cfg.tokenPath}`,
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ grant_type: "client_credentials" }),
    });
    const j = r.json as { access_token?: string; expires_in?: number } | null;
    if (r.status !== 200 || !j?.access_token) {
      throw new Error(
        `efi oauth falhou (${r.status}): ${r.text.slice(0, 200)}`,
      );
    }
    this.token = j.access_token;
    this.tokenExpiresAt = Date.now() + (j.expires_in ?? 3600) * 1000;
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
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async createCharge(req: PixChargeRequest): Promise<PixChargeResult> {
    // PUT com txid próprio: idempotente no lado da Efí.
    const r = await this.authed("PUT", `/v2/cob/${req.txid}`, {
      calendario: { expiracao: req.expiresInSeconds },
      valor: { original: toCentsBRL(req.amount) },
      chave: req.pixKey,
      solicitacaoPagador: req.description.slice(0, 140),
      infoAdicionais: [{ nome: "Pedido", valor: req.orderNo }],
    });
    const j = r.json as Record<string, unknown> | null;
    if ((r.status !== 200 && r.status !== 201) || !j) {
      throw new Error(
        `efi criar cobrança falhou (${r.status}): ${r.text.slice(0, 300)}`,
      );
    }
    const loc = j.loc as { id?: number | string } | undefined;
    let qrImageBase64: string | null = null;
    let copiaECola =
      typeof j.pixCopiaECola === "string" ? j.pixCopiaECola : "";
    if (loc?.id !== undefined) {
      const q = await this.authed("GET", `/v2/loc/${loc.id}/qrcode`);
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
    const r = await this.authed("GET", `/v2/cob/${txid}`);
    const j = r.json as { status?: string; valor?: { original?: string } } | null;
    if (r.status !== 200 || !j) {
      throw new Error(
        `efi consultar cobrança falhou (${r.status}): ${r.text.slice(0, 200)}`,
      );
    }
    return {
      txid,
      status: String(j.status ?? ""),
      amount: Number(j.valor?.original ?? NaN),
    };
  }
}

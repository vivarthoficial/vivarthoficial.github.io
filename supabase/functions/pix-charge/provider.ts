// Interface comum dos provedores Pix (padrão do Banco Central).
export interface PixChargeRequest {
  txid: string;
  amount: number;
  pixKey: string;
  expiresInSeconds: number;
  description: string;
  orderNo: string;
}

export interface PixChargeResult {
  txid: string;
  status: string;
  copiaECola: string;
  qrImageBase64: string | null;
  expiresAt: string;
  location?: string;
}

export interface PixChargeStatus {
  txid: string;
  status: string;
  amount: number;
}

export interface PixProvider {
  name: string;
  createCharge(req: PixChargeRequest): Promise<PixChargeResult>;
  getCharge(txid: string): Promise<PixChargeStatus>;
}

/** txid do BCB: 26–35 caracteres [A-Za-z0-9]. Prefixo VIV + aleatório. */
export function newTxid(): string {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(23));
  let s = "VIV";
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return s;
}

export function toCentsBRL(v: number): string {
  return v.toFixed(2);
}

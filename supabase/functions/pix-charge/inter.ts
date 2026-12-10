import { EfiProvider, type EfiCfg } from "./efi.ts";
import type { PixProvider } from "./provider.ts";

/** Inter: mesma API Pix do BCB (/v2/cob), só mudam host, credenciais e
 *  o path do token (/oauth/v2/token — parametrizado no EfiProvider).
 *  VERIFICAR NA HOMOLOGAÇÃO DO INTER antes de usar: os escopos exatos
 *  (cob.write/cob.read) e o cadastro do webhook
 *  (PUT /pix/v2/webhook/{chave}). Para ligar, basta PIX_PROVIDER=inter
 *  e os secrets INTER_* — o resto do fluxo (create/status/webhook) é
 *  igual ao da Efí. */
export class InterProvider implements PixProvider {
  readonly name = "inter";
  private inner: EfiProvider;

  constructor(cfg: EfiCfg) {
    this.inner = new EfiProvider(cfg);
  }

  createCharge(
    req: Parameters<PixProvider["createCharge"]>[0],
  ) {
    return this.inner.createCharge(req);
  }

  getCharge(txid: string) {
    return this.inner.getCharge(txid);
  }
}

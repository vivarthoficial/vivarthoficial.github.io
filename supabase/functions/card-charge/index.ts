// Vivarth — card-charge: venda com cartão de crédito e Pix pela Cielo
// (API E-commerce 3.0 + Silent Order Post). O número do cartão nunca
// passa por aqui: o site tokeniza no navegador e só o PaymentToken
// chega à função. O Pix é automático pela Cielo (Provider Cielo2,
// sem certificado): a função gera o QR Code e o código copia-e-cola,
// e a Cielo avisa por webhook quando o pagamento confirma.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { buildDeps, makeHandler } from "./handler.ts";

const handler = makeHandler(buildDeps());
serve(handler);

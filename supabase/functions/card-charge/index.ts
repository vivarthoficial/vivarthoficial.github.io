// Vivarth — card-charge: venda com cartão de crédito pela Cielo
// (API E-commerce 3.0 + Silent Order Post). O número do cartão nunca
// passa por aqui: o site tokeniza no navegador e só o PaymentToken
// chega à função. Pix continua manual pelo Banco do Brasil.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { buildDeps, makeHandler } from "./handler.ts";

const handler = makeHandler(buildDeps());
serve(handler);

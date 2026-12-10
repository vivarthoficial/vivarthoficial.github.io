// Vivarth — pix-charge: cria cobrança Pix (Efí/Inter), consulta status
// e recebe o webhook de confirmação. Pagamento real DESLIGADO no site
// (REAL_PIX_ENABLED = false) até as credenciais existirem.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { buildDeps, makeHandler } from "./handler.ts";

const handler = makeHandler(buildDeps());
serve(handler);
